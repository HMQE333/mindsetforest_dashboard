/** Nothing the learner had on the board is lost (O19), whatever happens meanwhile. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { mock } from "node:test";
import { isProblem } from "../src/shared/problem.ts";
import { Engine } from "../src/backend/board/engine.ts";
import { wordsOnly } from "../src/shared/picture.ts";
import { patience } from "../src/backend/board/new-boxes.ts";
import { tutorScope, type Board } from "../src/shared/types.ts";
import { boardHost, plan, WELL, type BoardHost } from "./board-kit.ts";

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const change = (params: Record<string, unknown>, more = {}) => plan({ mode: "change", title: "Changed", say: "Now it is different.", steps: [{ box: "feedback_loop", params, caption: "" }], ...more });
const ask = async (host: BoardHost, text: string, scope = "home") => { await host.call("board.ask", { scope, text, source: "typed" }); return host.settled(scope); };
const gain = (b: Board) => b.steps[0]!.params.gain;
/** Only what is asked now: the prompt also holds what the picture on the board was made for. */
const said = (r: { context: { messages: unknown } }) => JSON.stringify(r.context.messages).split("ON THE BOARD NOW")[0]!;
const at = (b: Board) => ({ boardId: b.id, stepId: b.steps[0]!.id });
/** Answers by hand: `answer(text)` ends the oldest question that waits. */
function byHand() {
	const waiting: ((text: string) => void)[] = [];
	return { ask: () => new Promise<string>((ok) => { waiting.push(ok); }), waiting, answer: (text: string) => waiting.shift()!(text) };
}

test("a change by words can be taken back and done again, at once and without drawing", async () => {
	const answers = [plan(), change({ gain: 0.5 })];
	const host = await boardHost({ ask: () => answers.shift() ?? answers.at(-1) ?? change({ gain: 0.5 }) });
	const first = await ask(host, "insulin");
	assert.deepEqual([first.version, first.back, first.forward], [1, false, false]);
	const second = await ask(host, "what if the pancreas is weaker");
	assert.deepEqual([second.id, second.version, second.back, gain(second), second.title], [first.id, 2, true, 0.5, "Changed"]);
	assert.ok(second.steps[0]!.comparable);
	const drawn = [host.sent("frame").length, host.sent("render").length];
	const back = await host.call("board.back", { boardId: first.id });
	assert.deepEqual([back.phase, gain(back), back.title, back.say, back.asked, back.back, back.forward], ["ready", 2, first.title, first.say, "insulin", false, true]);
	assert.equal(back.steps[0]!.films.wide.state, "ready");
	assert.match(Buffer.from((await host.call("board.video", at(back)))!.mp4, "base64").toString(), /"gain":2/);
	assert.ok((await host.call("board.still", at(back))).jpeg);
	const again = await host.call("board.forward", { boardId: first.id });
	assert.deepEqual([gain(again), again.title, again.back, again.forward], [0.5, "Changed", true, false]);
	assert.deepEqual([host.sent("frame").length, host.sent("render").length], drawn, "all of it was on disk");
	// A change after going back is a branch; the other one is still there.
	await host.call("board.back", { boardId: first.id });
	const branch = await host.call("board.set", { ...at(back), params: { gain: 3 } });
	assert.deepEqual([branch.version, branch.back, branch.forward], [3, true, false]);
	await host.close();
});

test("back from the first version leads to the board before; forward returns", async () => {
	const answers = [plan(), plan({ concept: "compound interest", title: "Money grows", steps: [{ box: "growth_curve", params: { name: "x" }, caption: "" }] })];
	const host = await boardHost({ ask: () => answers.shift() ?? plan() });
	const one = await ask(host, "insulin"), two = await ask(host, "how does compound interest work");
	assert.notEqual(one.id, two.id);
	const back = await host.call("board.back", { boardId: two.id });
	assert.deepEqual([back.id, back.forward], [one.id, true]);
	assert.equal((await host.board("home")).id, one.id);
	assert.equal((await host.call("board.forward", { boardId: one.id })).id, two.id);
	// Opened from the history: the way back is no circle.
	await host.call("board.open", { boardId: one.id, scope: "home" });
	await assert.rejects(host.call("board.back", { boardId: one.id }), (e) => isProblem(e, "not-found"));
	await host.close();
});

test("slider moves go on in one version; a kept one is never changed", async () => {
	const host = await boardHost({ ask: () => plan() });
	const first = await ask(host, "insulin");
	for (const value of [1, 1.5, 4]) await host.call("board.set", { ...at(first), params: { gain: value } });
	let now = await host.settled("home");
	assert.deepEqual([now.version, gain(now), now.moved], [2, 4, true]);
	await host.call("board.judge", { boardId: first.id, verdict: "kept" });
	now = await host.call("board.set", { ...at(first), params: { gain: 0.3 } });
	assert.deepEqual([now.version, now.verdict], [3, undefined]);
	const kept = await host.call("board.back", { boardId: first.id });
	assert.deepEqual([gain(kept), kept.verdict], [4, "kept"]);
	// After a pause another move is another version.
	await host.call("board.back", { boardId: first.id });
	try {
		await host.call("board.set", { ...at(first), params: { gain: 0.7 } });
		mock.timers.enable({ apis: ["Date"], now: Date.now() + 61_000 });
		assert.equal((await host.call("board.set", { ...at(first), params: { gain: 0.8 } })).version, 5);
	} finally { mock.timers.reset(); }
	await host.close();
});

test("compare with before: the values that differ, a new picture, no new version, and off again", async () => {
	const host = await boardHost({ ask: (r) => (said(r).includes("trzustka") ? change({ gain: 0.5 }) : plan()) });
	await host.call("settings.save", { patch: { language: "pl" } });
	const first = await ask(host, "insulin");
	await assert.rejects(host.call("board.compare", { ...at(first), with: "before" }), (e) => isProblem(e, "not-found"));
	const second = await ask(host, "a gdyby trzustka była słabsza");
	const on = await host.call("board.compare", { ...at(second), with: "before" });
	assert.deepEqual([on.version, on.steps[0]!.comparedBy, on.steps[0]!.compare], [2, "learner", { params: { gain: 2 }, name: "teraz", other: "przed" }]);
	await host.settled("home");
	await host.until(async () => (await host.board("home")).steps[0]!.still > second.steps[0]!.still); // the film may be first
	assert.deepEqual(host.sent("render").at(-1).compare, on.steps[0]!.compare);
	const moved = await host.call("board.set", { ...at(second), params: { gain: 1 } });
	assert.deepEqual(moved.steps[0]!.compare, { params: { gain: 0.5 }, name: "teraz", other: "przed" }, "before is the version before this one");
	const off = await host.call("board.compare", { ...at(second), with: "nothing" });
	assert.equal(off.steps[0]!.compare, undefined);
	await host.close();
});

