/** The reading of a plan has a floor: whatever a reader answers, the board is not worse for it than with the first plan alone. */
import assert from "node:assert/strict";
import test from "node:test";
import { CHECK_SYSTEM, checkPrompt, deniedIn, fitted, found, guarded, isBlank, LOOK_SYSTEM, onlyLonger, replaced, sameSides, shrunkToSign, sound, verdictOf, type Reading } from "../src/backend/board/check.ts";
import { contentKey } from "../src/backend/board/media.ts";
import { boxLine, checkPlan, makePlan, type PlanRequest } from "../src/backend/board/planner.ts";
import { paramsFor } from "../src/shared/picture.ts";
import { asksInside } from "../src/backend/board/words.ts";
import { sentences } from "../src/backend/board/wording.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { FactRow, Manifest, Param, Params, Plan, PlanStep } from "../src/shared/types.ts";

const both = (en: string, pl = en) => ({ en, pl });
const text = (value: string, max = 40): Param => ({ type: "text", max, default: value, label: both("w") });
const texts = (minItems = 1, max = 24): Param => ({ type: "list", item: "text", minItems, maxItems: 6, max, default: ["A", "B"], label: both("Names") });
const numbers = (min?: number, max?: number): Param => ({ type: "list", item: "number", minItems: 0, maxItems: 6, ...(min === undefined ? {} : { min, max }), default: [], label: both("Values") }) as Param;
const int = (min: number, max: number, value: number): Param => ({ type: "int", min, max, step: 1, default: value, label: both("n") });
const box = (id: string, params: Record<string, Param>, says: string): Manifest => ({ id, title: both(id, `Tytuł ${id}`), says: both(`${id}.`, says), good_for: [], shape: [], origin: "builtin", example: {}, params, facts: { sum: { label: both("all together") } } });
const chain = box("process_steps", { title: text("", 60), stages: texts(2), changes: texts(2), left: numbers(), left_name: text(""), end_name: text("end"), moment: int(0, 6, 6) }, "Jedna rzecz przechodzi etapy.");
const bars = box("bars", { title: text("", 60), names: texts(1, 30), values: numbers(), unit: text("", 16), highlight: int(0, 6, 0), sketch: { type: "bool", default: false, label: both("s") } }, "Ile czego jest.");
const speed = box("orbit", { speed: { type: "number", min: 0, max: 20, step: 1, default: 5, label: both("speed") }, name: text("planet") }, "Prędkość decyduje o torze.");
const shelf = [chain, bars, speed], manifestOf = (id: string) => shelf.find((m) => m.id === id)!;

/** Like the real boxes: a chain counts its stages, whatever is written in them. */
const row = (id: string, params: Params, warn = false): FactRow => ({ params, facts: id === "process_steps" ? { sum: (params.stages as string[]).length, last: (params.left as number[]).at(-1) ?? null } : id === "bars" ? { sum: (params.values as number[]).reduce((a, b) => a + b, 0) } : { sum: Number(params.speed) }, warnings: warn && Number(params.speed ?? 0) > 15 ? ["it leaves the frame"] : [] });
const facts = (warn = false) => async (steps: PlanStep[]): Promise<FactRow[]> => steps.flatMap((step) => [row(step.box, step.params, warn), ...(step.compare ? [row(step.box, { ...step.params, ...step.compare.params }, warn)] : [])]);
const engines: PlanStep = { box: "process_steps", params: { stages: ["ssanie", "sprężanie", "zapłon"], changes: ["samo powietrze", "mocno się grzeje", "samo się zapala"], end_name: "spaliny" }, caption: "W jednym iskra, w drugim samo gorące powietrze", compare: { params: { changes: ["powietrze i benzyna", "grzeje się mniej", "iskra"] }, name: "diesel", other: "benzyna" } };
const say = "Zapala je samo ściśnięte, gorące powietrze. Świece żarowe pomagają tylko przy rozruchu.";
const answer = (steps: unknown[] = [engines], more: object = {}) => ({ see: "x", mode: "new", fit: "exact", missing: "", concept: "engines", title: "Dwa cylindry", say, also: [], steps, ...more });

type Asked = { prompt: string; system: string };
async function planned(answers: object[], reader: (object | string)[] | ((r: Asked) => string), change: Partial<PlanRequest> = {}, stronger = false) {
	const asked: Asked[] = [], read: (Asked & { said: string })[] = [], logged: string[] = [];
	const s = { log: { info: (line: string) => logged.push(line), warn() {} }, problem: (code: string) => new Error(code), models: { stronger: async () => stronger, ask: async (r: Asked) => {
		if (r.system !== CHECK_SYSTEM && r.system !== LOOK_SYSTEM) { asked.push(r); return JSON.stringify(answers[asked.length - 1] ?? answers.at(-1)); }
		const given = typeof reader === "function" ? reader(r) : reader[read.length] ?? "down", said = typeof given === "string" ? given : JSON.stringify(given);
		read.push({ ...r, said });
		if (said === "down") throw new Error("the model is down");
		return said;
	} } };
	const draft = await makePlan(s as unknown as Services, { text: "od czego zapala się diesel, a od czego benzyna", about: "", board: undefined, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, lang: "pl", byTutor: false, signal: new AbortController().signal, facts: facts(), ...change });
	const after = await draft.check();
	return { draft, after, now: (after ?? draft).plan, asked, read, logged };
}
const readingOf = (steps: unknown[], more: Partial<Reading> = {}, words: object = {}): Reading => {
	const plan = checkPlan(answer(steps, words), shelf, undefined, { text: "x", lang: "pl" }).plan!;
	return { text: "x", about: "", lang: "pl", plan, manifests: plan.steps.map((step) => manifestOf(step.box)), rows: plan.steps.flatMap((step) => [row(step.box, step.params), ...(step.compare ? [row(step.box, { ...step.params, ...step.compare.params })] : [])]), line: boxLine, contrast: false, remarks: [], doubts: [], ...more };
};

