import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { amounts, pieces } from "../src/backend/byproduct/amounts.ts";
import { checkItems, sameSpot } from "../src/backend/byproduct/check.ts";
import { PACE } from "../src/backend/byproduct/index.ts";
import { byproductSystem, KINDS, pickKnown } from "../src/backend/byproduct/prompt.ts";
import { pruneTasks } from "../src/backend/byproduct/tasks.ts";
import { aliases } from "../src/backend/context/briefing.ts";
import { locate, occurs } from "../src/backend/context/quote.ts";
import { isProblem } from "../src/shared/problem.ts";
import { createHost, type HostOptions } from "./fake-host.ts";
import { INSULIN, lesson, tutor, until } from "./lesson.ts";
import { startMockForest } from "./mock-forest.ts";

const item = (title: string, body: string, quote: string, more: Record<string, unknown> = {}) => ({ kind: "metaphor", title, body, quote, known: "", ...more });
const KEY = item("The key that vanishes", "Insulin is a key cut for one night: it opens the cell door, then melts in the lock, so the door shuts by itself. A real key would stay in your pocket.", "it opens channels in muscle and fat cells");
const DIP = item("The swing that goes past", "The level is a swing pushed a moment too long: the push has stopped, yet it still travels past the middle before it returns. A swing stores the push; blood only stores the insulin.", "the level dips slightly below its resting value");
// Most tests are about what is collected; when, has its own tests below.
const REAL = { ...PACE }, AT_ONCE = { enough: 900, gap: 0, pause: 60_000, least: 900 };
Object.assign(PACE, AT_ONCE);
/** The answers to the byproduct's requests; `requests` are only those. */
type Answer = (prompt: string, system: string) => unknown;
const promptOf = (r: { context: { messages: { content: unknown }[] } } | undefined) => String(r!.context.messages[0]!.content);
async function collecting(answer: Answer, options: HostOptions = {}) {
	const sessions = { chat_1: lesson() };
	const host = await createHost({ sessions, ...options, async ask(r) {
		if (!r.context.systemPrompt!.startsWith("[byproduct collector]")) throw new Error("no");
		return JSON.stringify(await answer(promptOf(r), r.context.systemPrompt!) ?? {});
	} });
	const passes = () => host.requests.filter((r) => r.context.systemPrompt!.startsWith("[byproduct collector]"));
	await host.activate();
	await host.call("byproduct.wishes", { wishes: { on: true, kinds: ["metaphor", "video-idea"], text: "for people who hate biology" } });
	const get = () => host.call("byproduct.get", { chatId: "chat_1" });
	return { host, sessions, get, passes, async settled(n: number) { host.turnSettled("chat_1"); await until(() => passes().length === n); return until(async () => { const v = await get(); return !v.working && v; }); } };
}

test("off until wishes are set, and only on new material (O5)", async () => {
	const host = await createHost({ sessions: { chat_1: lesson() }, ask: () => '{"items":[]}' });
	await host.activate();
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30));
	assert.equal((await host.call("byproduct.wishes")).on, false);
	await host.call("byproduct.wishes", { wishes: { on: true } }); // on, but nothing wished for
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30));
	assert.equal(host.requests.length, 0);
	await assert.rejects(host.call("byproduct.run", { chatId: "chat_1" }), (e) => isProblem(e, "bad-input"));
	await host.call("byproduct.wishes", { wishes: { text: "ideas for shorts" } }); // free words alone are a wish
	host.turnSettled("chat_1"); host.turnSettled("chat_1");
	await until(() => host.requests.length === 1);
	assert.match(promptOf(host.requests[0]), /Kinds: custom/);
	assert.equal(host.requests[0]!.purpose, "background");
	await until(async () => !(await host.call("byproduct.get", { chatId: "chat_1" })).working);
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30));
	assert.equal(host.requests.length, 1, "nothing new was taught, and an empty answer was fine");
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
	const { host, sessions, get, passes, settled } = await collecting(() => answers.shift());
	const first = await settled(1);
	assert.deepEqual(first.items.map((i) => i.title), [KEY.title, DIP.title]);
	assert.equal(first.fresh, 2);
	const prompt = promptOf(passes()[0]);
	assert.match(prompt, /for people who hate biology/); assert.ok(!prompt.includes("SECRET THOUGHT") && !prompt.includes("one question about thermostats"));
	sessions.chat_1.messages!.push(tutor(`${INSULIN[2]} ${INSULIN[0]} ${INSULIN[1]}`) as never);
	const second = await settled(2);
	assert.match(promptOf(passes()[1]), /<collected>\n- metaphor: The key that vanishes/);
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
	const { host, sessions, get, passes, settled } = await collecting(() => answers.shift());
	const { items } = await settled(1);
	assert.equal((await host.call("byproduct.seen", { chatId: "chat_1" })).fresh, 0);
	await host.call("byproduct.mark", { chatId: "chat_1", itemId: items[0]!.id, as: "dismissed" });
	await host.call("byproduct.mark", { chatId: "chat_1", itemId: items[1]!.id, as: "pinned" });
	assert.deepEqual((await get()).items.map((i) => i.title), [DIP.title]);
	assert.deepEqual((await host.call("byproduct.pinned")).items.map((i) => i.title), [DIP.title]);
	sessions.chat_1.messages!.push(tutor(INSULIN.join("\n\n")) as never);
	await settled(2);
	assert.match(promptOf(passes()[1]), /Pinned:\n- metaphor: The swing[\s\S]*Dismissed:\n- metaphor: The key that vanishes/);
	assert.deepEqual((await get()).items.map((i) => i.title), [DIP.title], "a dismissed item is not offered again");
	await host.close();
});

