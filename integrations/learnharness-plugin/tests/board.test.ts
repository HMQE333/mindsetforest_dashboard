import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { isProblem } from "../src/shared/problem.ts";
import type { Compare } from "../src/shared/types.ts";
import { Engine } from "../src/backend/board/engine.ts";
import { codeIn, freeId } from "../src/backend/board/author.ts";
import { progress } from "../src/backend/board/setup.ts";
import { keyOf, pointsElsewhere } from "../src/backend/board/words.ts";
import { workerEnv } from "../src/backend/board/worker-process.ts";
import { boardHost, plan } from "./board-kit.ts";

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("an ask becomes a plan, stills and films; the same idea needs no model again", async () => {
	const host = await boardHost({ ask: () => plan() });
	const first = await host.call("board.ask", { scope: "chat_1", text: "Pokaż mi, jak insulina obniża cukier", source: "typed" });
	assert.equal(first.phase, "thinking");
	const board = await host.settled("chat_1"), calls = host.requests.length;
	assert.equal(board.planBy, "model");
	assert.deepEqual(board.steps[0]!.params, { title: "", parts: ["sugar", "pancreas", "insulin"], gain: 2, sign: "negative" });
	assert.equal(board.steps[0]!.films.wide.state, "ready");
	const step = board.steps[0]!.id;
	assert.match((await host.call("board.still", { boardId: board.id, stepId: step })).jpeg, /^\/9j\/2/);
	assert.match(Buffer.from((await host.call("board.video", { boardId: board.id, stepId: step }))!.mp4, "base64").toString(), /^film .*pancreas/);
	assert.ok(board.timing.plan! <= board.timing.firstFrame!);

	// The wording, an inflected wording, one the model foresaw, and the name of the concept.
	for (const text of ["pokaż jak insulina obniża cukier", "Jak insuliną obniża cukier?", "blood sugar regulation", "Insulin feedback loop"]) {
		await host.call("board.ask", { scope: "chat_2", text, source: "typed" });
		assert.equal((await host.settled("chat_2")).planBy, "graph", text);
	}
	assert.equal(host.requests.length, calls);
	const system = host.requests[0]!.context.systemPrompt!;
	for (const id of ["feedback_loop", "growth_curve", "plain_steps"]) assert.ok(system.includes(id));
	await host.close();
});

test("a rejected picture is not reused and the planner is told; a kept one keeps its numbers", async () => {
	const host = await boardHost({ ask: () => plan() });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	let board = await host.settled("home");
	await host.call("board.set", { boardId: board.id, stepId: board.steps[0]!.id, params: { gain: 4.5 } });
	await host.call("board.judge", { boardId: board.id, verdict: "kept" });
	await host.call("board.ask", { scope: "chat_9", text: "insulin", source: "typed" });
	const again = await host.settled("chat_9");
	assert.equal(again.steps[0]!.params.gain, 4.5);
	assert.equal(host.requests.length, 1);
	board = await host.call("board.judge", { boardId: board.id, verdict: "rejected" });
	const edge = (await host.call("board.graph")).edges[0]!;
	assert.deepEqual([edge.kept, edge.rejected], [0, 1]);
	await host.call("board.ask", { scope: "chat_9", text: "insulin", source: "typed" });
	await host.until(() => host.requests.length === 2);
	assert.match(JSON.stringify(host.requests[1]!.context.messages), /REJECTED/);
	await host.settled("chat_9");
	await host.close();
});