// ---------------------------------------------------------------- two sides
test("two sides that differ in what is written are not the same, whatever the facts count", async () => {
	const same = (step: object) => { const r = readingOf([step]); return sameSides(r.plan.steps, r.rows, r.manifests); };
	const other = (params: object) => ({ ...engines, compare: { params, name: "a", other: "b" } });
	assert.deepEqual(same(engines), []); // only "changes"
	assert.deepEqual(same(other({ stages: ["ssanie", "sprężanie", "iskra"] })), []); // only "stages"
	assert.deepEqual(same(other({ end_name: "dym" })), []);
	assert.deepEqual(same(other({ moment: 3 })), [0]); // a number that changes nothing the picture computes
	assert.deepEqual(same(other({ changes: ["Samo powietrze", "mocno się  grzeje", "samo się zapala"] })), [0]); // the same words
	const r = readingOf([engines]);
	assert.ok(!checkPrompt(r).includes("come out the same"));
	assert.ok(found({ ...readingOf([other({ moment: 3 })]) }).found.join().includes("come out the same"));
	// The drawings have the last word, and they are looked at only then.
	let looked = 0;
	const alike = async () => { looked++; return false; }, seen = await planned([answer([other({ moment: 3 })])], ['{"wrong":""}'], { alike });
	assert.ok(looked === 1 && !seen.read[0]!.prompt.includes("come out the same"));
	await planned([answer()], ['{"wrong":""}'], { alike });
	assert.equal(looked, 1);
});
test("a comparison that shows nothing is a remark: it never takes the answer away", async () => {
	const nothing = { ...engines, compare: { params: { moment: 3 }, name: "a", other: "b" } };
	for (const reader of [["down"], ['{"wrong":""}'], ["no idea"]]) {
		const { draft, after } = await planned([answer([nothing])], reader);
		assert.equal(after, undefined);
		assert.deepEqual([draft.plan.say, draft.plan.steps[0]!.caption], [say, engines.caption]);
	}
});

// ---------------------------------------------------------------- whole or not at all
const left = { left: [100, 6, 6], left_name: "objętości" }, whole = { params: { changes: engines.compare!.params.changes, left: [100, 10, 10] }, name: "diesel", other: "benzyna" };
const lower = { wrong: "podpis mówi co innego niż liczby", kind: "opposite" };
test('"compare" written among the parameters is put in its place, by the planner and by the reader', async () => {
	const { compare, ...bare } = engines, inside = checkPlan(answer([{ ...bare, params: { ...bare.params, compare } }]), shelf, undefined, { text: "x", lang: "pl" });
	assert.deepEqual([inside.plan!.steps[0]!.compare?.other, inside.asides], ["benzyna", []]);
	const { now, read } = await planned([answer()], [{ ...lower, fix: { steps: [{ params: { ...left, compare: whole } }] } }, { wrong: "" }]);
	assert.deepEqual([now.steps[0]!.params.left, now.steps[0]!.compare!.params.left], [[100, 6, 6], [100, 10, 10]]);
	assert.equal(read.length, 2); // other numbers, so they were read
	// The empty form shows it, and copied empty it changes nothing.
	assert.match(CHECK_SYSTEM, /"steps": \[\{"caption": "", "params": \{\}, "compare": \{"params": \{\}, "name": "", "other": ""\}\}\]/);
	const blank = await planned([answer()], [{ wrong: "a word is cut", kind: "wording", fix: { title: "", say: "", steps: [{ caption: "W jednym iskra, w drugim gorące powietrze", params: {}, compare: { params: {}, name: "", other: "" } }] } }]);
	assert.deepEqual([blank.now.steps[0]!.caption, blank.now.steps[0]!.compare?.other], ["W jednym iskra, w drugim gorące powietrze", "benzyna"]);
});
test("a repair that cannot be made as it is written is not made at all", async () => {
	const cases: [string, object][] = [
		["a list for one side only", { params: left }],
		["a parameter there is not", { params: { ...left, pressure: 9 }, compare: whole }],
		["a value that cannot be read", { params: { ...left, left: "6 %" }, compare: whole }],
		["another box", { box: "bars", params: left, compare: whole }],
		["a key there is not", { params: left, compare: whole, axis: "volume" }],
		["the other side with a parameter there is not", { params: left, compare: { ...whole, params: { ...whole.params, squeeze: 10 } } }],
		["lists that no longer stand beside each other", { params: { stages: ["ssanie", "sprężanie"] }, compare: { params: { changes: ["a", "b"] }, name: "diesel", other: "benzyna" } }],
	];
	for (const [what, change] of cases) {
		const { now, draft, logged } = await planned([answer()], [{ ...lower, fix: { title: "Nowy tytuł", steps: [{ caption: "Tu zostaje sześć", ...change }] } }]);
		assert.deepEqual([now.steps[0]!.params, now.steps[0]!.compare], [draft.plan.steps[0]!.params, draft.plan.steps[0]!.compare], what);
		assert.ok(!JSON.stringify(now).includes("sześć") && now.title !== "Nowy tytuł", what); // words for a picture that did not come
		assert.equal(now.say, say, what);
		assert.match(logged.join(), /half a correction is worse than none/, what);
	}
	// The other side keeps its own words when only its numbers are written, and parameters beside "params" are taken as such.
	const made = fitted({ left: [100, 6, 6], compare: { params: { left: [100, 10, 10] } } }, checkPlan(answer(), shelf, undefined, { text: "x", lang: "pl" }).plan!.steps[0]!, chain);
	assert.deepEqual("change" in made && made.change, { params: { left: [100, 6, 6] }, compare: { params: { changes: engines.compare!.params.changes, left: [100, 10, 10] }, name: "diesel", other: "benzyna" } });
	assert.ok(isBlank({ params: {}, name: "", other: "" }) && !isBlank({ params: { a: 0 } }));
});
test("what the program never found asks for no other numbers and no lost comparison", async () => {
	for (const fix of [{ params: left, compare: whole }, { params: { stages: ["ssanie", "iskra"], changes: ["a", "b"] }, compare: null }]) {
		const { after } = await planned([answer()], [{ wrong: "The program found that both sides come out the same", kind: "found", fix: { steps: [fix] } }]);
		assert.equal(after, undefined);
	}
	// A unit is no number: "% of what" is mended.
	const shares = answer([{ box: "bars", params: { names: ["lewy", "prawy"], values: [30, 70], unit: "%" }, caption: "Prawy ma więcej klientów" }]);
	const { now } = await planned([shares], [{ wrong: "the shares do not say of what", kind: "found", fix: { steps: [{ params: { unit: "% klientów" } }] } }]);
	assert.equal(now.steps[0]!.params.unit, "% klientów");
});

