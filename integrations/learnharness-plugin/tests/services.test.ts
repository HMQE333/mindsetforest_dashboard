import assert from "node:assert/strict";
import test from "node:test";
import { isProblem } from "../src/shared/problem.ts";
import { createServices } from "../src/backend/services/index.ts";
import { explain, jsonIn } from "../src/backend/services/models.ts";
import { createHost } from "./fake-host.ts";

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test("jsonIn takes the answer, not a footnote, a draft or an example before it", () => {
	assert.deepEqual(jsonIn('Plan [1]: {"a":1}'), { a: 1 });
	assert.deepEqual(jsonIn('<think>{"steps":["draft"]}</think>{"see":"final","steps":[1]}', "steps"), { see: "final", steps: [1] });
	assert.deepEqual(jsonIn('For example {"steps":[0]}. My answer: {"steps":[1]} {"note":"done"}', "steps"), { steps: [1] });
	assert.deepEqual(jsonIn('{"result":{"steps":[1]}}', "steps"), { steps: [1] }, "wrapped once");
	assert.deepEqual(jsonIn('[{"id":1}]'), [{ id: 1 }]);
	assert.equal(jsonIn('{"other":1}', "steps"), undefined);
});
test("jsonIn does not take a value nested without end (adversary7)", () => {
	const deep = "[".repeat(5000) + "]".repeat(5000);
	for (const answer of [`{"steps":${deep}}`, `{"steps":[{"box":"a","params":{"gain":${deep}}}]}`]) assert.equal(jsonIn(answer, "steps"), undefined);
	assert.deepEqual(jsonIn(`{"note":${deep}} {"steps":[[[1]]]}`, "steps"), { steps: [[[1]]] });
});
test("jsonIn forgives trailing commas, line breaks in strings and single quotes", () => {
	assert.deepEqual(jsonIn(`{'say': 'it\\'s "here"', "caption": "two\nlines",\n "steps": [1, 2,],}`, "steps"), { say: 'it\'s "here"', caption: "two\nlines", steps: [1, 2] });
	assert.deepEqual(jsonIn('{"text":"a, ] b","path":"C:\\\\x\\\\y"}'), { text: "a, ] b", path: "C:\\x\\y" });
});
test("jsonIn: what a looping model writes does not freeze the app, and an answer after it is still found", () => {
	for (const junk of ["[", "[[ ", "{", '{"', "[1,", '{"a":[']) {
		const began = performance.now();
		assert.deepEqual(jsonIn(`${junk.repeat(100_000 / junk.length)} {"x":{"y":1},"steps":[{"a":1}]}`, "steps"), { x: { y: 1 }, steps: [{ a: 1 }] }, junk);
		assert.ok(performance.now() - began < 500, `${junk}: ${performance.now() - began} ms`); // was quadratic: seconds
	}
});

test("a silent model, a stalled one and an endless one end in time and are not called cancelled", async () => {
	let answer: () => AsyncIterable<string> | Promise<string>;
	const host = await createHost({ ask: () => answer() });
	const { models } = await createServices(host.ctx, {});
	const ask = (limits: { silent: number; total: number }, signal?: AbortSignal) => models.ask({ use: "planner", system: "", prompt: "", purpose: "user", limits, ...(signal ? { signal } : {}) });
	const late = (e: unknown) => isProblem(e, "model-failed") && /did not answer within/.test(e.message) && !!e.problem.fix;
	answer = () => new Promise(() => {});
	await assert.rejects(ask({ silent: 60, total: 5000 }), late);
	answer = async function* () { yield "{"; await new Promise(() => {}); };
	await assert.rejects(ask({ silent: 60, total: 5000 }), late);
	answer = async function* () { for (;;) { yield "x"; await wait(10); } };
	await assert.rejects(ask({ silent: 1000, total: 120 }), late);
	// Slow, but always giving a sign of life: longer in all than `silent`.
	answer = async function* () { for (const part of "abcdefgh") { yield part; await wait(20); } };
	assert.equal(await ask({ silent: 100, total: 5000 }), "abcdefgh");
	const stop = new AbortController();
	answer = () => new Promise(() => {});
	setTimeout(() => stop.abort(), 20);
	await assert.rejects(ask({ silent: 5000, total: 5000 }, stop.signal), (e) => isProblem(e, "cancelled"));
	await host.close();
});