test("a change moves parameters on the same board and is not remembered as a wording", async () => {
	const answers = [plan(), plan({ mode: "change", steps: [{ box: "feedback_loop", params: { gain: 0.5 }, caption: "" }] })];
	const host = await boardHost({ ask: () => answers.shift()! });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const before = await host.settled("home");
	await host.call("board.ask", { scope: "home", text: "what if the pancreas is weaker", source: "typed" });
	const after = await host.settled("home");
	assert.equal(after.id, before.id);
	assert.equal(after.steps[0]!.id, before.steps[0]!.id);
	assert.deepEqual(after.steps[0]!.params, { ...before.steps[0]!.params, gain: 0.5 });
	assert.ok(after.steps[0]!.still > before.steps[0]!.still && after.revision > before.revision);
	assert.deepEqual(after.steps[0]!.films.wide.params, after.steps[0]!.params);
	const words = JSON.stringify((await host.call("board.graph")).nodes);
	assert.ok(!words.includes("weaker"));
	await host.close();
});

test("a wrong answer gets one correction that names every fault, then what is usable is used", async () => {
	const wrong = plan({ steps: [{ box: "feedback_loops", params: {}, caption: "" }, { box: "growth_curve", params: { rate: "fast", colour: 1 }, caption: "" }] });
	const answers = [wrong, wrong.replace('"colour":1', '"name":"sugar"')];
	const host = await boardHost({ ask: () => answers.shift()! });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const board = await host.settled("home");
	assert.equal(host.requests.length, 2);
	const said = JSON.stringify(host.requests[1]!.context.messages);
	for (const fault of ["feedback_loops", "is not on the shelf", "must be a number from 0 to 1", "no such parameter", "words of its own example"]) assert.ok(said.includes(fault), fault);
	assert.deepEqual(board.steps.map((step) => step.box), ["growth_curve"]);
	await host.close();

	const hopeless = await boardHost({ ask: () => "I would draw a nice loop." });
	await hopeless.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const failed = await hopeless.settled("home");
	assert.equal(failed.phase, "failed");
	assert.equal(failed.problem!.code, "bad-plan");
	assert.equal(hopeless.requests.length, 2);
	await hopeless.close();
});

test("what the engine cannot draw goes back to the planner once; a failed change gives the old picture back", async () => {
	const bad = plan({ steps: [{ box: "growth_curve", params: { title: "refuse", name: "x" }, caption: "" }] });
	const answers = [bad, plan(), plan({ mode: "change", steps: [{ box: "feedback_loop", params: { title: "refuse" }, caption: "" }] }), "nonsense"];
	const host = await boardHost({ ask: () => answers.shift()! });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const board = await host.settled("home");
	assert.match(JSON.stringify(host.requests[1]!.context.messages), /formula is not understood/);
	assert.equal(board.steps[0]!.box, "feedback_loop");
	assert.equal((await host.call("board.history", {})).boards.length, 1);
	await host.call("board.ask", { scope: "home", text: "what if it is different", source: "typed" });
	const back = await host.settled("home");
	assert.equal(back.phase, "failed");
	assert.deepEqual(back.steps[0]!.params, board.steps[0]!.params);
	assert.ok((await host.call("board.still", { boardId: back.id, stepId: back.steps[0]!.id })).jpeg);
	await host.close();
});

test("a newer ask replaces a running one, and nothing of the old one arrives", async () => {
	let release!: () => void;
	const held = new Promise<void>((ok) => { release = ok; });
	const host = await boardHost({ ask: async (r) => { if (JSON.stringify(r.context.messages).includes("first thing")) { await held; return plan({ title: "OLD", concept: "old" }); } return plan({ title: "NEW" }); } });
	await host.call("board.ask", { scope: "home", text: "first thing", source: "typed" });
	await host.until(() => host.requests.length === 1);
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const board = await host.settled("home");
	release();
	await new Promise((ok) => setTimeout(ok, 50));
	assert.equal(board.title, "NEW");
	assert.equal((await host.board("home")).title, "NEW");
	assert.ok(!JSON.stringify(await host.call("board.graph")).includes('"old"'));
	await host.close();
});