// ---------------------------------------------------------------- a word that is cut
const cutting = (view: string) => async (steps: PlanStep[]) => (await facts()(steps)).map((one) => ({ ...one, cuts: [`cut in the picture (${view}): stages[2] "sprężanie" shows "spręż…"; at most 6 characters there`] }));
const single = { box: "process_steps", params: engines.params, caption: "Samo gorące powietrze zapala" }, cutWord = (stages: string[], more: object = {}) => ({ wrong: "a word is cut", kind: "found", fix: { ...more, steps: [{ params: { stages } }] } });
test("a cut word never gives way to a letter or a cut-off word, with or without a key in the spoken words", async () => {
	for (const stages of [["ssanie", "S", "zapłon"], ["ssanie", "s", "zapłon"], ["ssanie", "spr", "zapłon"], ["ssanie", "sprę.", "zapłon"], ["ssanie", "S2", "zapłon"]]) {
		const { draft, now, logged } = await planned([answer([single])], [cutWord(stages, { say: "Zapala je gorące powietrze. S to sprężanie." })], { facts: cutting("compact view") });
		assert.deepEqual([now.steps, now.say, now.fit], [draft.plan.steps, say, "exact"], stages[1]); // nothing was wrong with the picture
		assert.match(logged.join(), /in place of a word says nothing/);
	}
	const gone = (now: string, was = "sprężanie powietrza", asked = "") => shrunkToSign(asked, [was], [now]);
	for (const fine of ["ścisk", "ścisk w tłoku", "5 g pary", "80 km/h", "I etap", "z tłoka", "sprężenie", "ruch ku górze"]) assert.equal(gone(fine), undefined, fine);
	assert.equal(gone("sprężanie: S", "sprężanie"), undefined); // the picture has the key itself
	// The word still stands elsewhere in the list: that is no key.
	assert.equal(shrunkToSign("", ["krok > 1: czarna > 2: biała", "krok > 1: biała > 2: czarna"], ["krok > 1: C > 2: biała", "krok > 1: biała > 2: czarna"]), "c");
	assert.equal(shrunkToSign("", ["kula czarna", "kula biała"], ["C", "B"]), "c");
	assert.equal(shrunkToSign("", ["czarna", "biała", "obie"], ["C (czarna)", "B", "B = biała"]), undefined);
	assert.equal(gone("G", "wersja gładka"), "g");
	assert.equal(gone("G", "wersja gładka", "groszek GG albo Gp, gdzie G to gładki"), undefined); // their own letters
	assert.match(CHECK_SYSTEM, /shorter whole word that means the same, never to a letter/);
	assert.match(checkPrompt({ ...readingOf([single]), rows: await cutting("compact view")(readingOf([single]).plan.steps) }), /at most 6 characters there\. A shorter whole word that means the same, or leave it/);
});
test("a shorter word goes into the narrow picture when only that one cuts the long one", async () => {
	const shorter = cutWord(["ssanie", "ścisk", "zapłon"]);
	const narrow = (await planned([answer([single])], [shorter], { facts: cutting("compact view") })).now.steps[0]!;
	// What is said stands beside the wide picture too.
	assert.equal((await planned([answer([single])], [cutWord(["ssanie", "ścisk", "zapłon"], { say: "Zapala je gorące powietrze. Patrz na ścisk." })], { facts: cutting("compact view") })).now.say, say);
	assert.deepEqual([narrow.params.stages, paramsFor(narrow, "wide").stages, paramsFor(narrow, "compact").stages], [single.params.stages, single.params.stages, ["ssanie", "ścisk", "zapłon"]]);
	// Another word there since, by hand or by a change: the short one is out of date.
	assert.deepEqual(paramsFor({ ...narrow, params: { ...narrow.params, stages: ["a", "b", "c"] } }, "compact").stages, ["a", "b", "c"]);
	assert.notEqual(contentKey(narrow), contentKey({ ...narrow, short: undefined }));
	assert.equal(contentKey({ ...narrow, params: { ...narrow.params, stages: ["a"] } }), contentKey({ ...narrow, params: { ...narrow.params, stages: ["a"] }, short: undefined }));
	for (const view of ["wide view", "both views"]) {
		const both = (await planned([answer([single])], [shorter, { wrong: "" }], { facts: cutting(view) })).now.steps[0]!;
		assert.deepEqual([both.params.stages, both.short], [["ssanie", "ścisk", "zapłon"], undefined], view);
	}
});

