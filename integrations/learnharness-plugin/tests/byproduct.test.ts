import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { occurs } from "../src/backend/byproduct/check.ts";
import { isProblem } from "../src/shared/problem.ts";
import { createHost, type HostOptions } from "./fake-host.ts";
import { INSULIN, lesson, tutor, until } from "./lesson.ts";
import { startMockForest } from "./mock-forest.ts";

const item = (title: string, body: string, quote: string, more: object = {}) => ({ kind: "metaphor", title, body, quote, known: "", ...more });
const KEY = item("The key that vanishes", "Insulin is a key cut for one night: it opens the cell door, then melts in the lock, so the door shuts by itself. A real key would stay in your pocket.", "it opens channels in muscle and fat cells");
const DIP = item("The swing that goes past", "The level is a swing pushed a moment too long: the push has stopped, yet it still travels past the middle before it returns. A swing stores the push; blood only stores the insulin.", "the level dips slightly below its resting value");
type Work = NonNullable<HostOptions["work"]>;
async function collecting(work: Work, options: HostOptions = {}) {
	const sessions = { chat_1: lesson() };
	const host = await createHost({ sessions, work, ...options });
	await host.activate();
	await host.call("byproduct.wishes", { wishes: { on: true, kinds: ["metaphor", "video-idea"], text: "for people who hate biology" } });
	const get = () => host.call("byproduct.get", { chatId: "chat_1" });
	return { host, sessions, get, async settled(n: number) { host.turnSettled("chat_1"); await until(() => host.tasks.length === n); return until(async () => { const v = await get(); return !v.working && v; }); } };
}

test("off until wishes are set, and only on new material (O5)", async () => {
	const host = await createHost({ sessions: { chat_1: lesson() }, work: () => ({ items: [] }) });
	await host.activate();
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30));
	assert.equal((await host.call("byproduct.wishes")).on, false);
	await host.call("byproduct.wishes", { wishes: { on: true } }); // on, but nothing wished for
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30));
	assert.equal(host.tasks.length, 0);
	await assert.rejects(host.call("byproduct.run", { chatId: "chat_1" }), (e) => isProblem(e, "bad-input"));
	await host.call("byproduct.wishes", { wishes: { text: "ideas for shorts" } }); // free words alone are a wish
	host.turnSettled("chat_1"); host.turnSettled("chat_1");
	await until(() => host.tasks.length === 1);
	assert.deepEqual((host.tasks[0]!.options.input as any).kinds, ["custom"]);
	assert.equal(host.tasks[0]!.options.purpose, "background");
	await until(async () => !(await host.call("byproduct.get", { chatId: "chat_1" })).working);
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30));
	assert.equal(host.tasks.length, 1, "nothing new was taught, and an empty answer was fine");
	// The only trace is a number; topics that could interrupt do not exist.
	const mine = host.events.filter((e) => e.topic.startsWith("byproduct"));
	assert.ok(mine.length && mine.every((e) => Object.keys(e.data).sort().join() === "chatId,fresh,working"));
	await host.close();
});

test("quotes, kinds and anchors are checked; repeats in other words are dropped (O6)", async () => {
	const again = item("A key that melts", "Think of insulin as a key made for one night: it opens the door of the cell, melts in the lock, and the door shuts by itself.", "It works like a key");
	const answers = [
		{ items: [KEY, item("Made up", KEY.body.replace("key", "rope"), "the liver sings in the evening"), item("Not wished", DIP.body, DIP.quote, { kind: "story" }), item("Who", DIP.body, DIP.quote, { known: "K7" }), DIP] },
		{ items: [again] },
	];
	const { host, sessions, get, settled } = await collecting(() => answers.shift());
	const first = await settled(1);
	assert.deepEqual(first.items.map((i) => i.title), [KEY.title, DIP.title]);
	assert.equal(first.fresh, 2);
	const prompt = host.tasks[0]!.options.prompt;
	assert.match(prompt, /for people who hate biology/); assert.ok(!prompt.includes("SECRET THOUGHT") && !prompt.includes("one question about thermostats"));
	sessions.chat_1.messages!.push(tutor(`${INSULIN[2]} ${INSULIN[0]} ${INSULIN[1]}`) as never);
	const second = await settled(2);
	assert.match(host.tasks[1]!.options.prompt, /<collected>\n- metaphor: The key that vanishes/);
	assert.equal(second.items.length, 2, "the melting key is the vanishing key");
	assert.equal((await get()).problem, undefined);
	await host.close();
});

test("quote comparison forgives typography, not invention", () => {
	const passage = "The result of the action **weakens the action**. It’s called “negative feedback” — see [this](http://x).";
	for (const ok of ["the result of the action weakens the action", "It's called \"negative feedback\" - see this", "“The result of the action weakens…”"]) assert.ok(occurs(ok, passage), ok);
	for (const no of ["the result of the action strengthens the action", "action", "", "of the"]) assert.ok(!occurs(no, passage), no);
});