test("a slider moved while the model thinks is not undone by its answer", async () => {
	const hand = byHand();
	const host = await boardHost({ ask: hand.ask });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	await host.until(() => hand.waiting.length); hand.answer(plan());
	const first = await host.settled("home");
	await host.call("board.ask", { scope: "home", text: "what if it strengthens itself", source: "typed" });
	await host.until(() => hand.waiting.length);
	const during = await host.call("board.set", { ...at(first), params: { gain: 4.5 } });
	assert.deepEqual([during.phase, during.asked, during.title], ["thinking", "what if it strengthens itself", first.title]);
	hand.answer(change({ sign: "positive" }));
	const done = await host.settled("home");
	assert.deepEqual([gain(done), done.steps[0]!.params.sign, done.moved, done.version], [4.5, "positive", true, 3]);
	await host.close();
});

test("Stop: the picture from before, no problem set, and the late answer changes nothing", async () => {
	const hand = byHand();
	const host = await boardHost({ ask: hand.ask });
	const thinking = await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	assert.ok(thinking.since);
	assert.equal(await host.call("board.cancel", { scope: "home" }), null, "there was nothing before");
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	await host.until(() => hand.waiting.length === 1); hand.answer(plan());
	const first = await host.settled("home");
	assert.equal(first.since, undefined);
	await host.call("board.ask", { scope: "home", text: "what if it is weaker", source: "typed" });
	await host.until(() => hand.waiting.length);
	const stopped = await host.call("board.cancel", { scope: "home" });
	assert.deepEqual([stopped!.phase, stopped!.asked, stopped!.problem, stopped!.since, gain(stopped!)], ["ready", "insulin", undefined, undefined, 2]);
	hand.answer(change({ gain: 0.5 }));
	await wait(50);
	assert.equal(gain(await host.board("home")), 2);
	// While it is drawn: the plan is taken back too.
	await host.call("board.ask", { scope: "home", text: "what if it is slow", source: "typed" });
	await host.until(() => hand.waiting.length); hand.answer(change({ title: "hang" }));
	await host.until(async () => (await host.board("home")).phase === "drawing");
	const taken = await host.call("board.cancel", { scope: "home" });
	assert.deepEqual([taken!.phase, taken!.steps[0]!.params.title, taken!.version, taken!.forward], ["ready", "", 1, false]);
	await host.close();
});

test("a plan refused twice leaves the good picture up, with the problem beside it", async () => {
	const bad = plan({ steps: [{ box: "growth_curve", params: { title: "refuse", name: "x" }, caption: "" }], concept: "other" });
	const answers = [plan(), bad];
	const host = await boardHost({ ask: () => answers.length > 1 ? answers.shift()! : bad });
	const good = await ask(host, "insulin");
	await host.call("board.ask", { scope: "home", text: "compound interest", source: "typed" });
	const after = await host.settled("home");
	assert.deepEqual([after.id, after.phase, after.asked, after.title, after.problem!.code], [good.id, "failed", "compound interest", good.title, "engine-failed"]);
	assert.ok((await host.call("board.still", at(after))).jpeg);
	assert.equal((await host.call("board.history", {})).total, 1, "the one that cannot be drawn is gone");
	assert.equal((await host.call("board.cancel", { scope: "home" }))!.problem, undefined, "closing the message");
	await host.close();
});

test("a picture that is refused after the learner changed it is theirs: the next one leads back to it", async () => {
	const curve = (title: string, concept: string) => plan({ steps: [{ box: "growth_curve", params: { title, name: "x" }, caption: "" }], concept });
	const answers = [plan(), curve("refuse late", "second"), curve("", "third")];
	const host = await boardHost({ ask: () => answers.shift()! });
	const first = await ask(host, "insulin");
	await host.call("board.ask", { scope: "home", text: "compound interest", source: "typed" });
	let refused: Board | null = null;
	for (const end = Date.now() + 5000; refused?.phase !== "drawing" && Date.now() < end; await wait(3)) refused = await host.call("board.get", { scope: "home", view: "wide" });
	assert.notEqual(refused!.id, first.id);
	const theirs = await host.call("board.set", { ...at(refused!), params: { title: "" } });
	await host.until(() => !answers.length);
	const third = await host.settled("home");
	assert.deepEqual([third.concept, [first.id, theirs.id].includes(third.id)], ["third", false]);
	const back = await host.call("board.back", { boardId: third.id });
	assert.deepEqual([back.id, back.version, back.phase, back.steps[0]!.params.title], [theirs.id, theirs.version, "ready", ""], "one undo is one step");
	await host.close();
});

test("the newest ask is filmed first: a film nobody wants is stopped, one elsewhere waits", async () => {
	const host = await boardHost({ ask: () => plan() });
	const long = { box: "growth_curve", params: { title: "long" } };
	await host.call("board.show", { scope: "home", steps: [long] });
	await host.until(() => host.sent("render").length === 1);
	let began = Date.now();
	await ask(host, "insulin");
	assert.ok(Date.now() - began < 1200, `${Date.now() - began} ms, the old film takes 1500`);
	assert.equal(host.sent().filter((r) => r.cancelled === "render").length, 1);
	// Another window with three films.
	await host.call("board.show", { scope: "chat_1", steps: [long, { ...long, params: { title: "long", rate: 0.2 } }, { ...long, params: { title: "long", rate: 0.3 } }] });
	await host.until(() => host.sent("render").filter((r) => r.box === "growth_curve").length === 2);
	began = Date.now();
	await host.call("board.show", { scope: "home", steps: [{ box: "plain_steps" }] });
	await host.settled("home");
	assert.ok(Date.now() - began < 1200, `${Date.now() - began} ms`);
	const other = await host.settled("chat_1", 15_000);
	assert.deepEqual(other.steps.map((step) => step.films.wide.state), ["ready", "ready", "ready"], "the other window gets its films too");
	await host.close();
});

test("a check of a new box makes room for a film and is done after it", async () => {
	const host = await boardHost({ ask: (r) => (r.context.systemPrompt!.includes("You write one new box")
		? JSON.stringify(r.context.messages).includes("It can be drawn") ? "OK" : '```python\n# slowly\nclass A(Box):\n    manifest = {"id": "kidney_filter"}\n```'
		: plan({ fit: "none", missing: "a filter", concept: "kidney filtration" })) });
	await host.call("board.ask", { scope: "home", text: "how a kidney filters", source: "typed" });
	await host.until(() => host.sent("check").length);
	await host.settled("home");
	const before = Date.now();
	await host.call("board.show", { scope: "chat_1", steps: [{ box: "plain_steps" }] });
	await host.settled("chat_1");
	assert.ok(Date.now() - before < 700, `${Date.now() - before} ms, the check takes 800`);
	await host.until(async () => (await host.board("home")).author?.state === "ready");
	assert.ok(host.sent("check").length >= 2);
	await host.close();
});