test("nothing fits: the nearest box now, a new one written behind, repaired, saved, offered and reused", async () => {
	let written = 0;
	const host = await boardHost({ ask: (r) => (r.context.systemPrompt!.includes("You write one new box")
		? JSON.stringify(r.context.messages).includes("It can be drawn") ? "OK" : ++written === 1 ? "```python\nimport os\nclass A(Box):\n    manifest = {\"id\": \"kidney_filter\"}\n```" : "Here:\n```python\nclass A(Box):\n    manifest = {\"id\": \"kidney_filter\"}\n```"
		: plan({ fit: "none", missing: "a filter that keeps large things back", concept: "kidney filtration" })) });
	await host.call("board.ask", { scope: "home", text: "how a kidney filters", source: "typed" });
	const ready = await host.until(async () => { const b = await host.board("home"); return b?.author?.state === "ready" && b; });
	assert.equal(ready.steps[0]!.box, "feedback_loop", "the picture is not swapped by itself");
	assert.equal(ready.author!.attempt, 2);
	assert.match(JSON.stringify(host.requests[2]!.context.messages), /imports are not allowed/);
	assert.equal(host.requests[1]!.purpose, "background");
	assert.ok(fs.existsSync(path.join(host.work, "data", "board", "boxes", "kidney_filter.py")));
	assert.ok((await host.call("board.boxes")).boxes.some((b) => b.id === "kidney_filter" && b.origin === "user"));
	const used = await host.call("board.author", { boardId: ready.id, action: "accept" });
	assert.equal(used.steps[0]!.box, "kidney_filter");
	assert.equal(used.steps[0]!.params.speed, 4);
	await host.settled("home");
	const calls = host.requests.length;
	await host.call("board.ask", { scope: "chat_2", text: "kidney filtration", source: "typed" });
	assert.equal((await host.settled("chat_2")).steps[0]!.box, "kidney_filter");
	assert.equal(host.requests.length, calls);
	await host.call("board.removeBox", { box: "kidney_filter" });
	assert.ok(!(await host.call("board.boxes")).boxes.some((b) => b.id === "kidney_filter"));
	// What was drawn with it is kept, and says why it cannot be drawn anew: here deleted, elsewhere from an extra pack that is not there.
	const left = (await host.board("chat_2"))!;
	assert.equal(left.steps[0]!.box, "kidney_filter");
	await assert.rejects(host.call("board.frame", { boardId: left.id, stepId: left.steps[0]!.id, params: { speed: 7 }, width: 480, view: "wide" }), (e) => isProblem(e, "engine-failed") && /no longer on the shelf/.test((e as Error).message));
	await assert.rejects(host.call("board.removeBox", { box: "feedback_loop" }), (e) => isProblem(e, "not-found"));
	await host.close();
});

test("four failed attempts end the author and do not start it again by itself", async () => {
	let written = 0;
	const host = await boardHost({ ask: (r) => (r.context.systemPrompt!.includes("You write one new box") ? (written++, "import os") : plan({ fit: "none", missing: "x" })) });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	await host.until(async () => (await host.board("home"))?.author?.state === "failed");
	assert.equal(written, 4);
	await host.until(async () => fs.readFileSync(path.join(host.work, "data/board/graph.json"), "utf8").includes("authorFailedAt"));
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const board = await host.settled("home");
	assert.equal(written, 4);
	assert.equal(board.author!.state, "cancelled");
	await host.close();
});