test("anchors come from the active context; nobody reading means no more passes", async () => {
	let n = 0;
	const word = () => [...(1000 + 37 * n++).toString(26)].map((c) => "bcdfghjklmnpqrstvwxzaeiouy"[parseInt(c, 26)]).join("").repeat(2);
	const { host, sessions, passes, settled } = await collecting(() => ({ items: Array.from({ length: 3 }, (_, i) => item(`${word()} ${word()}`, `thermostat insulin sugar ${Array.from({ length: 26 }, word).join(" ")}`, ["the pancreas releases less insulin", "The result of the action weakens the action", "The loop has a delay."][i]!, { known: "K1" })) }));
	const { id } = await host.call("context.save", { pack: { name: "x", goal: "Explain the body", becoming: "", knows: "Thermostat", sources: [] } });
	await host.call("context.toggle", { id, on: true });
	const { items } = await settled(1);
	assert.equal(items[0]!.anchorName, "Thermostat"); assert.equal(items[0]!.anchorId, `${id}.a1`);
	assert.match(promptOf(passes()[0]), /Goal: Explain the body[\s\S]*K1 Thermostat/);
	for (let i = 2; i <= 4; i++) { sessions.chat_1.messages!.push(tutor(INSULIN.join("\n\n")) as never); await settled(i); }
	assert.equal((await host.call("byproduct.get", { chatId: "chat_1" })).fresh, 12);
	sessions.chat_1.messages!.push(tutor(INSULIN.join("\n\n")) as never);
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 40));
	assert.equal(passes().length, 4);
	await host.close();
});

test("failures stay in the panel, stop after three, and lose no material", async () => {
	let fail = true;
	const { host, get, passes } = await collecting(() => { if (fail) throw new Error("teapot 418"); return { items: [KEY] }; });
	for (let i = 1; i <= 5; i++) { host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30)); }
	assert.equal(passes().length, 3);
	assert.equal((await get()).problem!.code, "model-failed");
	fail = false;
	await host.call("byproduct.run", { chatId: "chat_1" });
	const state = await until(async () => { const v = await get(); return v.items.length > 0 && v; });
	assert.equal(passes().at(-1)!.purpose, "user"); assert.equal(state.problem, undefined);
	assert.ok(promptOf(passes().at(-1)).includes("pancreas"));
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

// ---------------------------------------------------------------- cost and timing (backend8, backend9)
const paragraph = (n: number) => `Paragraph ${n}. ${INSULIN[n % 3]} ${INSULIN[(n + 1) % 3]}`.slice(0, 1000).padEnd(1000, ".");
test("one pass reads several messages; a third of what is sent is the lesson, and an hour stays cheap", async (t) => {
	Object.assign(PACE, REAL); t.after(() => Object.assign(PACE, AT_ONCE));
	const { host, sessions, get, passes } = await collecting(() => ({ items: [] }));
	const { id } = await host.call("context.save", { pack: { name: "x", goal: "g".repeat(200), becoming: "", knows: Array.from({ length: 16 }, (_, i) => `Craft ${"abcdefghijklmnop"[i]!.repeat(4)}: ${"it pushes against the difference and answers late. ".repeat(3).slice(0, 140)}`).join("\n"), sources: [] } });
	await host.call("context.toggle", { id, on: true });
	await host.call("byproduct.wishes", { wishes: { on: true, kinds: ["metaphor", "video-idea", "memory-palace"], text: "short films" } });
	// An hour of the real clock, 24 messages, one every 2.5 minutes. Only the clock is made up.
	const start = Date.now(); let now = start;
	t.mock.method(Date, "now", () => now);
	sessions.chat_1.messages = sessions.chat_1.messages!.slice(0, 4);
	const file = path.join(host.dataDirectory, "byproduct/sessions/chat_1.json");
	for (let i = 0; i < 24; i++) {
		now = start + i * 150_000;
		sessions.chat_1.messages!.push(tutor(paragraph(i)) as never);
		const before = passes().length;
		host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 25));
		await until(async () => !(await get()).working);
		// `lastPassAt` is written with the real clock (new Date()); put the made-up one there.
		if (passes().length > before) { const saved = JSON.parse(fs.readFileSync(file, "utf8")); saved.data.lastPassAt = new Date(now).toISOString(); fs.writeFileSync(file, JSON.stringify(saved)); }
	}
	const sent = passes().reduce((n, r) => n + r.context.systemPrompt!.length + promptOf(r).length, 0);
	t.diagnostic(`${passes().length} passes, ${sent} characters for 24000 of lesson`);
	assert.equal(passes().length, 8);
	assert.ok(sent < 85_000, `${sent}`); // was 274,365 with a call per message
	assert.ok(24_000 / sent > 0.3, `lesson share ${24_000 / sent}`);
	const { hourly } = await get();
	assert.equal(hourly!.passes, 8); assert.ok(hourly!.tokens >= 15_000 && hourly!.tokens <= 40_000, `${hourly!.tokens}`);
	await host.close();
});
test("less than a pass is worth waits for a rest in the lesson; switching off forgets it", async (t) => {
	Object.assign(PACE, { enough: 3000, gap: 60_000, pause: 120, least: 900 }); t.after(() => Object.assign(PACE, AT_ONCE));
	const { host, sessions, passes } = await collecting(() => ({ items: [] }));
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 60));
	assert.equal(passes().length, 0);
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 80));
	assert.equal(passes().length, 0, "the lesson goes on, so the rest begins anew");
	await until(() => passes().length === 1);
	// Right after a pass the gap counts, also for a lot of text.
	sessions.chat_1.messages!.push(tutor(INSULIN.join("\n\n").repeat(3)) as never);
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 200));
	assert.equal(passes().length, 1);
	await host.call("byproduct.wishes", { wishes: { on: false } });
	await host.close();
});
test("a message that comes while a pass runs is read afterwards, also when it is the last one", async () => {
	let go = () => {};
	const { host, sessions, passes } = await collecting(async () => { await new Promise<void>((r) => { go = r; }); return { items: [] }; });
	host.turnSettled("chat_1"); await until(() => passes().length === 1);
	sessions.chat_1.messages!.push(tutor(`THE LAST WORDS. ${INSULIN.join("\n\n")}`) as never);
	host.turnSettled("chat_1"); await new Promise((r) => setTimeout(r, 30));
	assert.equal(passes().length, 1);
	go(); await until(() => passes().length === 2);
	assert.match(promptOf(passes()[1]), /THE LAST WORDS/); go();
	await new Promise((r) => setTimeout(r, 40));
	assert.equal(passes().length, 2);
	await host.close();
});
test("switching the wishes off stops a running pass without a complaint", async () => {
	const { host, get, passes } = await collecting(() => new Promise((r) => setTimeout(() => r({ items: [KEY] }), 80)));
	host.turnSettled("chat_1"); await until(() => passes().length === 1);
	await host.call("byproduct.wishes", { wishes: { on: false } });
	const state = await until(async () => { const v = await get(); return !v.working && v; });
	assert.equal(state.items.length, 0); assert.equal(state.problem, undefined);
	await host.close();
});
test("nothing is written by the app per pass; ended task files of ours go, others stay (backend10)", async () => {
	const { host, settled } = await collecting(() => ({ items: [KEY] }));
	await settled(1);
	assert.equal(host.tasks.length, 0, "no worker task, so no file");
	const folder = path.join(host.dataDirectory, "tasks");
	fs.mkdirSync(folder);
	const put = (name: string, value: unknown) => fs.writeFileSync(path.join(folder, name), typeof value === "string" ? value : JSON.stringify(value));
	put("a.json", { definitionId: "byproduct", status: "succeeded" }); put("b.json", { definitionId: "byproduct", status: "interrupted" });
	put("c.json", { definitionId: "byproduct", status: "running" }); put("d.json", { definitionId: "other", status: "succeeded" }); put("e.json", "{broken"); put("note.txt", "x");
	assert.equal(await pruneTasks(host.dataDirectory, "byproduct", new AbortController().signal), 2);
	assert.deepEqual(fs.readdirSync(folder).sort(), ["c.json", "d.json", "e.json", "note.txt"]);
	await host.close();
});
test("the provider that refuses plain requests goes through a worker, whose stored input holds no lesson", async () => {
	const host = await createHost({ sessions: { chat_1: lesson() }, work: () => ({ items: [KEY, item("Made up", KEY.body, "the liver sings in the evening")] }) });
	await host.activate();
	await host.call("settings.save", { patch: { models: { byproduct: { provider: "antigravity", id: "x" } } } });
	await host.call("byproduct.wishes", { wishes: { on: true, kinds: ["metaphor"] } });
	host.turnSettled("chat_1");
	const state = await until(async () => { const v = await host.call("byproduct.get", { chatId: "chat_1" }); return v.items.length > 0 && v; });
	assert.deepEqual(state.items.map((i) => i.title), [KEY.title]);
	assert.equal(host.requests.length, 0); assert.ok(!JSON.stringify(host.tasks[0]!.options.input).includes("pancreas"));
	await host.close();
});