// ---------------------------------------------------------------- back to the best there was
const orbit = answer([{ box: "orbit", params: { speed: 5, name: "Ziemia" }, caption: "Ziemia odlatuje w dal" }], { title: "Dlaczego nie spada", say: "Spada cały czas, tylko obok. Prędkość 5 trzyma ją na torze." });
const faster = (n: number, more: object = {}) => ({ wrong: "podpis mówi, że odlatuje, a ona krąży", kind: "opposite", fix: { steps: [{ params: { speed: n }, ...more }] } });
test("when the rounds run out the first plan stands, without the denied sentence and nothing else", async () => {
	for (const last of ["down", "no idea", { sentence: "Prędkość 9 to za dużo." }]) {
		const { now, read } = await planned([orbit], [faster(7), faster(9), last]);
		assert.deepEqual([now.steps[0]!.params.speed, now.say, now.title, now.steps[0]!.caption, now.fit], [5, "Spada cały czas, tylko obok. Prędkość 5 trzyma ją na torze.", "Dlaczego nie spada", "Prędkość decyduje o torze.", "stretch"]);
		assert.match(read[2]!.prompt, /speed = 9[\s\S]*ANSWER THIS ONLY:\nThe picture has just got other numbers/);
	}
	// One question about the last numbers is enough to let them stand.
	const good = await planned([orbit], [faster(7), { ...faster(9), fix: { say: "Spada cały czas, tylko obok.", steps: [{ params: { speed: 9 }, caption: "Ziemia krąży" }] } }, { sentence: "NO" }]);
	assert.deepEqual([good.now.steps[0]!.params.speed, good.now.steps[0]!.caption, good.read.length], [9, "Ziemia krąży", 3]);
	// A reader that is gone after it asked for other numbers: nobody has read them.
	const gone = await planned([orbit], [faster(7), "down"]);
	assert.equal(gone.now.steps[0]!.params.speed, 5);
});
test("only the sentence that is denied goes, and the reader says which when its complaint does not", async () => {
	const vague = { wrong: "it is the other way round", kind: "opposite", fix: { steps: [{ params: { speed: 7 } }] } };
	const which = await planned([orbit], [vague, "down", { sentence: "Prędkość 5 trzyma ją na torze." }]);
	assert.match(which.read[2]!.prompt, /You noted: "it is the other way round"\. Which sentence/);
	assert.deepEqual([which.now.say, which.now.steps[0]!.caption], ["Spada cały czas, tylko obok.", "Ziemia odlatuje w dal"]);
	const r = readingOf([engines], {}, { title: "Diesel ma iskrę" }), denied = (verdict: object) => deniedIn(r, verdictOf(JSON.stringify(verdict)) as never);
	assert.deepEqual(denied({ wrong: "Tytuł mówi o iskrze w dieslu", kind: "opposite" }), { title: true, say: [], captions: [] });
	assert.deepEqual(denied({ wrong: "SAY says the glow plugs (świece żarowe) are needed only at the start (przy rozruchu)", kind: "opposite" }), { title: false, say: [sentences(say)[1]], captions: [] });
	assert.deepEqual(denied({ wrong: "x", kind: "opposite", fix: { steps: [{ caption: "Tu jest iskra" }] } }), { title: false, say: [], captions: [0] });
	assert.deepEqual(denied({ wrong: "a thing is missing", kind: "lost" }), { title: false, say: [], captions: [] });
	assert.equal(denied({ wrong: "wrong", kind: "opposite" }), undefined);
});
test("no picture is without a sentence", async () => {
	const { draft, read } = await planned([answer([{ ...engines, caption: "" }])], ['{"wrong":""}']);
	assert.equal(draft.plan.steps[0]!.caption, "Jedna rzecz przechodzi etapy.");
	assert.match(read[0]!.prompt, /THE PROGRAM FOUND:\n- steps\[0\]\.caption is empty: write what to watch for/);
});