test("sliders: latest wins, nothing queues, letting go saves and films the last value", async () => {
	const host = await boardHost({ ask: () => plan() });
	await host.call("board.show", { scope: "home", steps: [{ box: "growth_curve", params: { title: "slow" } }] });
	const board = await host.settled("home");
	const at = { boardId: board.id, stepId: board.steps[0]!.id };
	const before = host.sent("frame").length;
	const drags = await Promise.all(Array.from({ length: 12 }, (_, i) => host.call("board.frame", { ...at, params: { rate: i / 20 } })));
	const drawn = drags.filter((d) => "jpeg" in d);
	assert.ok(drawn.length >= 1 && drawn.length <= 2, String(drawn.length));
	assert.equal((drags.at(-1) as unknown as { params: { rate: number } }).params.rate, 0.55);
	assert.equal(host.sent("frame").length - before, drawn.length);
	assert.equal((await host.board("home")).steps[0]!.params.rate, 0.1, "a drag changes nothing saved");
	await Promise.all([0.3, 0.4, 0.9].map((rate) => host.call("board.set", { ...at, params: { rate } })));
	await host.settled("home");
	const film = await host.call("board.video", at);
	assert.equal(film!.params.rate, 0.9);
	assert.match(Buffer.from(film!.mp4, "base64").toString(), /"rate":0.9/);
	assert.equal(host.requests.length, 0);
	await host.close();
});

test("a crashing worker is replaced; a disable leaves no process", async () => {
	const host = await boardHost();
	await host.call("board.show", { scope: "home", steps: [{ box: "growth_curve", params: { title: "crash" } }] });
	assert.equal((await host.settled("home")).problem?.code, "engine-failed");
	assert.equal((await host.call("setup.status")).state, "ready");
	await host.call("board.show", { scope: "home", steps: [{ box: "growth_curve" }] });
	assert.equal((await host.settled("home")).phase, "ready");
	const pids = host.sent("start").map((r) => r.pid);
	assert.ok(pids.some(alive));
	await host.close();
	assert.deepEqual(pids.filter(alive), []);
});

test("the engine hears in which language the words of a picture are: numbers are written differently", async () => {
	const host = await boardHost(), engine = new Engine(host.launch);
	const lang = async (names: string[], compare?: Compare) => { await engine.frame("growth_curve", { names }, 100, { compare }); return host.sent("frame").at(-1).lang; };
	try {
		assert.deepEqual([await lang(["Pływanie"]), await lang(["the price"]), await lang(["auto"])], ["pl", "en", undefined]);
		assert.equal(await lang(["auto"], { params: {}, name: "przed podwyżką", other: "po" }), "pl");
		engine.fallback = () => "pl";
		assert.equal(await lang(["auto"]), "pl");
		await engine.facts("growth_curve", [{ names: ["Pływanie"] }]);
		assert.equal(host.sent("facts").at(-1).lang, "pl");
	} finally {
		await engine.stop();
		await host.close();
	}
});
test("an engine that hangs is stopped after its time, and an idle one goes away", async () => {
	const host = await boardHost();
	const engine = new Engine(host.launch, 60);
	await engine.catalog();
	const [pid] = engine.pids();
	await host.until(() => !alive(pid!));
	assert.equal((await engine.frame("growth_curve", {}, 100)).ms, 1, "it comes back when needed");
	await engine.stop();
	await host.close();
});

test("without an engine every op says what is missing and where to go", async () => {
	const host = await boardHost({ ready: false });
	await host.call("settings.save", { patch: { language: "pl" } });
	assert.equal((await host.call("setup.status")).state, "missing");
	await assert.rejects(host.call("board.ask", { scope: "home", text: "insulin", source: "typed" }), (e) => isProblem(e, "no-python") && e.problem.goTo === "setup" && /przygotowany/.test(e.message));
	assert.equal(await host.call("board.get", { scope: "home" }), null);
	assert.deepEqual(host.tools("teacher"), []);
	assert.deepEqual(host.instructions("teacher"), []);
	await host.call("settings.save", { patch: { python: "/nowhere/python" } });
	assert.equal((await host.until(async () => { const st = await host.call("setup.status"); return st.state === "failed" && st; })).problem!.code, "no-python");
	// An interpreter that runs but has no OpenGL.
	fs.writeFileSync(`${host.log}.dead`, "");
	await host.call("settings.save", { patch: { python: host.shim } });
	const status = await host.until(async () => { const st = await host.call("setup.status"); return st.state === "failed" && /OpenGL/.test(st.problem!.message) && st; });
	assert.equal(status.problem!.code, "engine-failed");
	assert.ok(status.problem!.fix);
	await host.close();
});