// ---------------------------------------------------------------- what is worth keeping (mind2, 8, 9, 10)
const PASSAGE = "W całej krwi krąży wtedy około 5 gramów glukozy, czyli jedna płaska łyżeczka. Nerwy czaszkowe: I węchowy (zapachy), II wzrokowy (obraz z siatkówki), III okoruchowy, VI odwodzący oka. Numeruje się je cyframi rzymskimi od przodu do tyłu.";
const check = (raw: object, more: object = {}) => checkItems({ items: [{ known: "", ...raw }] }, { passage: PASSAGE, kinds: [...KINDS], known: new Map(), earlier: [], ...more });
test("a note about an item is not an item, and one word is not a quote", () => {
	const advice = check({ kind: "memory-palace", title: "Pomysł na film", body: "Nagraj film o tym temacie i opowiedz widzom, dlaczego to takie ważne.", quote: "czyli jedna płaska łyżeczka" });
	assert.equal(advice.items.length, 0); assert.match(advice.faults[0]!, /12 words|11 words/);
	const long = "Nagraj film o tym temacie i opowiedz widzom, dlaczego to takie ważne, a potem zachęć ich, żeby sami spróbowali, bo praktyka daje najlepsze efekty i każdy może zacząć od małych kroków już dzisiaj.";
	assert.match(check({ kind: "video-idea", title: "Pomysł na film", body: long, quote: "czyli jedna płaska łyżeczka" }).faults[0]!, /any lesson/);
	assert.match(check({ kind: "metaphor", title: "Łyżeczka", body: `Cukier we krwi. ${long}`, quote: "łyżeczka" }).faults[0]!, /a word or two/);
	// One sentence is what this learner asked for; and items in another language when they asked for that.
	assert.equal(check({ kind: "custom", title: "Zdanie", body: "W całej Twojej krwi krąży teraz jedna łyżeczka cukru.", quote: "czyli jedna płaska łyżeczka" }).items.length, 1);
	const english = { kind: "metaphor", title: "One flat spoon", body: "Picture everything sweet inside your veins right now scraped together on the kitchen table: it fills one flat spoon, and dinner brings fourteen more, so somebody has to carry them away fast.", quote: "czyli jedna płaska łyżeczka" };
	assert.equal(check(english).items.length, 0); assert.equal(check(english, { foreign: true }).items.length, 1);
});
test("a mnemonic must unpack into facts of the passage, one fact per part", () => {
	const make = (unpack: object[] | undefined, title = "Wącham, widzę: dwa pierwsze nerwy") => check({ kind: "mnemonic", title, body: "„Wącham, zanim widzę, a Oko otwieram trzecie”: nos stoi z przodu, więc zapach idzie pierwszy, obraz drugi.", quote: "Numeruje się je cyframi rzymskimi od przodu do tyłu", alone: "Najpierw jest węch, potem wzrok.", unpack });
	const SMELL = { part: "Wącham", fact: "I węchowy (zapachy)" }, SIGHT = { part: "widzę", fact: "II wzrokowy (obraz z siatkówki)" };
	const good = make([SMELL, SIGHT]).items[0]!.item;
	assert.match(good.body, /\n\nWącham → I węchowy \(zapachy\)\nwidzę → II wzrokowy \(obraz z siatkówki\)$/, "the facts stand under it in the lesson's own words");
	assert.match(make(undefined).faults[0]!, /unpack/);
	assert.match(make([{ part: "Oko", fact: "III okoruchowy" }, { part: "Oko", fact: "VI odwodzący oka" }]).faults[0]!, /two different things/);
	assert.match(make([SMELL, { part: "Język", fact: "III okoruchowy" }]).faults[0]!, /not in the title/);
	assert.match(make([SMELL, { part: "widzę", fact: "wątroba magazynuje żelazo" }]).faults[0]!, /not a sentence of the passage/);
	assert.match(make([SMELL, { ...SMELL, part: "widzę" }]).faults[0]!, /summary/);
	// Letters of an abbreviation, for entries of a list that are one word long.
	const letters = tides({ kind: "mnemonic", title: "SAME: the line that lifts", body: "SAME at the harbour wall: Sun And Moon Even, all in one line, and the water stands at its highest.", quote: "so the water rises highest", alone: "Sun and Moon in one line give high water.", unpack: [{ part: "S", fact: "Sun" }, { part: "M", fact: "Moon" }] });
	assert.match(letters.items[0]?.item.body ?? "", /S → Spring tides [^\n]+\nM → Moon$/, letters.faults.join());
	assert.match(byproductSystem(["mnemonic"]), /Read the phrase alone/);
});

