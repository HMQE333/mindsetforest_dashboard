/** A true sentence is not lost, and a new box takes a place only when nothing in it is in doubt. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { aloud, framesIn, openNote, verdictOf, type Reading } from "../src/backend/board/check.ts";
import { makePlan } from "../src/backend/board/planner.ts";
import { swapIn, swapPrompt, unread, wordsStay } from "../src/backend/board/swap.ts";
import { sendsTheEye, sentences } from "../src/backend/board/wording.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { FactRow, Manifest, PlanStep } from "../src/shared/types.ts";
import { boardHost, FRAMES_WELL, plan, WELL } from "./board-kit.ts";

const step = (more: object = {}): PlanStep => ({ box: "bars", params: { names: ["a"], values: [1] }, caption: "Miasto ma więcej", ...more });
const said = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "said.json"), "utf8")) as { tells: string[]; states: string[] };

test("of all the sentences that models wrote in four exams the program takes away only those that tell the learner to look", () => {
	assert.ok(said.states.length > 250 && said.tells.length > 40);
	for (const text of said.states) { assert.ok(!sendsTheEye(text), text); assert.equal(wordsStay(text), text); }
	for (const text of said.tells) assert.ok(sendsTheEye(text), text);
	// Beside a reader who marks nothing, too, and in any mix.
	const say = [...said.states.slice(0, 3), said.tells[0], ...said.states.slice(3, 6)].join(" "), swap = swapIn(JSON.stringify(WELL), { title: "x", say, steps: [step()] }, "", "pl", () => false)!;
	assert.equal(swap.say, sentences(say).filter((part) => part !== said.tells[0]).join(" "));
});
test("a doubtful sentence goes only when the reader says that it speaks of an old picture, and a true one may be kept in life", () => {
	const before = { title: "x", say: "Woda schodzi po krzywej do rowu. Na wykresie rośnie druga linia. Porównaj ceny w dwóch sklepach.", steps: [step()] }, swap = (more: object) => swapIn(JSON.stringify({ ...WELL, ...more }), before, "", "pl", () => false)!.say;
	assert.equal(swap({}), "Woda schodzi po krzywej do rowu. Na wykresie rośnie druga linia.");
	assert.equal(swap({ words: { A: "SHOWN", B: "POINTS: the old chart", C: "LIFE" } }), "Woda schodzi po krzywej do rowu. Porównaj ceny w dwóch sklepach.");
	// Marked, and nothing in it is about a drawing: one witness is not enough.
	assert.equal(swapIn(JSON.stringify({ ...WELL, words: { A: "POINTS" } }), { ...before, say: "Chleb czerstwieje w lodówce." }, "", "pl", () => false)!.say, "Chleb czerstwieje w lodówce.");
	assert.deepEqual(unread(before), { say: before.say, instead: [] });
	assert.ok(!("instead" in unread({ ...before, steps: [step(), step(), step()] }))); // no room for one more
	const r = { text: "x", about: "", lang: "pl", plan: { title: "x", say: "", concept: "", fit: "exact", steps: before.steps }, manifests: [{ id: "bars", title: { en: "b", pl: "b" }, says: { en: "", pl: "" }, params: {} } as unknown as Manifest], rows: [], line: () => "", contrast: false, remarks: [], doubts: [] } as Reading;
	assert.match(swapPrompt(r, { ...r, plan: { ...r.plan, say: before.say } }), /SAY OF EACH OF THESE whether it is about the thing itself.*: A, B\n/);
});
test("a new picture is put in the place only when it was seen moment by moment, nothing is in doubt and it is the one to keep", () => {
	const doubt = (more: object) => swapIn(JSON.stringify({ ...WELL, ...more }), { title: "x", say: "Tak jest.", steps: [step()] }, "", "pl", () => false)!.doubt;
	assert.equal(doubt({}), undefined);
	assert.equal(doubt({ keep: "OLD: it answers in full" }), "");
	assert.equal(doubt({ keep: undefined }), "");
	assert.equal(doubt({ frames: { first: FRAMES_WELL.first } }), "");
	assert.equal(doubt({ doubt: "Kolor liści może być inny." }), "Kolor liści może być inny.");
	assert.equal(doubt({ frames: { ...FRAMES_WELL, first: { ...FRAMES_WELL.first, where: "the ball in the hand and on the floor, TWICE" } } }), "");
	assert.deepEqual(framesIn(FRAMES_WELL), { odd: [], whole: true });
});
const PIN = '```python\nclass A(Box):\n    manifest = {"id": "pin_lock"}\n```';
test("a box in doubt is offered beside the old picture, says so, serves no other question until it is taken, and is one click away", async () => {
	const planned: string[] = [];
	const host = await boardHost({ sees: true, reader: async (r) => JSON.stringify(r.context.systemPrompt!.includes("take a place on the board") ? { ...WELL, keep: "OLD: enough", doubt: "Sprężyny mogą być inne." } : WELL), ask: async (r) => {
		if (!r.context.systemPrompt!.includes("You write one new box")) { planned.push(r.context.systemPrompt!); return plan({ fit: "none", missing: "pins lifted to a line", concept: planned.length > 1 ? "door" : "pin lock", steps: [{ box: "tree", params: { paths: ["zamek > szpilka"] }, caption: "Części" }], say: "Klucz podnosi szpilki." }); }
		return JSON.stringify(r.context.messages).includes("It can be drawn") ? 'OK {"params": {"speed": 6}, "caption": "Szpilki stają równo.", "sketch": false}' : PIN;
	} });
	try {
		await host.call("board.ask", { scope: "home", text: "jak zamek poznaje klucz", source: "typed" });
		const ready = await host.until(async () => { const b = await host.board("home"); return b?.author?.state === "ready" && b.phase === "ready" && b; });
		await new Promise((ok) => setTimeout(ok, 120));
		assert.deepEqual([(await host.board("home")).steps.map((one) => one.box), ready.author!.doubt], [["tree"], "Sprężyny mogą być inne."]);
		await host.call("board.ask", { scope: "other", text: "z czego są drzwi", source: "typed" });
		await host.until(async () => (await host.board("other"))?.phase === "ready");
		assert.ok(!planned[1]!.includes("pin_lock"));
		assert.equal((await host.call("board.author", { boardId: ready.id, action: "accept" })).steps[0]!.box, "pin_lock");
	} finally { await host.close(); }
});

// ---------------------------------------------------------------- a change that is done
const both = (text: string) => ({ en: text, pl: text }), list = { type: "list", item: "text", minItems: 1, maxItems: 8, max: 30, default: ["A"], label: both("n") };
const shelf = [{ id: "process_steps", title: both("s"), says: both("s."), good_for: [], shape: [], origin: "builtin", example: {}, params: { stages: list }, facts: {} }] as unknown as Manifest[];
test("a change of a list that is carried out in full orders no new box; one that leaves something to be drawn still does", async () => {
	const board = { title: "Ciasto", concept: "cake", say: "Najpierw mąka.", asked: ["jak upiec ciasto"], steps: [{ box: "process_steps", params: { stages: ["mąka", "woda", "piec"] }, caption: "Po kolei" }] } as never;
	const answer = { see: "x", mode: "change", fit: "stretch", missing: "a cake being baked", concept: "cake", title: "Ciasto", say: "Teraz wody nie ma.", also: [], steps: [{ box: "process_steps", params: { stages: ["mąka", "mleko", "piec"] }, caption: "Po kolei" }] };
	const after = async (reader: object, sent = answer as object) => {
		const s = { log: { info() {}, warn() {} }, problem: (code: string) => new Error(code), models: { stronger: async () => false, sees: async () => false, ask: async () => JSON.stringify(sent), look: async () => ({ text: JSON.stringify({ wrong: "", ...reader }), saw: true }) } };
		const draft = await makePlan(s as unknown as Services, { text: "zamiast wody mleko", lang: "pl", about: "", board, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, byTutor: false, signal: new AbortController().signal, facts: async (steps) => steps.map((one): FactRow => ({ params: one.params, facts: {}, warnings: [] })) });
		const { plan: now } = (await draft.check()) ?? draft;
		return [now.fit, now.missing];
	};
	assert.deepEqual(await after({ asked: "YES", thing: "the order of steps; NONE" }), ["exact", undefined]);
	assert.deepEqual(await after({ asked: "YES", thing: "how it rises; NAMED", order: "a cake that rises" }), ["stretch", "a cake being baked"]);
	assert.deepEqual(await after({ asked: "the milk is missing", thing: "the order; NONE" }), ["stretch", "a cake being baked"]);
	assert.deepEqual(await after({ asked: "YES", thing: "NONE" }, { ...answer, mode: "new" }), ["stretch", "a cake being baked"]);
});

// ---------------------------------------------------------------- what a reader adds, and lines said aloud
test("a sentence that the reader adds rests on words that are there", () => {
	const r = { text: "mój pies szczeka na kuriera, a kot śpi", about: "", lang: "pl", plan: { title: "Pies", say: "Pies broni domu.", concept: "", fit: "exact", steps: [step()] } } as unknown as Reading, open = openNote(verdictOf('{"told":{"a kot śpi":"LEFT OUT"},"wrong":""}')!, r)!;
	const say = (from?: object) => open.say(JSON.stringify({ sentence: "Kot śpi, bo domu broni pies.", from }));
	assert.equal(say({ "the cat sleeps": "a kot śpi", "the dog guards": "Pies broni domu" }), "Pies broni domu. Kot śpi, bo domu broni pies.");
	for (const from of [undefined, {}, { "the cat sleeps": "a kot śpi", "cats hear less": "NEW" }, { "cats hear less": "koty zwykle słyszą gorzej" }]) assert.equal(say(from), "", JSON.stringify(from));
});
test("each line of a tree and of other pictures of parts is said aloud, brothers together, and one that is false counts", () => {
	assert.deepEqual(aloud({ box: "tree", params: { paths: ["ssaki > pies", "ssaki > wieloryb > płetwal"] } }), ['"pies" and "wieloryb" come from, or are parts or kinds of, one and the same thing: "ssaki", so they are related through it', '"płetwal" comes from, or is a part or kind of, "wieloryb"']);
	assert.deepEqual(aloud({ box: "parts_of_whole", params: { wholes: ["bilet"], parts: ["podatek", "paliwo", "hotel"], values: [1, 3, 0] } }), ['"bilet" is made up of "podatek" and "paliwo" and of nothing else']);
	assert.deepEqual(aloud({ box: "cut_open", params: { layers: ["skórka", "miąższ"] } }), ['"miąższ" lies right under "skórka"']);
	assert.equal(aloud({ box: "sets_overlap", params: { left: "kot", right: "pies", both: ["sierść"], only_left: ["mruczy"], only_right: [] } }).length, 2);
	assert.deepEqual(aloud(step()), []);
	const verdict = verdictOf('{"aloud":{"1":"FALSE: they have two different roots","2":"TRUE"},"wrong":""}')!;
	assert.ok(!verdict.ok && verdict.kind === "picture" && /two different roots/.test(verdict.why) && verdict.other);
	assert.ok(verdictOf('{"aloud":{"1":"TRUE"},"wrong":""}')!.ok);
});