test("seen, pinned, dismissed: they change the next prompt and never come back", async () => {
	const answers = [{ items: [KEY, DIP] }, { items: [KEY] }];
	const { host, sessions, get, settled } = await collecting(() => answers.shift());
	const { items } = await settled(1);
	assert.equal((await host.call("byproduct.seen", { chatId: "chat_1" })).fresh, 0);
	await host.call("byproduct.mark", { chatId: "chat_1", itemId: items[0]!.id, as: "dismissed" });
	await host.call("byproduct.mark", { chatId: "chat_1", itemId: items[1]!.id, as: "pinned" });
	assert.deepEqual((await get()).items.map((i) => i.title), [DIP.title]);
	assert.deepEqual((await host.call("byproduct.pinned")).items.map((i) => i.title), [DIP.title]);
	sessions.chat_1.messages!.push(tutor(INSULIN.join("\n\n")) as never);
	await settled(2);
	assert.match(host.tasks[1]!.options.prompt, /Pinned:\n- metaphor: The swing[\s\S]*Dismissed:\n- metaphor: The key that vanishes/);
	assert.deepEqual((await get()).items.map((i) => i.title), [DIP.title], "a dismissed item is not offered again");
	await host.close();
});

test("anchors come from the active context; nobody reading means no more passes", async () => {
	let n = 0;
	const word = () => [...(1000 + 37 * n++).toString(26)].map((c) => "bcdfghjklmnpqrstvwxzaeiouy"[parseInt(c, 26)]).join("").repeat(2);
	const { host, sessions, settled } = await collecting(() => ({ items: Array.from({ length: 3 }, () => item(`${word()} ${word()}`, Array.from({ length: 9 }, word).join(" "), "releases less insulin", { known: "K1" })) }), { ask: () => { throw new Error("no"); } });
	const { id } = await host.call("context.save", { pack: { name: "x", goal: "Explain the body", becoming: "", knows: "Thermostat", sources: [] } });
	await host.call("context.toggle", { id, on: true });
	const { items } = await settled(1);
	assert.equal(items[0]!.anchorName, "Thermostat"); assert.equal(items[0]!.anchorId, `${id}.a1`);
	assert.match(host.tasks[0]!.options.prompt, /Goal: Explain the body[\s\S]*K1 Thermostat/);
	for (let i = 2; i <= 4; i++) { sessions.chat_1.messages!.push(tutor(INSULIN.join("\n\n")) as never); await settled(i); }
	assert.equal((await host.call("byproduct.get", { chatId: "chat_1" })).fresh, 12);
	sessions.chat_1.messages!.push(tutor(INSULIN.join("\n\n")) as never);
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 40));
	assert.equal(host.tasks.length, 4);
	await host.close();
});

test("failures stay in the panel, stop after three, and lose no material", async () => {
	let fail = true;
	const { host, get } = await collecting(() => { if (fail) throw new Error("quota"); return { items: [KEY] }; });
	for (let i = 1; i <= 5; i++) { host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30)); }
	assert.equal(host.tasks.length, 3);
	assert.match((await get()).problem!.message, /quota/);
	fail = false;
	await host.call("byproduct.run", { chatId: "chat_1" });
	const state = await until(async () => { const v = await get(); return v.items.length > 0 && v; });
	assert.equal(host.tasks.at(-1)!.options.purpose, "user"); assert.equal(state.problem, undefined);
	assert.ok((host.tasks.at(-1)!.options.input as any).passage.includes("pancreas"));
	await host.close();
});

test("saving: Obsidian appends to one file once per item, the Archive gets a tagged note, no vault says so", async () => {
	const vault = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-save-"));
	const forest = await startMockForest();
	const { host, settled } = await collecting(() => ({ items: [KEY, DIP] }));
	const { items } = await settled(1);
	const save = (i: number, to: "obsidian" | "archive") => host.call("byproduct.save", { chatId: "chat_1", itemId: items[i]!.id, to });
	await assert.rejects(save(0, "obsidian"), (e) => isProblem(e, "no-vault"));
	await assert.rejects(save(0, "archive"), (e) => isProblem(e, "no-key"));
	await host.call("settings.save", { patch: { obsidian: { vault, folder: "Lekcje" }, language: "pl" } });
	await save(0, "obsidian"); await save(0, "obsidian"); const saved = await save(1, "obsidian");
	assert.equal(saved.saved![0]!.where, "Lekcje/Z moich lekcji.md");
	const text = fs.readFileSync(path.join(vault, "Lekcje", "Z moich lekcji.md"), "utf8");
	assert.equal(text.match(/^## /gm)!.length, 2); assert.match(text, /\*Metafora · Insulin · \d{4}-/);
	// What we saved there does not come back as something the learner knows.
	fs.writeFileSync(path.join(vault, "Mine.md"), "I bake bread and know how dough rises.");
	const { id } = await host.call("context.save", { pack: { name: "x", goal: "g", becoming: "", knows: "", sources: [{ id: "v", kind: "obsidian", folder: vault }] } });
	await host.call("context.toggle", { id, on: true });
	const found = await host.tools("teacher").find((t) => t.name === "context_lookup")!.execute("1", { query: "bread key insulin" });
	assert.deepEqual((found.details as any).hits.map((h: any) => h.title), ["Mine"]);
	await host.call("forest.saveKey", { key: forest.key, endpoint: forest.url });
	await save(1, "archive");
	assert.deepEqual(forest.notes[0]!.tags, ["learnharness", "metaphor", "agent-result"]);
	await host.close(); await forest.close(); fs.rmSync(vault, { recursive: true });
});