// ---------------------------------------------------------------- round 3 (mind0, mind2 to mind7)
const TIDES = "The Moon pulls the sea into two bulges. **Spring tides** come when Sun and Moon stand in one line, so the water rises highest. Neap tides come when they stand at a right angle, and the difference is smallest. On the ebb the water falls only if the coast has turned away from the bulge. It takes 12 hours. Nothing is stored. The bulges stay, the Earth turns.";
const tides = (raw: object, more: object = {}) => checkItems({ items: [{ known: "", ...raw }] }, { passage: TIDES, kinds: [...KINDS], known: new Map(), earlier: [], ...more });
const SPRING = { part: "The two hands in one line", fact: "Spring tides come when Sun and Moon stand in one line" }, EBB = { part: "The tap falls", fact: "On the ebb the water falls" };
const palaceOf = (unpack: object[] | undefined, body = "The bathroom sink: a brass clock lies in it. The two hands in one line make the water rise and slap the mirror; the tap falls with a clang as the wall creaks away from the sink.") =>
	tides({ kind: "memory-palace", place: "The bathroom sink", title: "The clock in the sink", body, quote: "Spring tides come when Sun and Moon stand in one line", unpack });
test("every part of a memory palace names a fact of the lesson, printed under it with its condition (mind0)", () => {
	const { items, faults } = palaceOf([SPRING, EBB]);
	assert.deepEqual(faults, []);
	assert.match(items[0]!.item.body, /The tap falls → On the ebb the water falls only if the coast has turned away from the bulge\.$/, "the quote had cut the condition off");
	assert.match(palaceOf(undefined).faults[0]!, /unpack/);
	assert.match(palaceOf([SPRING, { part: "The tap falls", fact: "the wind makes the water fall" }]).faults[0]!, /not a sentence of the passage/);
	assert.match(palaceOf([SPRING, EBB], "The bathroom sink: a brass clock lies in it. The two hands in one line make the water slap the mirror; then the tap goes up with a clang as the wall creaks away from it.").faults[0]!, /not in the title or the body|goes against/);
	const up = { ...EBB, part: "tap" };
	assert.match(palaceOf([SPRING, up], "The bathroom sink: a brass clock lies in it. The two hands in one line make the water slap the mirror; then the tap goes up with a clang as the wall creaks away from it.").faults[0]!, /goes against its fact: "up" in the picture, "falls" in the fact/);
	assert.match(palaceOf([SPRING, EBB], "The bathroom sink: a brass clock lies in it and strikes 12. The two hands in one line make the water rise and slap the mirror; the tap falls with a clang as the wall creaks.").faults[0]!, /12 is in the item/);
	// Names by number: the part and its fact must speak of the same one.
	const nerves = (part: string) => check({ kind: "memory-palace", place: "Biurko", title: "Oko na biurku", body: `Biurko, a na nim oko z drutu. Strażnik ${part} ciągnie je ze zgrzytem, a wielki nos obok kicha na wszystkie papiery i zdmuchuje lampę na podłogę, aż leci szkło po całym pokoju.`, quote: "Numeruje się je cyframi rzymskimi od przodu do tyłu", unpack: [{ part: `Strażnik ${part}`, fact: "VI odwodzący oka" }, { part: "nos", fact: "I węchowy (zapachy)" }] });
	assert.deepEqual(nerves("VI").faults, []);
	assert.match(byproductSystem(["memory-palace"]), /with its condition/); assert.ok(!byproductSystem(["story"]).includes("unpack"));
});
test("a palace that fails is asked for once more, with the reason, and never twice (mind0)", async () => {
	const palace = (unpack: object[]) => item("The melting key", "Front door. A key of ice sings in the lock; the cell gate opens and sugar runs inside past your legs, until the door slams with a bang and the tap drips slower.", "it opens channels in muscle and fat cells", { kind: "memory-palace", place: "Front door", unpack });
	const wrong = palace([{ part: "key", fact: "insulin destroys the sugar" }, { part: "door", fact: "the door of the cell" }]);
	const right = palace([{ part: "key of ice", fact: "It works like a key" }, { part: "tap drips slower", fact: "so fewer channels stay open and the fall slows" }]);
	const answers = [{ items: [wrong] }, { items: [right] }];
	const { host, passes, settled } = await collecting(() => answers.shift());
	await host.call("byproduct.wishes", { wishes: { kinds: ["memory-palace"] } });
	const { items } = await settled(2);
	assert.equal(items.length, 1); assert.equal(passes().length, 2);
	assert.match(promptOf(passes()[1]), /"insulin destroys the sugar" is not a sentence of the passage/);
	assert.match(items[0]!.body, /key of ice → Insulin does not destroy sugar|key of ice → It works like a key/);
	await host.close();
});
test("a short or slightly wrong quote is mended from the lesson, an invented one is not (mind2)", () => {
	const story = { kind: "story", title: "The jar", body: "Old Mira wants to keep the high water for the summer, so she fills jar after jar at the harbour. By morning every one is level with the sea again: the bulge had only passed by.", quote: "Nothing is stored." };
	assert.equal(tides(story).items[0]!.item.quote, "It takes 12 hours. Nothing is stored.");
	assert.equal(tides({ ...story, quote: "the bulges" }).items[0]?.item.quote, "The bulges stay, the Earth turns.");
	assert.equal(tides({ ...story, quote: "the Moon" }).items.length + tides({ ...story, quote: "Nothing is lost" }).items.length, 1, "one place, or none");
	assert.equal(locate("Neap tides come when they are at a right angle and the difference is the smallest", TIDES)!.quote, "Neap tides come when they stand at a right angle, and the difference is smallest.");
	assert.equal(locate("Neap tides come when ships leave the harbour", TIDES), undefined);
	assert.equal(locate("tides", TIDES), undefined);
	// A tutor who says a sentence again does not make its condition disappear.
	assert.equal(locate("On the ebb the water falls", `${TIDES}\n\n${TIDES}`)!.many, undefined);
});
test("items of one pass carry different points; more than one from the same sentence is one point (mind3)", () => {
	const one = (title: string, point: string, quote: string, body: string) => ({ kind: "question", known: "", title, point, quote, body });
	const items = [
		one("What passes and leaves nothing?", "the bulge passes, nothing is kept", "The bulges stay, the Earth turns", "Which of the waves in your day only pass by under you, while you think the water itself has travelled somewhere?"),
		one("Who is moving here?", "nothing is kept of the bulge", "It takes 12 hours", "When the harbour fills up, is it the sea that comes to you, or do you ride into the place where it already stands high?"),
		one("When do two pulls add up?", "two pulls in a line", "The bulges stay, the Earth turns", "Think of two people who ask the same of you on the same day: when does it lift you, and when does it tear?"),
		one("Where is your right angle?", "crossed pulls cancel", "Neap tides come when they stand at a right angle", "Which two demands on you pull crosswise, so that the day stays flat although both of them are strong?"),
	];
	const kept = checkItems({ items }, { passage: TIDES, kinds: ["question"], known: new Map(), earlier: [] });
	assert.deepEqual(kept.items.map((i) => i.item.title), [items[0]!.title, items[3]!.title]); assert.deepEqual(kept.faults, []);
});
test("what the briefing already shows beside the lesson is told to the collector and not repeated (mind4)", async () => {
	const thermostat = item("The cooling side of a thermostat", "The pancreas is a thermostat for sugar: the level itself switches it off. Heat from a stove stays after the switch clicks, insulin stays in the blood, so both go a little too far. A stove has no second hormone.", "The falling level is itself the signal to stop", { known: "K1" });
	const host = await createHost({ sessions: { chat_1: lesson() }, ask: (r) => {
		if (r.context.systemPrompt!.startsWith("[byproduct collector]")) return JSON.stringify({ items: [thermostat, DIP] });
		if (r.context.systemPrompt!.startsWith("[context briefing]")) return JSON.stringify({ why: "", tips: [], analogies: [{ known: "K1", point: "the level stops it", maps: [{ known: "heat", fresh: "sugar" }, { known: "stove", fresh: "insulin" }], text: "Warmth itself switches the stove off, and falling sugar quiets the pancreas.", breaks: "A thermostat only heats; the body has a second hormone that gives sugar back." }] });
		throw new Error("no");
	} });
	await host.activate();
	const { id } = await host.call("context.save", { pack: { name: "x", goal: "Explain the body", becoming: "", knows: "Thermostat", sources: [] } });
	await host.call("context.toggle", { id, on: true, chatId: "chat_1" });
	await until(async () => (await host.call("context.briefing", { chatId: "chat_1" })).analogies.length === 1);
	await host.call("byproduct.wishes", { wishes: { kinds: ["metaphor"] } });
	await host.call("byproduct.run", { chatId: "chat_1" });
	const state = await until(async () => { const v = await host.call("byproduct.get", { chatId: "chat_1" }); return !v.working && v.items.length > 0 && v; });
	assert.deepEqual(state.items.map((i) => i.title), [DIP.title]);
	const asked = host.requests.find((r) => r.context.systemPrompt!.startsWith("[byproduct collector]"));
	assert.match(promptOf(asked), /<collected>\n- shown beside the lesson: Thermostat\. Warmth itself switches/);
	await host.close();
});
test("an item built on what the learner holds carries its name, marked by the model or not (mind5)", () => {
	const known = aliases([{ id: "a1", name: "Beekeeping", what: "", from: "t" }, { id: "a2", name: "The Moon", what: "", from: "t" }]);
	const bees = { kind: "story", title: "The hive by the harbour", body: "Ola does her beekeeping on a pontoon. Twice a day the whole hive rises under her hands, and nobody pushed it: the Earth carried her into the place where the Moon holds the water high.", quote: "The Moon pulls the sea into two bulges." };
	assert.equal(tides(bees, { known }).items[0]!.item.anchorId, "a1", "the Moon is the lesson's own word");
	assert.equal(tides({ ...bees, body: bees.body.replace("beekeeping", "fishing") }, { known }).items[0]!.item.anchorId, undefined);
	assert.match(byproductSystem(["story"]), /begin there\. For each K/);
});
test("a conclusion with its denial is a summary, not a mnemonic (mind6)", () => {
	const slogan = { kind: "mnemonic", title: "The Earth turns, not stores", body: "“The bulge stays, not stored”. Say it at the harbour whenever somebody asks where the water has gone.", quote: "The bulges stay, the Earth turns", alone: "The bulge of water stays where it is and nothing is stored in it.", unpack: [{ part: "The bulge stays", fact: "The bulges stay" }, { part: "not stored", fact: "Nothing is stored" }] };
	assert.match(tides(slogan).faults[0]!, /denies its opposite/);
});
test("what the passage does not say is told with a line on what to check, in every kind but a story (mind7)", () => {
	const told = { kind: "question", title: "Who saw it first?", body: "In 1687 a book in London explained both bulges with one pull. What do you see twice a day that still waits for one simple reason to explain it?", quote: "The Moon pulls the sea into two bulges." };
	assert.match(tides(told).faults[0]!, /say under "check"/);
	assert.match(tides({ ...told, check: "Check the year and the place of the book first." }).items[0]!.item.body, /\n\nCheck the year and the place of the book first\.$/);
	const anecdote = { ...told, kind: "anecdote", body: "One evening Pytheas of Massalia stood on a foreign shore and saw the sea walk away from under the boats; he asked the fishermen, and they pointed at the Moon and laughed at him." };
	assert.match(tides(anecdote).faults[0]!, /names or dates/);
	assert.equal(tides({ ...told, kind: "story" }).items.length, 1, "a story is invented and says so by itself");
});
test("a memory palace goes on where the last lesson stopped; a dismissed picture frees its spot (mind10)", async () => {
	const palace = (place: string, title: string, body: string, unpack: object[]) => item(title, `${place}. ${body}`, "it opens channels in muscle and fat cells", { kind: "memory-palace", place, unpack });
	const NOSE = palace("front door", "The key that melts at home", "A key of ice sings in the lock and melts on your fingers: insulin opens the cells for one night, sugar runs inside past your legs, and the door slams shut by itself.", [{ part: "key of ice", fact: "It works like a key" }, { part: "sugar runs inside", fact: "sugar moves inside, where it is burned or stored" }]);
	const DOG = palace("the front door", "A dog that eats sugar", "A wet dog swallows cubes of sugar from a howling pipe: the muscle cells take the sugar in, the pancreas pours insulin on its fur, and the level in the bowl falls.", [{ part: "level in the bowl falls", fact: "its level falls again" }, { part: "pancreas pours insulin", fact: "release insulin into the blood" }]);
	const SWING = palace("hall mirror", "A swing past the middle", "In the glass a swing creaks past the lowest point although nobody pushes: insulin already in the blood goes on working, so the level dips under its resting value and returns.", [{ part: "nobody pushes", fact: "after the pancreas has gone quiet" }, { part: "level dips", fact: "the level dips slightly below its resting value" }]);
	const answers = [{ items: [NOSE] }, { items: [DOG] }, { items: [SWING] }, { items: [DOG] }], sessions: any = { chat_1: lesson(), chat_2: lesson(), chat_3: lesson() };
	const { host, passes } = await collecting(() => answers.shift(), { sessions });
	await host.call("byproduct.wishes", { wishes: { kinds: ["memory-palace"] } });
	const items = async (chatId: string, n: number) => { host.turnSettled(chatId); await until(() => passes().length === n); return (await until(async () => { const v = await host.call("byproduct.get", { chatId }); return !v.working && v; })).items; };
	const [first] = await items("chat_1", 1);
	assert.ok(!promptOf(passes()[0]).includes("<walk>"));
	assert.deepEqual((await items("chat_2", 3)).map((i) => i.title), [SWING.title], "the taken spot is refused and asked for again");
	assert.match(promptOf(passes()[1]), /<walk>\n- front door: The key that melts at home \(lesson: Insulin\)\n<\/walk>/); assert.match(promptOf(passes()[2]), /spot "the front door" is taken/);
	await host.call("byproduct.mark", { chatId: "chat_1", itemId: first!.id, as: "dismissed" });
	assert.deepEqual((await items("chat_3", 4)).map((i) => i.title), [DOG.title]);
	assert.ok(sameSpot("Lustro w przedpokoju", "przedpokój, lustro")); assert.ok(!sameSpot("kitchen table", "kitchen window"));
	await host.close();
});