test("a model with too little room: said before, and said again when an answer is cut off", async () => {
	const host = await createHost({ window: 8192, ask: () => ({ cut: '{"ste' }) });
	const s = await createServices(host.ctx, {});
	const { modelNotes } = await s.settingsView();
	assert.match(modelNotes!.planner!.message, /8192.*20000/);
	assert.match(modelNotes!.planner!.fix!, /Context.*Ollama/);
	await s.settings.save({ language: "pl" });
	await assert.rejects(s.models.ask({ use: "planner", system: "", prompt: "", purpose: "user" }), (e) => isProblem(e, "model-failed") && /ucięta/.test(e.message) && /Kontekst \(Context, co najmniej 20000\).*Ollam/.test(e.problem.fix!));
	await host.close();
	for (const window of [null, 200_000]) {
		const fine = await createHost({ window });
		assert.equal((await (await createServices(fine.ctx, {})).settingsView()).modelNotes, undefined);
		await fine.close();
	}
});

test("what providers say, in plain words, with the raw text only in the details", () => {
	for (const [raw, en, pl] of [
		['529: {"type":"error","error":{"message":"Overloaded"}}', /overloaded/, /przeciążony/], ["model overloaded (400)", /overloaded/, /przeciążony/],
		['401: {"error":{"message":"Incorrect API key provided"}}', /access key/, /klucz/], ["429 Too Many Requests", /too many requests/, /za dużo zapytań/],
		["You exceeded your current quota, please check your plan and billing details", /no credit/, /środki/], ["402 Payment Required", /no credit/, /środki/],
		["This model's maximum context length is 8192 tokens", /does not fit/, /nie mieści/], ["fetch failed", /could not be reached/, /nie ma z nim połączenia/], ["connect ECONNREFUSED 127.0.0.1:11434", /could not be reached/, /połączenia/],
		["Antigravity managed tasks support model selection and thinking level, not raw inference options.", /only inside lessons/, /tylko w lekcjach/], ["404 model not found", /does not know/, /nie zna/], ["strange", /reported an error/, /zgłosił błąd/],
	] as const) {
		const { why, detail } = explain(raw);
		assert.match(why.en, en, raw); assert.match(why.pl, pl, raw);
		assert.ok(detail, raw);
	}
	assert.ok(!explain(`401 for sk-${"a1".repeat(12)}`).detail!.includes("a1a1"));
});

test("pictures go to a model that takes them, as the app's own kind of message; every other gets the words, and a refusal is remembered", async () => {
	type Said = { role: string; content: string | { type: string; text?: string; data?: string; mimeType?: string }[] };
	const run = async (sees: boolean, answer: (picture: boolean) => string) => {
		const seen: { picture: boolean; content: Said["content"] }[] = [];
		const host = await createHost({ sees, ask: (r) => { const { content } = (r.context.messages as unknown as Said[])[0]!, picture = typeof content !== "string"; seen.push({ picture, content }); return answer(picture); } }), s = await createServices(host.ctx, {});
		const look = () => s.models.look({ use: "planner", purpose: "user", system: "eyes", prompt: "look", images: ["AAAA", "BBBB"], without: { system: "words", prompt: "read" } });
		return { look, seen, host };
	};
	const able = await run(true, () => "a wheel");
	assert.deepEqual(await able.look(), { text: "a wheel", saw: true });
	assert.deepEqual(able.seen[0]!.content, [{ type: "text", text: "look" }, { type: "image", data: "AAAA", mimeType: "image/jpeg" }, { type: "image", data: "BBBB", mimeType: "image/jpeg" }]);
	const blind = await run(false, () => "words");
	assert.deepEqual([await blind.look(), blind.seen.map((one) => one.content)], [{ text: "words", saw: false }, ["read"]]);
	// Refused by the provider, or lost on the way: the words are read at once, and nobody tries that again.
	for (const refusal of [() => { throw new Error('400: {"message":"this model does not support image input"}'); }, () => '{"sees":"NO IMAGE"}']) {
		const none = await run(true, (picture) => (picture ? refusal() : "words"));
		assert.deepEqual([await none.look(), await none.look()], [{ text: "words", saw: false }, { text: "words", saw: false }]);
		assert.deepEqual(none.seen.map((one) => one.picture), [true, false, false]);
		await none.host.close();
	}
	// A passing fault says nothing about pictures.
	let first = true;
	const busy = await run(true, (picture) => { if (picture && first) { first = false; throw new Error("503 overloaded"); } return picture ? "a wheel" : "words"; });
	assert.deepEqual([(await busy.look()).saw, (await busy.look()).saw], [false, true]);
	for (const one of [able, blind, busy]) await one.host.close();
});