const ratio = answer([{ box: "bars", params: { names: ["diesel", "benzyna"], values: [18, 10], unit: "razy" }, caption: "Diesel ściska mocniej" }]);
const opposite = (fix: object) => ({ wrong: "podpis mówi co innego niż obraz", kind: "opposite", fix });
test("names at other things are another picture, although the program computes the same: somebody reads it again, or it is not made", async () => {
	const cases: [string, object, object][] = [
		["the two sides with each other's names", answer(), { compare: { params: {}, name: "benzyna", other: "diesel" } }],
		["bars with each other's names", ratio, { params: { names: ["benzyna", "diesel"] } }],
		["what happens on one side given to the other", answer(), { params: { changes: engines.compare!.params.changes }, compare: { params: { changes: engines.params.changes }, name: "diesel", other: "benzyna" } }],
		["another number in a label", ratio, { params: { unit: "razy z 300" } }],
	];
	for (const [what, plan, step] of cases) {
		const bad = await planned([plan], [opposite({ steps: [step] }), "down"]);
		assert.deepEqual([bad.now.steps[0]!.params, bad.now.steps[0]!.compare], [bad.draft.plan.steps[0]!.params, bad.draft.plan.steps[0]!.compare], what);
		const good = await planned([plan], [opposite({ steps: [step] }), { wrong: "" }]);
		assert.notDeepEqual([good.now.steps[0]!.params, good.now.steps[0]!.compare], [good.draft.plan.steps[0]!.params, good.draft.plan.steps[0]!.compare], what);
	}
	const arrows = box("exchange", { messages: { ...texts(), max: 40 } as Param, mood: { type: "choice", options: ["none", "fast"], default: "none", label: both("m") } }, "Kto komu co mówi."), step = (messages: string[], mood = "none"): PlanStep => ({ box: "exchange", params: { messages, mood }, caption: "x" });
	assert.ok(replaced([step(["A > B: klucz"])], [step(["B > A: klucz"])], [arrows]) && replaced([step(["A > B: x"])], [step(["A > B: x"], "fast")], [arrows]));
	// Better words for the same things are only words.
	assert.ok(!replaced([step(["klucz", "zamek"])], [step(["Klucz publiczny", "zamek"])], [arrows]));
	const words = await planned([ratio], [opposite({ steps: [{ params: { names: ["silnik diesla", "silnik benzynowy"] } }] })]);
	assert.deepEqual([words.now.steps[0]!.params.names, words.read.length], [["silnik diesla", "silnik benzynowy"], 1]);
});
test('"unchanged" is no text, and neither is an answer in another language than theirs', async () => {
	for (const none of ["bez zmian", "unchanged", "...", "same as above", "-", "OK", "null", "<nowe zdanie>", "Tak."]) {
		const { now, draft } = await planned([answer()], [opposite({ title: none === "Tak." ? "" : none, say: none, steps: [{ caption: none, params: { end_name: none === "bez zmian" ? none : "" } }] })]);
		assert.deepEqual([now.title, now.say, now.steps[0]!.params], [draft.plan.title, say, draft.plan.steps[0]!.params], none);
		assert.notEqual(now.steps[0]!.caption, none);
	}
	const english = opposite({ title: "Two cylinders", say: "Hot air lights it by itself.", steps: [{ caption: "Hot air does it here" }] }), told = await planned([answer()], [english]);
	assert.deepEqual([told.now.title, told.now.say], ["Dwa cylindry", say]);
	// "none", "-" and "%" are words in a picture, and a choice.
	const kept = sound(verdictOf(JSON.stringify(opposite({ steps: [{ params: { unit: "%", marks: "none", name: "brak", left_name: "unchanged" } }] }))), readingOf([engines]));
	assert.deepEqual(kept && !kept.ok && (kept.fix!.steps as { params: object }[])[0]!.params, { unit: "%", marks: "none", name: "brak" });
	const asked = await planned([answer()], [{ told: { "świece": "DENIED" }, wrong: "" }, { sentence: "unchanged" }]);
	assert.equal(asked.now.say, say);
});
test("new words bring no number that nobody has read", async () => {
	const more = opposite({ say: "Diesel ściska 90 razy.", steps: [{ caption: "Diesel ściska 90 razy" }] });
	for (const last of ["down", { sentence: "90 to nieprawda." }]) {
		const { now, read } = await planned([ratio], [more, last]);
		assert.ok(!JSON.stringify(now).includes("90"));
		assert.match(read[1]!.prompt, /The words have just got a number that the picture does not show: 90/);
	}
	assert.match((await planned([ratio], [more, { sentence: "NO" }])).now.say, /90/);
	assert.equal((await planned([ratio], [opposite({ steps: [{ caption: "Diesel ściska 18 razy" }] })])).read.length, 1); // the picture has it
});
test("a plan made anew does not lose a side they named", async () => {
	const { now, logged } = await planned([answer(), answer([{ ...engines, compare: undefined }])], [{ wrong: "the wrong picture", kind: "opposite", other: "one engine" }, { wrong: "" }]);
	assert.equal(now.steps[0]!.compare?.other, "benzyna");
	assert.match(logged.join(), /would lose something they named/);
});