// ---------------------------------------------------------------- round 4: labels, order, amounts, warnings
const SAILS = [{ id: "a1", name: "Dziki kot", what: "Kot siada tam, gdzie ma wyjście za plecami; głodny waży obciążenie inaczej niż najedzony", from: "t" }];
const TIDE_PL = "Księżyc ściąga morze w dwa wybrzuszenia. Gdy Słońce i Księżyc stoją w jednej linii, woda sięga najwyżej. Port napełnia się dwa razy na dobę, bo Ziemia obraca się pod wybrzuszeniem. Woda nigdzie nie wędruje dookoła świata.";
const pl = (raw: object, more: object = {}) => checkItems({ items: [raw] }, { passage: TIDE_PL, kinds: [...KINDS], known: aliases(SAILS), earlier: [], ...more });
const BATH = { kind: "metaphor", point: "port podjeżdża pod wodę", known: "K1", title: "Port podjeżdża pod wysoką wodę", body: "Wyobraź sobie prysznic, który leje w jednym miejscu, a ty stoisz na karuzeli. Co obrót wjeżdżasz pod strumień, choć on stoi. Obciążenie głowy rośnie i maleje, a woda nie wędruje: to port na Ziemi, pod wybrzuszeniem.", quote: "Port napełnia się dwa razy na dobę" };
const CAT = { ...BATH, title: "Kot wie, gdzie stanie woda", body: "Kot w porcie kładzie się zawsze na tej samej belce. Nie goni wody: czeka, aż Ziemia podwiezie go pod wybrzuszenie, dwa razy na dobę. Człowiek mówi „przypływ przyszedł”, kot wie, że to on przyjechał. Woda nie ma pleców ani wyjścia." };
test("a K the text never speaks of is taken off, the item stays; the same K beside the lesson is no reason to drop another thought (mind2)", () => {
	const bath = pl(BATH);
	assert.deepEqual(bath.faults, []); assert.equal(bath.items[0]!.item.anchorId, undefined, "one abstract word in common, no cat");
	assert.equal(pl(CAT).items[0]!.item.anchorId, "a1"); assert.equal(pl(BATH, { foreign: true }).items[0]!.item.anchorId, "a1", "in another language nothing can be compared");
	const beside = (point: string) => [{ anchorId: "a1", anchorName: "Dziki kot", text: "Kot szuka wyjścia, zanim usiądzie.", point }];
	assert.equal(pl(BATH, { shown: beside("port podjeżdża pod wodę") }).items.length, 1, "a wrong label hides nothing");
	assert.equal(pl(CAT, { shown: beside("dwa ciała w jednej linii") }).items.length, 1);
	const told = pl(CAT, { shown: beside("port sam podjeżdża pod wodę") });
	assert.deepEqual([told.items.length, told.faults.length, told.repeats], [0, 0, 1]);
	assert.match(pl({ ...BATH, known: "K9" }).faults[0]!, /not on the list/);
});
test("an item that only says the learner's own note again is refused (mind5)", () => {
	const note = { ...CAT, title: "Kot siada przy wyjściu", body: "Kot nigdy nie siada na środku pokoju. Siada tam, gdzie ma wyjście za plecami, a najedzony i głodny wybierają co innego. Tak robi od pierwszego dnia i nikt go tego nie uczył, a woda i port to dla niego jedno." };
	assert.deepEqual(pl(note, { known: aliases([{ ...SAILS[0]!, what: `${SAILS[0]!.what}, z dala od wody w porcie` }]) }).faults.map((f) => /only says again/.test(f)), [true]);
	assert.match(byproductSystem(["story"]), /the item must bring what the passage adds/);
});
const ROW = "Barwy w tęczy stoją zawsze tak samo, od czerwonej do fioletowej. **Czerwona** jest na zewnątrz łuku. **Pomarańczowa** leży zaraz za nią. **Żółta** jest najjaśniejsza. **Zielona** stoi pośrodku. **Niebieska** ugina się mocniej. **Fioletowa** leży na szkle od środka. Drugi łuk ma dziewięć razy mniej światła, a widać z niego czerwień, żółć i pół zieleni.";
const FACT: Record<string, string> = { Czapla: "**Czerwona** jest na zewnątrz łuku.", Połyka: "**Pomarańczowa** leży zaraz za nią.", Żaby: "**Żółta** jest najjaśniejsza.", Zanim: "**Zielona** stoi pośrodku.", Noc: "**Niebieska** ugina się mocniej.", Finiszuje: "**Fioletowa** leży na szkle od środka." };
const phrase = (words: string, more: object = {}, facts = FACT) => checkItems({ items: [{ kind: "mnemonic", known: "", point: "kolejność barw w tęczy", title: "Czapla i sześć barw", body: `${words}. Powiedz to, kiedy patrzysz na łuk od zewnątrz do środka.`, quote: "Barwy w tęczy stoją zawsze tak samo", alone: "Sześć słów to sześć barw po kolei.", unpack: Object.entries(facts).map(([part, fact]) => ({ part, fact })), ...more }] }, { passage: ROW, kinds: ["mnemonic"], known: new Map(), earlier: [] });
test("the words of a phrase stand in the order of the passage when the phrase gives an order (mind3)", () => {
	assert.deepEqual(phrase("Czapla Połyka Żaby, Zanim Noc Finiszuje").faults, []);
	assert.match(phrase("Czapla Żaby Połyka, Zanim Noc Finiszuje").faults[0]!, /"Żaby" comes before "Połyka", but the passage has .*Pomarańczowa.* before .*Żółta/);
	assert.match(phrase("Finiszuje Czapla, Połyka Żaby Zanim Noc").faults[0]!, /Put the parts in the order of the passage/);
	assert.equal(phrase("Czapla Żaby Połyka, Zanim Noc Finiszuje", { order: false }).items.length, 1, "it only tells which is which");
	assert.equal(phrase("Finiszuje Noc, Zanim Żaby Połyka Czapla").items.length, 1, "backwards as a whole is another order, not a slip");
	assert.match(byproductSystem(["mnemonic"]), /"order": true if/);
});
const scene = (part: string, fact: string, body = `Parapet: ${part} skrzypi na mokrej szybie.`) => checkItems({ items: [{ kind: "memory-palace", known: "", place: "Parapet", title: "Łuk na parapecie", body: `${body} Obok żółta lampa huczy tak, że drży całe okno, a czerwony wąż syczy na zewnątrz i kapie na podłogę, aż robi się kałuża.`, quote: "Barwy w tęczy stoją zawsze tak samo", unpack: [{ part, fact }, { part: "żółta lampa", fact: "**Żółta** jest najjaśniejsza." }] }] }, { passage: ROW, kinds: ["memory-palace"], known: new Map(), earlier: [] }).faults;
test("amounts in words, a direction from one end to the other, on and under are compared with the fact (mind3)", () => {
	const NINE = "Drugi łuk ma dziewięć razy mniej światła", HALF = "widać z niego czerwień, żółć i pół zieleni";
	for (const good of ["dziewięć świerszczy", "dziewięcioma świerszczami", "9 świerszczy", "świerszcze"]) assert.deepEqual(scene(good, NINE), [], good);
	for (const wrong of ["siedem świerszczy", "7 świerszczy", "dziewięćdziesiąt świerszczy"]) assert.match(scene(wrong, NINE)[0] ?? "", /its fact says 9/, wrong);
	assert.match(scene("świerszcze", NINE, "Parapet: siedem świerszczy skrzypi na mokrej szybie, bo świerszcze marzną.")[0] ?? "", /says 7/, "the number stands before the part");
	assert.deepEqual(scene("dwa i pół słoika", HALF), []); assert.match(scene("trzy i pół słoika", HALF)[0] ?? "", /says 3\.5, its fact says 9, 2\.5/);
	const WAY = "od czerwonej do fioletowej";
	assert.deepEqual(scene("schody od czerwonego dywanu", WAY), []); assert.match(scene("schody od fioletowego dywanu", WAY)[0] ?? "", /goes against its fact: "od fioletowego/);
	assert.deepEqual(scene("fiołek leży na słoiku", "**Fioletowa** leży na szkle od środka."), []); assert.match(scene("fiołek wisi pod słoikiem", "**Fioletowa** leży na szkle od środka.")[0] ?? "", /goes against its fact/);
	const values = (t: string, polish: boolean) => amounts(pieces(t), polish).map((n) => n.value);
	assert.deepEqual(values("Ten dom ma dwadzieścia jeden okien, sto dwadzieścia pięć schodów, 3,5 metra i półtorej tony; dwa tysiące lat i jeden kot", true), [21, 125, 3.5, 1.5, 2000]);
	assert.deepEqual(values("ten cats, twenty-one dogs, one and a half fish, 12 000 birds, one cow", false), [10, 21, 1.5, 12000]);
});
test("a part may be named in its basic form; the text bends it (mind7)", () => {
	assert.deepEqual(scene("mokra guma", "**Zielona** stoi pośrodku.", "Parapet: na mokrej gumie kołysze się zielona butelka."), []);
	assert.deepEqual(scene("gruba noga", "**Zielona** stoi pośrodku.", "Parapet: na grubej nodze kołysze się zielona butelka."), []);
	assert.match(scene("mokra ryba", "**Zielona** stoi pośrodku.", "Parapet: na mokrej gumie kołysze się zielona butelka.")[0]!, /not in the title or the body/);
	assert.match(byproductSystem(["memory-palace"]), /in their basic form/); assert.match(byproductSystem(["memory-palace"]), /aloud as one text/);
});
test("a warning the model wrote stands under a story too (mind4)", () => {
	const story = { ...CAT, kind: "story", known: "", check: "Fragment mówi o porcie, nie o rzece: przed opowiedzeniem sprawdź, czy tam też są pływy." };
	assert.ok(pl(story).items[0]!.item.body.endsWith(`\n\n${story.check}`)); assert.equal(pl({ ...story, check: "" }).items[0]!.item.body, CAT.body);
});
test("the walk says what stands on each spot and from which lesson, so a series goes on with its next member (mind6)", async () => {
	const palace = item("The key that melts at home", "Front door. A key of ice sings in the lock and melts on your fingers: insulin opens the cells for one night, sugar runs inside past your legs, and the door slams shut by itself.", "it opens channels in muscle and fat cells", { kind: "memory-palace", place: "Front door", point: "insulin is the first of two", unpack: [{ part: "key of ice", fact: "It works like a key" }, { part: "sugar runs inside", fact: "sugar moves inside, where it is burned or stored" }] });
	const answers = [{ items: [palace] }, { items: [] }], { host, passes } = await collecting(() => answers.shift(), { sessions: { chat_1: lesson(), chat_2: lesson() } as never });
	await host.call("byproduct.wishes", { wishes: { kinds: ["memory-palace"] } });
	host.turnSettled("chat_1"); await until(async () => (await host.call("byproduct.get", { chatId: "chat_1" })).items.length === 1);
	host.turnSettled("chat_2"); await until(() => passes().length === 2);
	assert.match(promptOf(passes()[1]), /<walk>\n- Front door: The key that melts at home = insulin is the first of two \(lesson: Insulin\)\n<\/walk>/);
	assert.match(passes()[1]!.context.systemPrompt!, /one member on one spot, in that order[\s\S]*no member of it goes into another room/);
	await host.close();
});
test("every thing the learner holds gets its turn, those the passage touches come first (mind9)", () => {
	const known = aliases(Array.from({ length: 20 }, (_, i) => ({ id: `a${i}`, name: i === 17 ? "Badanie krwi" : `Rzemiosło ${String.fromCharCode(97 + i).repeat(5)}`, what: "", from: "t" })));
	const seen = new Set<string>();
	for (let turn = 0; turn < 3; turn++) { const now = pickKnown(known, PASSAGE, turn); assert.equal(now.size, 8); assert.ok(now.has("K18")); for (const k of now.keys()) seen.add(k); }
	assert.equal(seen.size, 20);
	assert.match(byproductSystem(["metaphor"]), /begin there\. For each K/);
});
test("only the kinds asked for are explained, so nothing else is paid for", () => {
	assert.ok(!byproductSystem(["metaphor"]).includes("mnemonic")); assert.ok(byproductSystem(["metaphor", "video-idea"]).length < 4300, `${byproductSystem(["metaphor", "video-idea"]).length}`);
});

test("no vault chosen: the vaults of the contexts are offered and one click saves (ux6)", async () => {
	const vault = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-vault-"));
	fs.mkdirSync(path.join(vault, ".obsidian")); fs.mkdirSync(path.join(vault, "Pojęcia")); fs.writeFileSync(path.join(vault, "Pojęcia", "a.md"), "Piekę chleb.");
	const { host, get, settled } = await collecting(() => ({ items: [KEY] }));
	const { items } = await settled(1);
	await assert.rejects(host.call("byproduct.save", { chatId: "chat_1", itemId: items[0]!.id, to: "obsidian" }), (e) => isProblem(e, "no-vault") && e.problem.goTo === "obsidian");
	await host.call("context.save", { pack: { name: "x", goal: "g", becoming: "", knows: "", sources: [{ id: "v", kind: "obsidian", folder: path.join(vault, "Pojęcia") }] } });
	assert.deepEqual((await get()).vaults, [{ name: path.basename(vault), folder: vault }]);
	await assert.rejects(host.call("byproduct.save", { chatId: "chat_1", itemId: items[0]!.id, to: "obsidian", vault: os.tmpdir() }), (e) => isProblem(e, "no-vault"));
	const saved = await host.call("byproduct.save", { chatId: "chat_1", itemId: items[0]!.id, to: "obsidian", vault });
	assert.ok(fs.existsSync(path.join(vault, saved.saved![0]!.where)));
	assert.equal((await host.call("settings.get")).settings.obsidian.vault, vault); assert.equal((await get()).vaults, undefined);
	await host.close(); fs.rmSync(vault, { recursive: true });
});
test("damaged entries are left out, the rest works (O14)", async () => {
	const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-bad-"));
	const put = (file: string, data: unknown) => { const f = path.join(dataDirectory, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ version: 1, data })); };
	const good = { ...KEY, id: "i1", chatId: "chat_1", state: "new", createdAt: "2026-01-01" };
	put("byproduct/sessions/chat_1.json", { items: [null, { id: "x" }, { ...good, state: "?" }, good], done: [1, "m1"] });
	put("byproduct/taste.json", { pinned: [null, 3], dismissed: "no" }); put("byproduct/walk.json", { spots: [null, { id: 1 }] });
	const { host, get, settled } = await collecting(() => ({ items: [DIP] }), { dataDirectory });
	assert.deepEqual((await get()).items.map((i) => i.id), ["i1"]);
	assert.equal((await settled(1)).items.length, 2);
	await host.close(); fs.rmSync(dataDirectory, { recursive: true });
});