test("boards survive a restart; one that was thinking does not think for ever", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-keep-"));
	const one = await boardHost({ ask: () => plan(), dataDirectory });
	await one.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	const board = await one.settled("home");
	const python = one.shim;
	await new Promise((ok) => setTimeout(ok, 50));
	await one.close();
	const two = await boardHost({ dataDirectory, ready: false });
	const same = await two.board("home");
	assert.deepEqual([same.id, same.steps[0]!.still, same.steps[0]!.films.wide.state], [board.id, board.steps[0]!.still, "ready"]);
	assert.ok((await two.call("board.still", { boardId: same.id, stepId: same.steps[0]!.id })).jpeg);
	assert.ok(python);
	const copy = await two.call("board.open", { boardId: board.id, scope: "chat_5" });
	assert.ok(copy.id !== board.id && (await two.call("board.video", { boardId: copy.id, stepId: copy.steps[0]!.id })));
	await two.call("board.delete", { boardId: board.id });
	assert.equal(await two.call("board.get", { scope: "home" }), null);
	await two.close();
	fs.rmSync(dataDirectory, { recursive: true, force: true });
});

test("the tutor's tool says what is really shown, yields to the learner, and can be switched off", async () => {
	let held: Promise<void> | undefined;
	const host = await boardHost({ ask: async () => { await held; return plan({ fit: "stretch", missing: "the liver" }); }, release: true });
	await host.call("settings.save", { patch: { language: "en", board: { growLibrary: false } } });
	assert.deepEqual([host.tools("prober").length, host.tools("practice").length, host.tools("teacher").length], [0, 0, 1]);
	assert.match(host.instructions("teacher")[0]!, /show_on_board/);
	const tool = host.tools("teacher", "chat_7")[0]!;
	const result = await tool.execute("1", { request: "How insulin brings blood sugar down" });
	const text = (result.content[0] as { text: string }).text;
	assert.match(text, /Insulin holds the level.*\n.*feedback loop.*Number = 2 \(0\.\.5\)/s);
	assert.match(text, /approximation/);
	assert.equal(result.details.boardId, (await host.board("chat_7")).id);
	assert.equal(result.details.boxes[0].box, "feedback_loop");
	await host.settled("chat_7");

	let release!: () => void;
	held = new Promise((ok) => { release = ok; });
	await host.call("board.ask", { scope: "chat_7", text: "something of my own", source: "typed" });
	assert.match(((await tool.execute("2", { request: "compound interest" })).content[0] as { text: string }).text, /learner has just asked/);
	release();
	await host.settled("chat_7");
	await host.call("settings.save", { patch: { board: { tutorDraws: false } } });
	assert.deepEqual([host.tools("teacher"), host.instructions("teacher")], [[], []]);
	await host.close();
});

test("pruning removes the idea and its links; ids go back as they came", async () => {
	const host = await boardHost({ ask: () => plan() });
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	await host.settled("home");
	const graph = await host.call("board.graph");
	assert.deepEqual(graph.nodes.map((n) => n.id), ["concept.insulin-feedback-loop", "box.feedback_loop"]);
	assert.equal(graph.edges[0]!.from, graph.nodes[0]!.id);
	const cut = await host.call("board.prune", { edges: [graph.edges[0]!.id] });
	assert.equal(cut.edges.length, 0);
	await host.call("board.ask", { scope: "home", text: "insulin", source: "typed" });
	await host.until(() => host.requests.length === 2);
	await host.settled("home");
	assert.deepEqual(await host.call("board.prune", { nodes: ["concept.insulin-feedback-loop"] }), { nodes: [], edges: [] });
	await host.close();
});