test("new boxes: one at a time, three waiting, the same idea once, five a day", async () => {
	let writing = 0, most = 0, written = 0;
	const host = await boardHost({ ask: async (r) => {
		const said = JSON.stringify(r.context.messages);
		if (!r.context.systemPrompt!.includes("You write one new box")) { const word = /idea\w+/.exec(said)![0]; return plan({ fit: said.includes("nearly") ? "stretch" : "none", missing: word, concept: word }); }
		if (said.includes("It can be drawn")) return "OK";
		most = Math.max(most, ++writing); await wait(60); writing--;
		return `\`\`\`python\nclass A(Box):\n    manifest = {"id": "made_${++written}"}\n\`\`\``;
	} });
	const names = ["alpha", "beta", "gamma", "delta", "epsilon"];
	await Promise.all(names.map((name, i) => host.call("board.ask", { scope: `chat_${i}`, text: `idea${name}`, source: "typed" })));
	const states = await host.until(async () => { const all = await Promise.all(names.map((_n, i) => host.board(`chat_${i}`))); return all.every((b) => b.author) && all.map((b) => b.author!.state); });
	assert.equal(states.filter((state) => state === "cancelled").length, 1, "the fifth is only offered");
	await host.until(async () => (await Promise.all(names.map((_n, i) => host.board(`chat_${i}`)))).filter((b) => b.author!.state === "ready").length === 4);
	assert.equal(most, 1);
	assert.deepEqual((await host.call("settings.get")).authored, { today: 4, limit: 5 });
	// An approximate picture must stay for a while first.
	const before = patience.ms; patience.ms = 150;
	try {
		await ask(host, "ideazeta nearly", "chat_9");
		assert.equal((await host.board("chat_9")).author!.state, "cancelled");
		await host.until(async () => (await host.board("chat_9")).author!.state === "ready");
		await ask(host, "ideaeta", "chat_9");
		await wait(100);
		assert.equal((await host.board("chat_9")).author!.state, "cancelled", "five today");
		const { id } = await host.board("chat_9");
		await host.call("board.author", { boardId: id, action: "start" });
		await host.until(async () => (await host.board("chat_9")).author!.state === "ready");
	} finally { patience.ms = before; }
	await host.close();
});

test("a finished new box becomes the picture of the idea only when it is taken; then back leads to the old one", async () => {
	const host = await boardHost({ ask: (r) => (r.context.systemPrompt!.includes("You write one new box")
		? JSON.stringify(r.context.messages).includes("It can be drawn") ? "OK" : '```python\nclass A(Box):\n    manifest = {"id": "kidney_filter"}\n```'
		: plan({ fit: "none", missing: "a filter", concept: "kidney filtration" })) });
	const old = await ask(host, "how a kidney filters");
	await host.until(async () => (await host.board("home")).author?.state === "ready");
	assert.ok(!(await host.call("board.graph")).edges.some((e) => e.to.includes("kidney_filter")));
	const used = await host.call("board.author", { boardId: old.id, action: "accept" });
	assert.equal(used.steps[0]!.box, "kidney_filter");
	await host.settled("home");
	await host.until(async () => (await host.call("board.graph")).edges.some((e) => e.to.includes("kidney_filter")));
	const back = await host.call("board.back", { boardId: old.id });
	assert.deepEqual([back.steps[0]!.box, back.author!.state], ["feedback_loop", "ready"]);
	await host.close();
});

test("two views: a film for the view that looks, a still of the other on demand", async () => {
	const host = await boardHost({ ask: () => plan() });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed", view: "compact" });
	const board = await host.until(async () => { const b = await host.call("board.get", { scope: "home", view: "compact" }); return b?.steps[0]?.films.compact.state === "ready" && b; });
	assert.equal(board.steps[0]!.films.wide.state, "none");
	assert.deepEqual([...new Set([...host.sent("render"), ...host.sent("frame").filter((r) => r.box === "feedback_loop" && r.width !== 640)].map((r) => r.view))], ["compact"]);
	assert.ok((await host.call("board.still", { ...at(board), view: "wide" })).jpeg);
	assert.equal(host.sent("frame").at(-1).view, "wide");
	assert.equal(await host.call("board.video", { ...at(board), view: "wide" }), null);
	await host.until(async () => (await host.call("board.get", { scope: "home", view: "wide" }))!.steps[0]!.films.wide.state === "ready");
	assert.match(Buffer.from((await host.call("board.video", { ...at(board), view: "wide" }))!.mp4, "base64").toString(), /"view":"wide"/);
	// Two pages that look at once do not take each other's film away.
	await host.call("board.set", { ...at(board), params: { gain: 1.1 }, view: "wide" });
	await host.until(async () => { const seen = await Promise.all((["wide", "compact"] as const).map((view) => host.call("board.get", { scope: "home", view }))); return seen.every((b, i) => { const film = b!.steps[0]!.films[(["wide", "compact"] as const)[i]!]; return film.state === "ready" && film.params!.gain === 1.1; }); });
	assert.equal(host.sent().filter((r) => r.cancelled).length, 0);
	await host.close();
});