/** Everything a reader may send back, whole or damaged. */
function readers(seed: number) {
	let state = seed * 7919 + 1;
	const random = () => { state = (state * 1103515245 + 12345) & 0x7fffffff; return state / 0x7fffffff; }, pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!, maybe = <T>(value: T, share = 0.5) => (random() < share ? value : undefined);
	const n = () => Math.round(random() * 200) / 10, list = (long: number) => Array.from({ length: long }, () => n()), long = () => pick([2, 3, 3, 3, 4, 0]), words = () => Array.from({ length: long() }, (_, k) => pick(["iskra", "samo powietrze", `etap ${k}`, "", "Q"]));
	const params = (): object => (random() < 0.25 ? { name: pick(["Q", "orbiter"]) } : { left: maybe(list(long()), 0.6), changes: maybe(words(), 0.4), stages: maybe(words(), 0.2), values: maybe(list(long()), 0.3), names: maybe(words(), 0.2), speed: maybe(pick([n(), 99, "szybko", null]), 0.3), pressure: maybe(3, 0.08), moment: maybe(pick([1, 3]), 0.2) });
	const compare = () => pick([{ params: {}, name: "benzyna", other: "diesel" }, null, "", { params: {}, name: "", other: "" }, { params: params(), name: "diesel", other: "benzyna" }, { params: params(), name: "diesel" }, { left: list(3) }, { params: params(), name: "a", other: "a" }]);
	const change = () => { const inside = random() < 0.3; return { caption: maybe(pick(["", "Tu jest iskra", "Obraz tego nie pokazuje.", "bez zmian", "...", 5]), 0.5), params: { ...params(), ...(inside ? { compare: compare() } : {}) }, ...(inside ? {} : { compare: maybe(compare(), 0.5) }), box: maybe(pick(["bars", "process_steps"]), 0.1), left: maybe(list(3), 0.1) }; };
	const kinds = ["opposite", "not there", "question", "lost", "language", "no answer", "denies them", "found", "wording", "", "other"];
	const sentence = () => ({ sentence: pick(["NO", "NO", "", ...sentences(say), "Dwa cylindry", "Zupełnie inne zdanie o czym innym.", "Tego obraz nie pokazuje."]) });
	const verdict = () => ({ told: pick([undefined, { iskra: "LEFT OUT" }, { iskra: "DENIED" }]), where: pick([undefined, { powietrze: "NOWHERE" }]), reason: pick([undefined, "proves the OPPOSITE"]), ends: pick([undefined, undefined, { objętość: "stays, OTHER" }]), wrong: pick(["", "the numbers deny it", "podpis mówi co innego", "SAY says it is a spark", "both sides are the same"]), kind: pick(kinds),
		...pick([{ other: "two bars" }, { fix: { title: maybe(pick(["", "Inny tytuł"])), say: maybe(pick(["", "Zapala je iskra.", "Obraz tego nie pokazuje.", "unchanged", "It is the hot air that lights it, not a spark.", "Zapala je 900 stopni.", 7])), steps: pick([[change()], [change(), change()], [], {}, [null], undefined, "x"]) } }, {}, { fix: "say it better" }]) });
	return { pick, random, say: (look: boolean): string => {
		const said = JSON.stringify(look ? sentence() : verdict());
		return pick([said, said, said, said, said, "down", said.slice(0, Math.floor(random() * said.length)), `Sure!\n\`\`\`json\n${said}\n\`\`\``, "I think it is lovely", "NO", "[]", JSON.stringify(verdict())]);
	} };
}
const plans: { first: object; others: object[]; change?: Partial<PlanRequest>; stronger?: true }[] = [
	{ first: answer(), others: [answer([{ box: "bars", params: { names: ["diesel", "benzyna"], values: [18, 10], unit: "razy" }, caption: "Diesel ściska mocniej" }], { title: "Ile razy", say: "Zapala je gorące powietrze." })] },
	{ first: answer([engines, { box: "bars", params: { names: ["diesel", "benzyna"], values: [18, 10], unit: "razy" }, caption: "Diesel ściska prawie dwa razy mocniej" }]), others: [answer()] },
	{ first: answer([{ ...engines, params: { ...engines.params, left: [100, 6, 6] }, compare: { ...engines.compare!, params: { ...engines.compare!.params, left: [100, 10, 10] } } }]), others: [{ mode: "new", steps: [] }] },
	{ first: answer([{ box: "orbit", params: { speed: 18, name: "Ziemia" }, caption: "Patrz, jak odlatuje" }], { say: "Spada cały czas, tylko obok. Patrz na tor." }), others: [answer([], {})], change: { facts: facts(true) } },
	// A change of what is on the board: the answer holds only what is new.
	{ first: answer([{ box: "process_steps", params: { left: [100, 8, 8] }, caption: "" }], { mode: "change", say: "Teraz ściska słabiej, więc się nie zapali." }), others: [answer()], change: { text: "a jakby ściskał słabiej", board: { title: "Dwa cylindry", concept: "engines", say, asked: ["od czego zapala się diesel"], steps: [{ ...engines, params: { title: "", left_name: "", moment: 6, ...engines.params, left: [100, 6, 6] }, compare: { ...engines.compare!, params: { ...engines.compare!.params, left: [100, 10, 10] } } }] } as unknown as PlanRequest["board"] } },
	// A faster model planned it, and the strong one plans it again beside the picture.
	{ first: answer([engines], { fit: "none", missing: "a cylinder" }), others: [answer([{ box: "orbit", params: { speed: 7, name: "tłok" }, caption: "Tłok krąży" }]), answer()], stronger: true },
	{ first: answer([{ box: "orbit", params: { speed: 6, name: "satelita" }, caption: "Satelita krąży" }], { say: "Spada cały czas, tylko obok." }), others: [answer()] },
	{ first: answer([{ ...engines, caption: "" }], { say: "Zapala je gorące powietrze." }), others: [answer([engines], { say: "" })] },
];
const SEEDS = Number(process.env.READING_SEEDS ?? 400), drawn = (plan: Plan) => plan.steps.map(({ box, params, compare }) => ({ box, ...Object.fromEntries(Object.entries(params).filter(([name, value]) => manifestOf(box).params[name]!.type !== "text" && typeof (value as unknown[])[0] !== "string")), other: Object.fromEntries(Object.entries(compare?.params ?? {}).filter(([, value]) => typeof value !== "string" && typeof (value as unknown[])[0] !== "string")) }));
test("no reader, however confused, leaves the board worse than the first plan", async () => {
	let changed = 0, kept = 0;
	for (let seed = 1; seed <= SEEDS; seed++) for (const [which, { first, others, change, stronger }] of plans.entries()) {
		const made = readers(seed * 10 + which), { draft, after, now, read } = await planned([first, ...others], (r) => made.say(r.system === LOOK_SYSTEM), change, stronger);
		const tell = () => `seed ${seed}, plan ${which}\n${read.map(({ system, said }) => `${system === LOOK_SYSTEM ? "LOOK" : "READ"} ${said}`).join("\n")}\nNOW ${JSON.stringify(now)}`, start = draft.plan;
		if (after) changed++; else kept++;
		// Something is always said, and it is no excuse.
		assert.ok(now.title.trim() && now.say.trim() && now.steps.length && now.steps.every((step) => step.caption.trim()), tell());
		// Other numbers than those of the first plan were seen by a reader that answered something.
		const heard = read.filter(({ system, said }) => (system === LOOK_SYSTEM ? /NO/.test(said) : !!verdictOf(said))).map(({ prompt }) => prompt);
		if (JSON.stringify(drawn(now)) !== JSON.stringify(drawn(start)) && !(stronger && now.steps[0]!.box === "orbit" && now.steps[0]!.params.speed === 7)) // that one is no repair
			assert.ok(heard.some((prompt) => now.steps.every((step) => Object.entries(step.params).every(([name, value]) => typeof (value as unknown[])[0] === "string" || typeof value === "string" || prompt.includes(`${name} = ${JSON.stringify(value)}`)) && Object.entries(step.compare?.params ?? {}).every(([name, value]) => prompt.includes(`${name} = ${JSON.stringify(value)}`)))), `numbers that nobody read: ${tell()}`);
		// No word for "leave it", no other language, no number in the words that nobody has read.
		assert.ok(!/bez zmian|unchanged|"\.\.\."|the hot air/.test(JSON.stringify(now)), tell());
		if (/900/.test(now.say)) assert.ok(heard.some((prompt) => /900/.test(prompt)), tell());
		// The names of the two sides change places only when somebody has read it so.
		for (const step of now.steps) if (step.compare?.name === "benzyna") assert.ok(heard.some((prompt) => /"benzyna"[^\n]*"diesel"/.test(prompt)), `sides swapped: ${tell()}`);
		// No letter stands for a word that was there.
		for (const [i, step] of now.steps.entries()) if (step.box === start.steps[i]?.box) for (const [name, value] of Object.entries(step.params)) assert.equal(shrunkToSign("", start.steps[i]!.params[name], value), undefined, tell());
		// Never half a repair: no list of numbers is the same on both sides because only one side got the new one.
		for (const step of now.steps) {
			const { left: mine } = step.params;
			if (step.compare && Array.isArray(mine) && mine.length && !Object.hasOwn(step.compare.params, "left")) assert.ok(read.some(({ said }) => /"compare"/.test(said)) && JSON.stringify(start.steps[0]!.params.left) === JSON.stringify(mine), `one side only: ${tell()}`);
		}
		// Nobody answered anything that can be read: nothing happens, unless the box itself warns.
		if (which !== 3 && !read.some(({ said }) => verdictOf(said))) assert.ok(stronger ? now.steps[0]!.box === "orbit" : after === undefined, tell());
		// The answer goes only when somebody has found fault with the words.
		const complained = read.some(({ said, system }) => { const v = verdictOf(said); return system === LOOK_SYSTEM || (v && (!v.ok || v.open || v.denied || v.against || v.ends)); });
		if (!complained && which !== 3) assert.equal(now.say, start.say, tell());
		if (which === 3 && !complained) assert.match(now.say, /^Spada cały czas, tylko obok\./, tell());
		// If the corrected picture cannot be drawn there is something whole to go back to.
		if (after) assert.ok(after.first && after.first.say.trim() && after.first.steps.every((step, i) => step.caption.trim() && JSON.stringify(step.params) === JSON.stringify(start.steps[i]!.params)), tell());
	}
	assert.ok(changed > SEEDS / 4 && kept > SEEDS / 4, `${changed} changed, ${kept} kept`); // both ways were walked
});