test("a box's gallery picture is drawn once", async () => {
	const host = await boardHost();
	await host.call("board.thumb", { box: "growth_curve" });
	const n = host.sent("frame").length;
	assert.match((await host.call("board.thumb", { box: "growth_curve" })).jpeg, /^\/9j\/2/);
	assert.equal(host.sent("frame").length, n);
	await host.close();
});

test("wordings: inflection and courtesy do not matter, order and meaning do", () => {
	assert.equal(keyOf("Pokaż mi proszę, jak działa insulina"), keyOf("insuliny"));
	assert.equal(keyOf("How does insulin work?") === "" || keyOf("show me insulin") === keyOf("visualize insulin"), true);
	for (const [a, b] of [["heat to work", "work to heat"], ["pendulum with friction", "pendulum without friction"], ["put option", "call option"], ["elektron", "elektroda"], ["the mean", "the"]]) assert.notEqual(keyOf(a!), keyOf(b!), `${a} / ${b}`);
	assert.ok(pointsElsewhere("pokaż to inaczej") && pointsElsewhere("show this") && !pointsElsewhere("show how this enzyme cuts protein"));
});

test("small parts: code from an answer, a free id, uv's progress, a bare environment", () => {
	assert.equal(codeIn("text\n```python\nx = 1\n```\n```python\nclass A(Box):\n    pass\n```\nbye"), "class A(Box):\n    pass");
	assert.deepEqual(freeId('m = {"id": "loop", "x": "loop"}', "loop", new Set(["loop", "loop_2"])), { source: 'm = {"id": "loop_3", "x": "loop"}', id: "loop_3" });
	const shares: number[] = [], read = progress(() => {}, (n) => shares.push(n));
	for (const line of ["Downloading scipy (30.0MiB)", "Downloading numpy (10.0MiB)", " Downloaded numpy", " Downloaded scipy"]) read(line);
	assert.deepEqual(shares, [0.25, 0.99]);
	const env = workerEnv({ PATH: "/bin", OPENROUTER_API_KEY: "k", GITHUB_TOKEN: "t", Path: "p", SystemRoot: "w" });
	assert.deepEqual(Object.keys(env).filter((k) => /KEY|TOKEN/.test(k)), []);
	assert.ok(env.PATH && env.SystemRoot);
});

test("the same short question costs a model call once, also beside another picture (ux11)", async () => {
	const host = await boardHost({ ask: (r) => (JSON.stringify(r.context.messages).includes("magnes") ? plan({ concept: "magnet field", title: "Magnes ma dwa bieguny", also: [], steps: [{ box: "plain_steps", params: { items: ["N", "S"] }, caption: "" }] }) : plan({ also: [] })) });
	for (const text of ["insulina we krwi", "jak działa magnes", "insulina we krwi", "jak działa magnes"]) { await host.call("board.ask", { scope: "home", text, source: "typed" }); await host.settled("home"); }
	assert.equal(host.requests.length, 2);
	assert.equal((await host.board("home")).title, "Magnes ma dwa bieguny");
	await host.close();
});

test("words that nobody could read are not replaced by those of the box's example (adversary5)", async () => {
	const good = plan(), broken = [{ parts: [["sugar"], { b: 1 }, null] }, [["gain", 2]], {}].map((params) => plan({ title: "Insulin holds the level", steps: [{ box: "feedback_loop", params, caption: "" }] }));
	let answer = good;
	const host = await boardHost({ ask: () => answer });
	await host.call("board.ask", { scope: "home", text: "compound interest", source: "typed" });
	const before = await host.settled("home");
	for (answer of broken) {
		await host.call("board.ask", { scope: "home", text: "how insulin works in the body", source: "typed" });
		const after = await host.settled("home");
		assert.deepEqual([after.phase, after.problem?.code, after.id, after.steps[0]!.params.parts], ["failed", "bad-plan", before.id, ["sugar", "pancreas", "insulin"]], answer);
	}
	await host.close();
});