test("a board interrupted while it was drawn is finished at the next look", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-keep-"));
	const one = await boardHost({ dataDirectory });
	await one.call("board.show", { scope: "home", steps: [{ box: "growth_curve", params: { title: "long" } }, { box: "growth_curve", params: { title: "slow" } }, { box: "plain_steps", params: { title: "slow" } }] });
	await wait(60);
	await one.close();
	const file = path.join(dataDirectory, "board", "boards.json");
	assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).data.boards[0].steps[2].still, 0);
	const two = await boardHost({ dataDirectory });
	const done = await two.settled("home");
	await two.until(async () => (await two.board("home")).steps.every((step) => step.still && step.films.wide.state === "ready"));
	assert.equal(done.steps.length, 3);
	await two.close();
	fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test("versions survive a restart; one damaged entry costs only itself", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-keep-"));
	const answers = [plan(), change({ gain: 0.5 }), plan()];
	const one = await boardHost({ ask: () => answers.shift() ?? plan(), dataDirectory });
	const first = await ask(one, "insulin");
	await ask(one, "what if the pancreas is weaker");
	await one.call("board.show", { scope: "chat_1", steps: [{ box: "plain_steps" }] });
	await one.settled("chat_1");
	await wait(50);
	await one.close();
	const file = path.join(dataDirectory, "board", "boards.json"), saved = JSON.parse(fs.readFileSync(file, "utf8"));
	assert.equal(Object.keys(saved.data.manifests).length, 2, "a manifest is stored once");
	saved.data.boards.push({ ...saved.data.boards[0], id: "broken-1", steps: [null] }, { id: "broken-2", scope: "x", steps: [{ id: "a", box: "b", params: {}, manifest: null, video: 3 }] }, null, { id: "../../x", scope: "home", steps: [] });
	saved.data.past["broken-1"] = 5;
	fs.writeFileSync(file, JSON.stringify(saved));
	const two = await boardHost({ dataDirectory, ready: false });
	const back = await two.call("board.back", { boardId: first.id });
	assert.deepEqual([gain(back), back.steps[0]!.films.wide.state, back.forward], [2, "ready", true]);
	assert.ok((await two.call("board.video", at(back)))!.seconds > 0);
	assert.equal((await two.call("board.history", {})).total, 2);
	await two.close();
	fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test("boards saved by 0.1.0, with one film and files named after the step, open with their pictures", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-old-")), media = path.join(dataDirectory, "board", "media");
	fs.mkdirSync(media, { recursive: true });
	const source = await boardHost();
	const manifest = (await source.call("board.boxes")).boxes.find((b) => b.id === "growth_curve")!;
	await source.close();
	const params = { title: "", rate: 0.2, name: "money" };
	const board = (id: string, more = {}) => ({ id, scope: id, revision: 5, phase: "ready", asked: "money", source: "typed", planBy: "model", title: "Money", say: "It grows.", concept: "interest", fit: "exact", timing: {}, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", verdict: "kept",
		steps: [{ id: "s1", box: "growth_curve", params, caption: "", manifest, still: 7, video: { state: "ready", params, seconds: 4 } }], ...more });
	fs.writeFileSync(path.join(dataDirectory, "board", "boards.json"), JSON.stringify({ version: 1, data: { boards: [board("aaa"), board("bbb", { phase: "drawing" })], current: { home: "aaa", aaa: "aaa", bbb: "bbb" } } }));
	fs.writeFileSync(path.join(media, "aaa.s1.jpg"), "still"); fs.writeFileSync(path.join(media, "aaa.s1.mp4"), "film");
	const host = await boardHost({ dataDirectory, ready: false });
	const old = await host.board("aaa");
	assert.deepEqual([old.phase, old.verdict, old.steps[0]!.still, old.steps[0]!.films, old.version, old.back], ["ready", "kept", 7, { wide: { state: "ready", params, seconds: 4 }, compact: { state: "none" } }, 1, false]);
	assert.ok(!("video" in old.steps[0]!));
	assert.equal(Buffer.from((await host.call("board.still", at(old))).jpeg, "base64").toString(), "still");
	assert.equal(Buffer.from((await host.call("board.still", { ...at(old), view: "compact" })).jpeg, "base64").toString(), "still", "without an engine the other view is better than none");
	assert.equal(Buffer.from((await host.call("board.video", { ...at(old), view: "wide" }))!.mp4, "base64").toString(), "film");
	assert.deepEqual([(await host.board("bbb")).phase, (await host.board("bbb")).steps[0]!.still], ["ready", 0]);
	await host.close();
	fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test("the tutor draws beside the learner's own picture, and a change starts from the one touched last", async () => {
	const answers = [plan(), change({ gain: 0.5 }), change({ gain: 0.7 })];
	const host = await boardHost({ ask: () => answers.shift() ?? plan({ concept: "x", title: "Other" }) });
	const own = await ask(host, "insulin", "chat_1");
	const tool = host.tools("teacher", "chat_1")[0]!;
	const result = await tool.execute("1", { request: "the same with a weaker pancreas" });
	assert.deepEqual([result.details.scope, result.details.title], [tutorScope("chat_1"), "Changed"]);
	assert.match((result.content[0] as { text: string }).text, /Computed from this picture: Peak: 5; Settles: true/);
	const theirs = await host.settled(tutorScope("chat_1"));
	assert.deepEqual([gain(theirs), theirs.id === own.id], [0.5, false]);
	assert.ok(theirs.steps[0]!.still);
	const mine = await host.board("chat_1");
	assert.deepEqual([mine.id, gain(mine), mine.version, mine.revision], [own.id, 2, 1, own.revision], "untouched");
	await tool.execute("2", { request: "a bit stronger again" });
	assert.equal(gain(await host.settled(tutorScope("chat_1"))), 0.7);
	assert.equal((await host.settled(tutorScope("chat_1"))).id, theirs.id, "goes on with its own picture");
	assert.equal((await host.call("board.history", { scope: "chat_1" })).total, 2);
	const shown = await host.call("board.open", { boardId: theirs.id, scope: "chat_1" });
	assert.equal((await host.call("board.back", { boardId: shown.id })).title, "Changed");
	await host.close();
});

test("old pictures are found by any words, kept ones first, page by page", async () => {
	const answers = { trzustka: { title: "Cukier wraca do normy", concept: "insulin loop" }, lokata: { title: "Odsetki rosną", concept: "compound interest" }, cukrzyca: { title: "Zepsuta pętla", concept: "diabetes" } };
	const host = await boardHost({ ask: (r) => plan(Object.entries(answers).find(([word]) => said(r).includes(word))![1]) });
	const first = await ask(host, "trzustka i żołądek", "chat_1");
	await host.call("board.judge", { boardId: first.id, verdict: "kept" });
	await ask(host, "lokata", "chat_1");
	await ask(host, "cukrzyca", "chat_2");
	const all = await host.call("board.history", {});
	assert.deepEqual([all.total, all.boards[0]!.id, all.boards[0]!.verdict], [3, first.id, "kept"]);
	assert.ok(all.boards.every((b) => b.stepId && b.still));
	for (const [query, title] of [["zoladek", "Cukier wraca do normy"], ["PĘTLA", "Zepsuta pętla"], ["interest", "Odsetki rosną"]] as const) assert.deepEqual((await host.call("board.history", { query })).boards.map((b) => b.title), [title], query);
	assert.equal((await host.call("board.history", { scope: "chat_1" })).total, 2);
	const page = await host.call("board.history", { limit: 1, offset: 1 });
	assert.deepEqual([page.total, page.boards.length, page.boards[0]!.id === first.id], [3, 1, false]);
	await host.close();
});

test("a film that made way for a picture taken back is made after all", async () => {
	const long = (title: string, gain: number) => ({ steps: [{ box: "feedback_loop", params: { parts: ["a", "b", "c"], gain, title }, caption: "" }] });
	const cases = { stopped: plan({ concept: "other", title: "Other", ...long("long", 3) }), "a change stopped": change({ gain: 3, title: "long" }), "a change refused": change({ gain: 3, title: "refuse" }) };
	for (const [name, next] of Object.entries(cases)) {
		const answers = [plan(long("long", 1))], host = await boardHost({ ask: () => answers.shift() ?? next });
		await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
		await host.until(async () => (await host.board("home")).phase === "ready");
		assert.notEqual((await host.board("home")).steps[0]!.films.wide.state, "ready");
		await host.call("board.ask", { scope: "home", text: "what if it is stronger", source: "typed" });
		if (next.includes("refuse")) await host.until(async () => (await host.board("home")).phase === "failed");
		else { await host.until(async () => (await host.board("home")).phase === "drawing"); await host.call("board.cancel", { scope: "home" }); }
		await host.until(async () => (await host.board("home")).steps[0]!.films.wide.state === "ready", 5000).catch(() => assert.fail(name));
		assert.equal(gain(await host.board("home")), 1);
		await host.close();
	}
});

test("undo while a change is drawn takes back that change and nothing more", async () => {
	for (const slides of [0, 1]) {
		const answers = [plan(), change({ gain: 3, title: "slow" })], host = await boardHost({ ask: () => answers.shift()! });
		const first = await ask(host, "insulin");
		if (slides) {
			// A slider leaves the board "ready", so its film can be there before its picture; a step back to that would rightly draw it.
			await host.call("board.set", { ...at(first), params: { gain: 0.5 } });
			await host.until(async () => (await host.board("home")).steps[0]!.still > first.steps[0]!.still);
			await host.settled("home");
		}
		await host.call("board.ask", { scope: "home", text: "what if it is stronger", source: "typed" });
		await host.until(async () => (await host.board("home")).phase === "drawing");
		const back = await host.call("board.back", { boardId: first.id });
		assert.deepEqual([gain(back), back.version, back.phase, back.forward], [slides ? 0.5 : 2, slides + 1, "ready", false]);
		await host.close();
	}
});

test("undo while the model thinks only stops the request; the last finished change stays", async () => {
	const hand = byHand(), host = await boardHost({ ask: hand.ask });
	const go = async (text: string, answer?: string) => { await host.call("board.ask", { scope: "home", text, source: "typed" }); await host.until(() => hand.waiting.length); if (answer) { hand.answer(answer); return host.settled("home"); } };
	const first = await go("insulin", plan());
	// Also on the first version, where nothing is before.
	for (const [version, value] of [[1, 2], [2, 0.5]]) {
		if (version === 2) await go("what if the pancreas is weaker", change({ gain: 0.5 }));
		await go("what if it is stronger");
		const back = await host.call("board.back", { boardId: first!.id });
		assert.deepEqual([gain(back), back.version, back.phase, back.problem, back.back], [value, version, "ready", undefined, version === 2]);
		hand.answer(change({ gain: 3 }));
		await wait(30);
		assert.equal(gain(await host.board("home")), value);
	}
	// Pressed once more, it goes back.
	assert.deepEqual([gain(await host.call("board.back", { boardId: first!.id })), (await host.board("home")).version], [2, 1]);
	await host.close();
});

test("a step back that leads nowhere ends nothing; opening what is being drawn neither", async () => {
	const hand = byHand(), host = await boardHost({ ask: hand.ask });
	const waiting = await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	for (const way of ["board.back", "board.forward"] as const) await assert.rejects(host.call(way, { boardId: waiting.id }), (e) => isProblem(e, "not-found"));
	assert.equal((await host.board("home")).phase, "thinking");
	await host.until(() => hand.waiting.length); hand.answer(plan({ steps: [{ box: "growth_curve", params: { title: "slow", name: "x" }, caption: "" }] }));
	const drawing = await host.until(async () => { const b = await host.board("home"); return b.phase === "drawing" && b; });
	assert.equal((await host.call("board.open", { boardId: drawing.id, scope: "home" })).phase, "drawing");
	assert.deepEqual([(await host.settled("home")).id, (await host.call("board.history", {})).total], [drawing.id, 1]);
	await host.close();
});

test("words read against the numbers and corrected: the same version, one undo, and what the learner moved stays", async () => {
	const right = (more: object) => JSON.stringify({ wrong: "the words promise more", fix: { title: "Right words", say: "It returns.", steps: [{ caption: "Slowly", ...more }] } });
	const hand = byHand(), answers = [plan(), change({ gain: 3 }), plan({ concept: "third", title: "Third" }), plan({ concept: "fourth", title: "Fourth" })];
	let reader: () => string | Promise<string> = () => '{"wrong":""}';
	const host = await boardHost({ ask: () => answers.shift()!, reader: () => reader() });
	await ask(host, "insulin");
	// Words and a number.
	reader = hand.ask;
	await host.call("board.ask", { scope: "home", text: "what if it is stronger", source: "typed" });
	const reading = await host.until(async () => { const b = await host.board("home"); return !!hand.waiting.length && b.steps[0]!.still > 0 && gain(b) === 3 && b; });
	assert.deepEqual([reading.phase, reading.title], ["drawing", "Changed"], "shown at once, but not settled");
	reader = () => '{"wrong":""}';
	hand.answer(right({ params: { gain: 1.5 } }));
	const done = await host.settled("home");
	assert.deepEqual([gain(done), done.title, done.say, done.steps[0]!.caption, done.version, done.steps[0]!.id], [1.5, "Right words", "It returns.", "Slowly", 2, reading.steps[0]!.id]);
	assert.ok(done.steps[0]!.still > reading.steps[0]!.still);
	assert.equal(done.steps[0]!.films.wide.params!.gain, 1.5);
	assert.deepEqual([gain(await host.call("board.back", { boardId: done.id })), (await host.board("home")).back], [2, false]);
	// A slider moved while it is read; and a verdict given.
	reader = hand.ask;
	await host.call("board.ask", { scope: "home", text: "a third thing of its own", source: "typed" });
	const third = await host.until(async () => { const b = await host.board("home"); return !!hand.waiting.length && b.title === "Third" && b.steps[0]!.still > 0 && b; });
	await host.call("board.set", { ...at(third), params: { gain: 0.4 } });
	await host.call("board.judge", { boardId: third.id, verdict: "kept" });
	reader = () => '{"wrong":""}';
	hand.answer(right({ params: { gain: 1.5 } }));
	const mine = await host.settled("home");
	assert.deepEqual([gain(mine), mine.title, mine.version, mine.verdict], [0.4, "Right words", 2, "kept"]);
	await host.until(async () => (await host.call("board.graph")).edges.some((e) => e.kept === 1 && e.params.gain === 0.4));
	const under = await host.call("board.back", { boardId: mine.id });
	assert.deepEqual([gain(under), under.title, under.version], [1.5, "Right words", 1]);
	await host.settled("home");
	// The correction cannot be drawn: the first picture, with words of the box itself.
	reader = () => right({ params: { title: "refuse" } });
	const fourth = await ask(host, "the fourth thing of its own");
	assert.deepEqual([fourth.phase, fourth.fit, fourth.say, fourth.steps[0]!.params.title, fourth.steps[0]!.films.wide.state], ["ready", "stretch", "The rise calls its own end.", "", "ready"]);
	await host.close();
});

test("pictures drawn before are not kept in memory (adversary2)", async () => {
	const stop = new AbortController();
	const added = new Set<unknown>(), { signal } = stop, on = signal.addEventListener.bind(signal), off = signal.removeEventListener.bind(signal);
	signal.addEventListener = ((type: string, run: any, how: any) => { added.add(run); on(type as "abort", run, how); }) as typeof signal.addEventListener;
	signal.removeEventListener = ((type: string, run: any) => { added.delete(run); off(type as "abort", run); }) as typeof signal.removeEventListener;
	const host = await boardHost(), real = new Engine(host.launch);
	try {
		for (let i = 0; i < 20; i++) await real.frame("feedback_loop", { gain: i / 10 }, 320, { signal });
		await assert.rejects(real.frame("feedback_loop", { title: "refuse" }, 320, { signal }));
		assert.equal(added.size, 0, "listeners left on a signal that lives as long as the plugin");
	} finally { await real.stop(); await host.close(); }
});

test("light pages get light pictures, dark ones stay for later, and two pages that disagree do not fight", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-light-"));
	const host = await boardHost({ ask: () => plan(), dataDirectory });
	const get = (theme?: "dark" | "light") => host.call("board.get", { scope: "home", view: "wide", ...(theme ? { theme } : {}) }) as Promise<Board>;
	const film = async (b: Board) => Buffer.from((await host.call("board.video", at(b)))!.mp4, "base64").toString();
	const dark = await ask(host, "insulin");
	assert.ok(!(await film(dark)).includes("theme"));
	const now = await host.call("board.video", at(await get("light")));
	assert.ok(!now || Buffer.from(now.mp4, "base64").toString().includes("light"), "not the dark film meanwhile");
	const light = await host.until(async () => { const b = await get(); return b.steps[0]!.films.wide.state === "ready" && b.steps[0]!.still > dark.steps[0]!.still && b; });
	assert.match(await film(light), /"theme":"light"/);
	assert.equal(host.sent("frame").at(-1).theme, "light");
	const drawn = [host.sent("frame").length, host.sent("render").length];
	for (let i = 0; i < 6; i++) await get(i % 2 ? "light" : "dark");
	await wait(60);
	assert.deepEqual([host.sent("frame").length, host.sent("render").length], drawn);
	assert.match(await film(await get()), /"theme":"light"/, "a page that says something else a moment later is not followed");
	try {
		mock.timers.enable({ apis: ["Date"], now: Date.now() + 4000 });
		const again = await get("dark");
		await wait(20);
		assert.equal(again.steps[0]!.films.wide.state, "ready");
		assert.ok((await get()).steps[0]!.still > light.steps[0]!.still, "the page has to fetch it again");
		assert.ok(!(await film(again)).includes("theme"));
		mock.timers.setTime(Date.now() + 4000);
		await get("light");
	} finally { mock.timers.reset(); }
	assert.deepEqual([host.sent("frame").length, host.sent("render").length], drawn, "both are on disk");
	await host.call("board.show", { scope: "home", steps: [{ box: "plain_steps" }] });
	assert.match(await film(await host.settled("home")), /"theme":"light"/);
	await wait(30);
	await host.close();
	const next = await boardHost({ dataDirectory, ready: false });
	assert.match(Buffer.from((await next.call("board.video", at(await next.board("home"))))!.mp4, "base64").toString(), /"theme":"light"/, "remembered over a restart");
	await next.close();
	fs.rmSync(dataDirectory, { recursive: true, force: true });
});

// ---------------------------------------------------------------- a stopgap that is only words
const WRITES = "You write one new box";
/** A planner that has only words in frames for it, and an author who takes a moment. */
const stopgap = (written: { n: number }, ms = 0, more: Record<string, unknown> = {}, say = "", reader?: ((r: { context: { systemPrompt?: string } }) => Promise<string>) | undefined, sees = false, sketch = false) => boardHost({ ...(reader ? { reader } : {}), sees, ask: async (r) => {
	if (!r.context.systemPrompt!.includes(WRITES)) return plan({ fit: "stretch", missing: "pins lifted to a line", concept: "pin lock", steps: [{ box: "tree", params: { paths: ["zamek > szpilka"] }, caption: "Patrz na szpilki" }], say: "Klucz podnosi szpilki do jednej linii. Popatrz, gdzie stoją pod zamkiem.", ...more });
	if (JSON.stringify(r.context.messages).includes("It can be drawn")) return `OK ${JSON.stringify({ params: { speed: 6 }, caption: "Szpilki stają równo.", sketch, ...(say ? { say } : {}) })}`;
	written.n++; await wait(ms);
	return '```python\nclass A(Box):\n    manifest = {"id": "pin_lock"}\n```';
} });
test("a stopgap of words: the author starts at once, and its box takes the place by itself, one Undo from the old one", async () => {
	const written = { n: 0 }, host = await stopgap(written, 80, {}, "", undefined, true), before = patience.ms; patience.ms = 1e6;
	try {
		const words = await ask(host, "jak zamek poznaje klucz");
		assert.deepEqual([words.steps[0]!.box, words.fit], ["tree", "stretch"]);
		const now = await host.until(async () => { const b = await host.board("home"); return b.steps[0]!.box === "pin_lock" && b.phase === "ready" && b; });
		assert.deepEqual([now.id, now.fit, now.steps[0]!.params.speed, now.steps[0]!.caption, now.author!.shown, now.author!.box], [words.id, "exact", 6, "Szpilki stają równo.", true, undefined]);
		assert.equal(now.say, "Klucz podnosi szpilki do jednej linii."); // the answer stays, what was said about the old picture does not
		await host.until(async () => (await host.call("board.graph")).edges.some((e) => e.to.includes("pin_lock")));
		// Back is back: the words again with the box on offer, and it does not jump in a second time.
		const back = await host.call("board.back", { boardId: now.id });
		assert.deepEqual([back.steps[0]!.box, back.author!.state, !!back.author!.box], ["tree", "ready", true]);
		await wait(100);
		assert.equal((await host.board("home")).steps[0]!.box, "tree");
		assert.equal(written.n, 1);
	} finally { patience.ms = before; await host.close(); }
});
test("asked for the inside and answered with words: the drawing is begun before anybody has read the words, and still takes the place", async () => {
	const written = { n: 0 };
	let answer = () => {};
	const read = new Promise<string>((ok) => { answer = () => ok('{"wrong":""}'); }), host = await stopgap(written, 0, { fit: "exact", missing: "", see: "a key lifts pins" }, "", (r) => (/take a place on the board|not drawn yet|nobody has seen it/.test(r.context.systemPrompt!) ? Promise.resolve(JSON.stringify(WELL)) : read), true);
	try {
		await host.call("board.ask", { scope: "home", text: "rozbierz mi zamek i pokaż, co jest w środku", source: "typed" });
		const early = await host.until(async () => { const b = await host.board("home"); return b?.author?.state === "ready" && b; });
		// The words are still being read: the page says that a drawing is coming, and nothing is swapped under the reader's hands.
		assert.deepEqual([early.phase, early.steps[0]!.box, early.author!.missing, written.n], ["drawing", "tree", "a key lifts pins", 1]);
		answer();
		await host.until(async () => (await host.board("home")).steps[0]!.box === "pin_lock");
		assert.equal(written.n, 1);
	} finally { answer(); await host.close(); }
});
/** What the two readers of a new box say: of its order, and of both boards. */
const swapSays = (swap: object, order: object = {}) => (r: { context: { systemPrompt?: string } }) => Promise.resolve(JSON.stringify(r.context.systemPrompt!.includes("take a place on the board") ? { ...WELL, ...swap } : r.context.systemPrompt!.includes("not drawn yet") ? order : WELL));
const landed = async (host: BoardHost) => { await host.call("board.ask", { scope: "home", text: "jak zamek poznaje klucz", source: "typed" }); return host.until(async () => { const b = await host.board("home"); return b?.steps.some((step) => step.box === "pin_lock") && b.phase === "ready" && b; }); };
test("the words of the board stay beside a new picture; only the sentence that sent the eye to the old one changes", async () => {
	const own = "Klucz poznaje się po ząbkach. Popatrz, jak szpilki stają w rzędzie.", host = await stopgap({ n: 0 }, 0, {}, own, undefined, true);
	try {
		const now = await landed(host);
		assert.deepEqual([now.say, now.steps[0]!.look], ["Klucz podnosi szpilki do jednej linii.", "Popatrz, jak szpilki stają w rzędzie."]);
	} finally { await host.close(); }
	// A statement does not go with the picture it pointed at: whoever sees both boards writes it without that.
	const held = await stopgap({ n: 0 }, 0, { say: "Klucz podnosi szpilki do jednej linii. Zły klucz nie obróci zamka, co widać na drzewie." }, own, swapSays({ words: { "Klucz podnosi szpilki do jednej linii.": "HOLDS", "Zły klucz nie obróci zamka, co widać na drzewie.": "POINTS" }, fix: { words: { "Zły klucz nie obróci zamka, co widać na drzewie.": "Zły klucz nie obróci zamka.", "Klucz podnosi szpilki do jednej linii.": "Klucz robi coś innego." } } }), true);
	try {
		const now = await landed(held);
		assert.deepEqual([now.say, now.steps[0]!.look], ["Klucz podnosi szpilki do jednej linii. Zły klucz nie obróci zamka.", "Popatrz, jak szpilki stają w rzędzie."]);
	} finally { await held.close(); }
});
test("a new picture takes only the place it was made for: what else answers something stays beside it", async () => {
	const two = { fit: "none", steps: [{ box: "tree", params: { paths: ["zamek > szpilka"] }, caption: "Z czego jest zamek" }, { box: "feedback_loop", params: { parts: ["a1", "b1", "c1"] }, caption: "Co dalej" }] };
	const host = await stopgap({ n: 0 }, 0, two, "", swapSays({ old: { "1": "NOTHING", "2": "how it goes on" } }), true);
	try {
		const now = await landed(host);
		assert.deepEqual([now.steps.map((step) => step.box), now.steps[1]!.caption, now.author!.shown], [["pin_lock", "feedback_loop"], "Co dalej", true]);
		assert.deepEqual((await host.call("board.back", { boardId: now.id })).steps.map((step) => step.box), ["tree", "feedback_loop"]);
	} finally { await host.close(); }
	for (const [old, boxes] of [[{ "1": "what it is made of" }, ["pin_lock", "tree"]], [{ "1": "" }, ["pin_lock"]], [{}, ["pin_lock"]]] as const) {
		const one = await stopgap({ n: 0 }, 0, {}, "", swapSays({ old }), true);
		try { assert.deepEqual((await landed(one)).steps.map((step) => step.box), boxes, JSON.stringify(old)); } finally { await one.close(); }
	}
	const both = await stopgap({ n: 0 }, 0, two, "", swapSays({ old: { "1": "NOTHING", "2": "NOTHING, it shows the same" } }), true);
	try { assert.deepEqual((await landed(both)).steps.map((step) => step.box), ["pin_lock"]); } finally { await both.close(); }
});
test("a new picture that denies the checked words is never put in their place: it is offered, and the learner reads why", async () => {
	const held = await stopgap({ n: 0 }, 0, { say: "Klucz podnosi szpilki." }, "", swapSays({ adds: { "Szpilki stają równo.": "FALSE: only with the right key" }, fix: { caption: "Z dobrym kluczem szpilki stają równo." } }), true, true);
	try { assert.equal((await landed(held)).steps[0]!.caption, "Z dobrym kluczem szpilki stają równo. To schemat, nie pomiar."); } finally { await held.close(); } // what is added and is not so is mended, and a sketch stays one
	const against = swapSays({ words: { "Klucz podnosi szpilki do jednej linii.": "DENIED: each pin ends at a height of its own" }, differs: "Tu każda szpilka staje na innej wysokości." }), written = { n: 0 }, host = await stopgap(written, 0, {}, "", against, true);
	try {
		await ask(host, "jak zamek poznaje klucz");
		const ready = await host.until(async () => { const b = await host.board("home"); return b.author?.state === "ready" && b; });
		assert.equal(written.n, 4); // it went back to its author as long as there were tries
		await wait(120);
		const still = await host.board("home");
		assert.deepEqual([still.steps[0]!.box, ready.author!.differs], ["tree", "Tu każda szpilka staje na innej wysokości."]);
		assert.equal((await host.call("board.author", { boardId: ready.id, action: "accept" })).steps[0]!.box, "pin_lock");
	} finally { await host.close(); }
});
test("the order for a new box is held against the words of the board before anybody writes it", async () => {
	const prompts: string[] = [], order = "Pins of a lock in section, each lifted by its own tooth to one line. To drag: which key. Rule: it turns when all stand at the line.";
	const host = await boardHost({ sees: true, reader: swapSays({}, { claims: { "one tooth lifts all pins": "OTHER: each tooth lifts one" }, order }), ask: async (r) => {
		if (!r.context.systemPrompt!.includes(WRITES)) return plan({ fit: "stretch", missing: "One tooth lifts all pins at once to a line.", steps: [{ box: "tree", params: { paths: ["zamek > szpilka"] }, caption: "x" }], say: "Każdy ząbek podnosi jedną szpilkę." });
		prompts.push(JSON.stringify(r.context.messages));
		return prompts.at(-1)!.includes("It can be drawn") ? 'OK {"params": {"speed": 6}, "caption": "Szpilki", "sketch": false}' : '```python\nclass A(Box):\n    manifest = {"id": "pin_lock"}\n```';
	} });
	try {
		await landed(host);
		const first = host.readings.findIndex((r) => r.context.systemPrompt!.includes("not drawn yet"));
		assert.match(JSON.stringify(host.readings[first]!.context.messages), /THE WORDS:.*Każdy ząbek podnosi jedną szpilkę.*THE ORDER:.*One tooth lifts all pins/);
		assert.ok(prompts[0]!.includes("each lifted by its own tooth") && !prompts[0]!.includes("One tooth lifts all pins at once"));
		assert.match(prompts[0]!, /to be drawn as it is said here: one tooth lifts all pins: OTHER: each tooth lifts one/);
	} finally { await host.close(); }
});
test("shorter words for the narrow picture: drawn there, in still, slider and film, and nowhere else", async () => {
	const long = ["sugar", "pancreas", "insulin"], less = ["sugar", "gland", "insulin"];
	const host = await boardHost({ ask: () => plan({ steps: [{ box: "feedback_loop", params: { parts: long, gain: 2 }, caption: "Watch the level return", short: { parts: { of: long, as: less }, gain: { of: 2, as: 1 } } }] }) });
	try {
		await host.call("board.get", { scope: "home", view: "compact" });
		await host.call("board.ask", { scope: "home", text: "how insulin works", source: "typed", view: "compact" });
		const board = await host.until(async () => { const b = await host.call("board.get", { scope: "home", view: "compact" }); return b?.phase === "ready" && b.steps[0]!.films.compact.state === "ready" && b; }), at = { boardId: board.id, stepId: board.steps[0]!.id };
		assert.deepEqual([board.steps[0]!.params.parts, board.steps[0]!.params.gain], [long, 2]);
		await host.call("board.frame", { ...at, params: { gain: 3 }, width: 400, view: "compact" });
		await host.call("board.frame", { ...at, params: { gain: 3 }, width: 400, view: "wide" });
		assert.ok(await host.call("board.video", { ...at, view: "compact" }));
		const drawn = [...host.sent("frame"), ...host.sent("render")].filter((r) => r.params.parts?.[0] === "sugar"), of = (view: string) => drawn.filter((r) => (r.view ?? "wide") === view).map((r) => r.params.parts[1]);
		assert.ok(of("compact").length >= 3 && of("compact").every((word) => word === "gland"), JSON.stringify(of("compact")));
		assert.ok(of("wide").length >= 1 && of("wide").every((word) => word === "pancreas"));
		assert.ok(drawn.every((r) => r.params.gain !== 1)); // words only
	} finally { await host.close(); }
});
test("a new box is written and read in the language of the lesson, although the tutor asked for it in English", async () => {
	const prompts: string[] = [], show = "Show how the pins of a lock are lifted by the key";
	const host = await boardHost({ release: true, sees: true, ask: async (r) => {
		const said = JSON.stringify(r.context.messages), system = r.context.systemPrompt!;
		if (!system.includes(WRITES)) return plan({ fit: "stretch", missing: "pins lifted to a line", concept: "pin lock", title: "Szpilki w zamku", steps: [{ box: "tree", params: { paths: ["zamek > szpilka"] }, caption: "Patrz na szpilki" }], say: "Klucz podnosi szpilki do jednej linii." });
		prompts.push(said);
		if (said.includes("It can be drawn")) return `OK ${JSON.stringify({ params: { speed: 6 }, caption: "Szpilki stają równo.", sketch: false, point: "Zobacz, gdzie staje każda szpilka." })}`;
		return '```python\nclass A(Box):\n    manifest = {"id": "pin_lock"}\n```';
	} });
	try {
		await host.call("settings.save", { patch: { language: "en" } });
		await host.call("board.ask", { scope: "home", text: show, about: "Każdy ząbek klucza podnosi jedną szpilkę na właściwą wysokość.", source: "teacher" });
		await host.until(async () => (await host.board("home")).steps[0]?.box === "pin_lock");
		assert.match(prompts[0]!, /LANGUAGE: the learner reads Polish\. Every word of \\"example\\" is Polish/);
		assert.match(prompts[0]!, /Szpilki w zamku\. Klucz podnosi szpilki/); // the lesson's own words for the same things
		assert.match(prompts[1]!, /one sentence in Polish: what to look at in this picture/);
		assert.match(JSON.stringify(host.readings.at(-1)!.context.messages), /LANGUAGE of the words: Polish/);
		const now = await host.board("home");
		assert.deepEqual([now.say, now.steps[0]!.look], ["Klucz podnosi szpilki do jednej linii.", "Zobacz, gdzie staje każda szpilka."]);
	} finally { await host.close(); }
});
test("nobody's place is taken: moved, rated, comparing, asking or elsewhere, the new box is only offered", async () => {
	const touches: Record<string, (host: Awaited<ReturnType<typeof stopgap>>, board: Board) => Promise<unknown>> = {
		moved: (host, b) => host.call("board.set", { boardId: b.id, stepId: b.steps[0]!.id, params: { depth: 3 } }),
		rated: (host, b) => host.call("board.judge", { boardId: b.id, verdict: "kept" }),
		elsewhere: (host) => host.call("board.show", { scope: "home", steps: [{ box: "plain_steps" }] }),
	};
	for (const [name, touch] of Object.entries(touches)) {
		const host = await stopgap({ n: 0 }, 250), words = await ask(host, "jak zamek poznaje klucz");
		await host.until(async () => (await host.board("home")).author?.state === "writing");
		await touch(host, words);
		if (name === "elsewhere") await host.until(async () => (await host.call("board.boxes")).boxes.some((b) => b.id === "pin_lock"));
		else await host.until(async () => (await host.board("home")).author?.state === "ready");
		await wait(100);
		assert.equal((await host.board("home")).steps[0]!.box, name === "elsewhere" ? "plain_steps" : "tree", name);
		await host.close();
	}
});
test("a picture that only came close makes room for the box that somebody has looked at, one Undo from the old one", async () => {
	const written = { n: 0 }, host = await stopgap(written, 60, { fit: "none", steps: [{ box: "feedback_loop", params: { parts: ["a1", "b1", "c1"] }, caption: "" }] }, "", undefined, true);
	try {
		await ask(host, "jak zamek poznaje klucz");
		const now = await host.until(async () => { const b = await host.board("home"); return b.steps[0]!.box === "pin_lock" && b.phase === "ready" && b; });
		assert.deepEqual([now.author!.shown, now.fit, written.n], [true, "exact", 1]);
		assert.equal((await host.call("board.back", { boardId: now.id })).steps[0]!.box, "feedback_loop");
	} finally { await host.close(); }
});
test("the reader gets the finished film of each step as one picture, once", async () => {
	const host = await boardHost({ sees: true, ask: () => plan() });
	try {
		await ask(host, "insulin");
		const [{ context }] = host.readings as never as [{ context: { messages: { content: { type: string; data?: string; mimeType?: string }[] }[] } }], images = context.messages[0]!.content.filter(({ type }) => type === "image");
		assert.deepEqual([host.readings.length, images.map(({ data, mimeType }) => [Buffer.from(data!, "base64").toString(), mimeType])], [1, [["sheet film feedback_loop", "image/jpeg"]]]); // out of the film that the learner sees
		assert.equal(host.sent("sheet").length, 1);
		assert.equal(host.sent("render").length, 1);
	} finally { await host.close(); }
});
test("what is drawn is only offered when nobody could look at the new one; with new boxes switched off nothing is written for words either", async () => {
	const written = { n: 0 }, drawn = await stopgap(written, 0, { fit: "none", steps: [{ box: "feedback_loop", params: { parts: ["a1", "b1", "c1"] }, caption: "" }] });
	await ask(drawn, "jak zamek poznaje klucz");
	await drawn.until(async () => (await drawn.board("home")).author?.state === "ready");
	await wait(100);
	assert.equal((await drawn.board("home")).steps[0]!.box, "feedback_loop");
	await drawn.close();
	const off = await stopgap(written);
	await off.call("settings.save", { patch: { board: { growLibrary: false } } });
	const board = await ask(off, "jak zamek poznaje klucz");
	await wait(150);
	assert.deepEqual([written.n, (await off.board("home")).author!.state, board.steps[0]!.box], [1, "cancelled", "tree"]);
	await off.close();
});
test("which pictures hold only words", () => {
	const all = (...boxes: [string, object?][]) => wordsOnly(boxes.map(([box, params]) => ({ box, params: (params ?? {}) as never })));
	assert.deepEqual([all(["tree"]), all(["timeline"], ["analogy_bridge"]), all(["process_steps", { left: [] }]), all(["process_steps", { left: [80, 40] }]), all(["tree"], ["bars"]), all()], [true, true, true, false, false, false]);
});