// ---------------------------------------------------------------- what is measured
test("bars that do not say what they measure, per how many, or what sets them apart are pointed out", () => {
	const look = (params: object, caption = "Skąd była woda", asked = "x", words = {}) => found(readingOf([{ box: "bars", params, caption }], { text: asked }, { say: "Tak.", ...words })).look.join("\n");
	assert.match(look({ names: ["a", "b"], values: [3, 2] }), /nothing in the picture says what the bars measure/);
	assert.match(look({ names: ["lek", "cukier"], values: [55, 40], unit: "%" }), /unit is "%": % of what\?/);
	assert.equal(look({ names: ["lek", "cukier"], values: [55, 40], unit: "% chorych" }), "");
	const asked = "po dziesięć tysięcy domów, Southwark i Vauxhall brała wodę ze ścieków, Lambeth z góry rzeki", rivers = look({ names: ["Southwark+Vauxhall", "Lambeth"], values: [315, 37], unit: "zgonów" }, "x", asked);
	assert.match(rivers, /per "dziesięć tysięcy domów", and no word in the picture says so/);
	assert.match(rivers, /names are proper names only: "Southwark\+Vauxhall", "Lambeth"/);
	assert.doesNotMatch(look({ names: ["Lambeth, czysta", "Southwark, ścieki"], values: [37, 315], unit: "na 10 tys." }, "Skąd była woda", asked), /unit|names/);
	assert.ok(!look({ names: ["Lew", "Pies"], values: [3, 2], unit: "kg" }, "x", "lew i pies, a kto waży więcej na 35 metrze").includes("per"));
});
test("a sketch is told the learner's own numbers, and only a sketch", () => {
	const curves = box("compare_curves", { first: text("0.5*x"), sketch: { type: "bool", default: false, label: both("s") }, given: { ...text("", 120), used_when: { sketch: [true] } } as Param }, "Dwie krzywe."), asked = { text: "przy trzydziestu dziewięciu stopniach marznę, a w saunie przy 39,5 nie", lang: "pl" as const };
	const read = (sketch: boolean) => checkPlan(answer([{ box: "compare_curves", params: { first: "x", sketch }, caption: "Patrz" }]), [curves], undefined, asked).plan!;
	assert.equal(read(true).steps[0]!.params.given, "39 39.5");
	assert.equal(read(false).steps[0]!.params.given, "");
	const plan = read(true), prompt = checkPrompt({ ...readingOf([engines]), plan, manifests: [curves], rows: [] });
	assert.ok(!prompt.includes("given =")); // it is no word of the picture
	assert.ok(!boxLine(curves).includes("given"));
});
test("a caption that only says which bar is longer is written anew", async () => {
	const step = (caption: string) => ({ params: { names: ["Southwark", "Lambeth"], values: [315, 37] }, caption });
	for (const bare of ["Southwark: słupek wiele razy wyższy niż Lambeth", "Southwark ma znacznie więcej", "The Lambeth bar is much shorter"]) assert.ok(onlyLonger(step(bare)), bare);
	for (const said of ["W Southwark do wody wpadały ścieki", "Southwark ma więcej zgonów", "Skąd była woda", ""]) assert.ok(!onlyLonger(step(said)), said);
	const first = answer([{ box: "bars", params: { names: ["Southwark", "Lambeth"], values: [315, 37], unit: "zgonów" }, caption: "Southwark: słupek wiele razy wyższy niż Lambeth" }]);
	const { now, read } = await planned([first], [{ wrong: "" }, { sentence: "Domy obok siebie, a do jednych szła woda ze ściekami" }]);
	assert.equal(now.steps[0]!.caption, "Domy obok siebie, a do jednych szła woda ze ściekami");
	assert.match(read[1]!.prompt, /only says which bar is longer/);
	for (const no of ["NO", "Southwark jest dłuższy", "Zginęło 900 osób"]) assert.equal((await planned([first], [{ wrong: "" }, { sentence: no }])).after, undefined, no);
});
test("a request to see the inside is known, and words in frames do not answer it", () => {
	for (const said of ["rozbierz mi go i pokaż w środku", "co jest w środku zamka", "przekrój przez wulkan", "take it apart", "what is inside a battery"]) assert.equal(asksInside(said), "inside", said);
	for (const said of ["jak działa zamek", "how does a lock work", "jak to działa"]) assert.equal(asksInside(said), "how", said);
	for (const said of ["w środku nocy", "ile kosztuje zamek", "czemu niebo jest niebieskie"]) assert.equal(asksInside(said), undefined, said);
	const read = (text: string, missing = "") => checkPlan(answer([engines], { missing, see: "a ring turns by one step" }), shelf, undefined, { text, lang: "pl" }).plan!;
	assert.deepEqual([read("rozbierz to i pokaż w środku").fit, read("rozbierz to i pokaż w środku").missing], ["stretch", "a ring turns by one step"]);
	assert.deepEqual([read("jak działa ustawa").fit, read("jak działa ustawa").missing], ["exact", undefined]);
});

// ---------------------------------------------------------------- where a line ends
const course = (name: string, first: number, highest: number, last: number) => ({ name, first, middle: highest / 2, last, highest, highest_at: 2, lowest: 0, lowest_at: 0 });
test("the reader is asked where the lines of a picture end, beside the other pictures", () => {
	const r = readingOf([engines, { box: "orbit", params: { speed: 5, name: "Ziemia" }, caption: "Krąży" }]), rows = r.rows.map((one, i) => (i < 2 ? one : { ...one, course: [course("pomoc", 0, 0.15, 0.0002), course("dług", 0, 9, 9), course("ciepło", 8, 9, 0.1), { ...course("nic", 3, 3, 3), lowest: 3 }] }));
	const prompt = checkPrompt({ ...r, rows });
	assert.match(prompt, /WHERE ITS LINES END: "pomoc" goes up to 0\.15 at 2 and ends where it began, at 0\.0002; "dług" ends at its highest; "ciepło" ends at nothing\. Does the real thing end there too.* Does another picture here say otherwise\?/);
	assert.ok(!checkPrompt(r).includes("WHERE ITS LINES END")); // no lines, no question
	assert.match(CHECK_SYSTEM, /"ends": .*SAME or OTHER/);
});
test("a line that the real thing ends elsewhere: another picture is planned, or the false sentence goes", async () => {
	const lines = async (steps: PlanStep[]) => (await facts()(steps)).map((one) => (one.facts.sum === 5 ? { ...one, course: [course("pomoc", 0, 9, 0)] } : one));
	const noted = { ends: { pomoc: "zostaje na stałe, OTHER" }, wrong: "", kind: "" }, untrue = { sentence: "The help goes back to zero although the loss stays." };
	const better = await planned([orbit, answer()], [noted, untrue, { wrong: "" }], { facts: lines });
	assert.equal(better.now.steps[0]!.box, "process_steps");
	assert.match(better.read[1]!.prompt, /ANSWER THIS ONLY:\nYou noted about where the lines end: "\{\\"pomoc\\"/);
	assert.match(better.asked[1]!.prompt, /The help goes back to zero although the loss stays\.\n- Show instead: The box draws this end by itself/);
	// The first glance was wrong, or nobody has a better picture.
	assert.equal((await planned([orbit], [noted, { sentence: "NO" }], { facts: lines })).after, undefined);
	const none = await planned([orbit, { steps: [] }], [noted, untrue, { sentence: "Ziemia odlatuje w dal" }], { facts: lines });
	assert.deepEqual([none.now.steps[0]!.params.speed, none.now.steps[0]!.caption, none.now.fit, none.now.say.startsWith("Spada cały czas")], [5, "Prędkość decyduje o torze.", "stretch", true]);
});
test("words beside a new box that point at something hardly there", () => {
	const step = { box: "orbit", params: { speed: 5, name: "Ziemia" }, caption: "Żółty tor i szary ślad" }, r = readingOf([step], {}, { say: "Krąży. Patrz na niebieską kropkę." });
	const with_ = (drawn: object[]) => ({ ...r, rows: r.rows.map((one) => ({ ...one, drawn: drawn as never })) });
	const yellow = { color: "yellow", w: 60, h: 30, at: "middle", n: 1 }, trace = { color: "grey", w: 0, h: 3, at: "left, bottom", n: 1 }, road = { color: "grey", w: 90, h: 1, at: "middle", n: 1 };
	const { found: certain, look } = found(with_([yellow, trace]));
	assert.deepEqual([certain.filter((note) => /sends them/.test(note)).length, look.filter((note) => /of that color/.test(note)).length], [2, 0]);
	assert.match(certain.join("\n"), /niebieską kropkę\." sends them to something blue, and nothing blue is drawn[\s\S]*szary ślad" sends them to something grey, and the largest grey thing takes 3% of the picture/);
	assert.match(found(with_([yellow, road, trace])).look.join(), /something grey\. There are several of that color, and the smallest takes 3%/);
	assert.match(checkPrompt(with_([yellow, trace])), /DRAWN IN IT .*: yellow, 60 wide, 30 high, middle; grey, 0 wide, 3 high, left, bottom/);
	assert.ok(!/sends them/.test(found(r).found.join())); // a built-in box tells no sizes
});
