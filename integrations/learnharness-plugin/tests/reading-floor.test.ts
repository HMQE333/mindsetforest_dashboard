/** The reading of a plan has a floor: whatever a reader answers, the board is not worse for it than with the first plan alone. */
import assert from "node:assert/strict";
import test from "node:test";
import { CHECK_SYSTEM, checkPrompt, deniedIn, fitted, found, isBlank, LOOK_SYSTEM, parts, sameSides, shrunkToSign, SIGHT_SYSTEM, spoilsUnit, verdictOf, type Reading } from "../src/backend/board/check.ts";
import { contentKey } from "../src/backend/board/media.ts";
import { boxLine, checkPlan, makePlan, type PlanRequest } from "../src/backend/board/planner.ts";
import { paramsFor } from "../src/shared/picture.ts";
import { asksInside } from "../src/backend/board/words.ts";
import { disclaims, sentences } from "../src/backend/board/wording.ts";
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

/** Stands for the sheet of a finished step: what it was drawn from. */
const sheetOf = ({ box, params, compare }: PlanStep) => JSON.stringify({ box, params, compare: compare ?? null });
type Asked = { prompt: string; system: string; images?: readonly string[] };
async function planned(answers: object[], reader: (object | string)[] | ((r: Asked) => string), change: Partial<PlanRequest> = {}, stronger = false, /** The model takes pictures. */ eyes = false) {
	const asked: Asked[] = [], read: (Asked & { said: string })[] = [], logged: string[] = [];
	const s = { log: { info: (line: string) => logged.push(line), warn() {} }, problem: (code: string) => new Error(code), models: { stronger: async () => stronger, sees: async () => eyes, look: async ({ images, without, ...r }: Asked & { images: string[]; without: Asked }) => ({ text: await s.models.ask(eyes && images.length ? { ...r, images } : { ...r, ...without }) as string, saw: eyes && images.length > 0 }), ask: async (r: Asked): Promise<string> => {
		if (![CHECK_SYSTEM, SIGHT_SYSTEM, LOOK_SYSTEM].includes(r.system)) { asked.push(r); return JSON.stringify(answers[asked.length - 1] ?? answers.at(-1)); }
		const given = typeof reader === "function" ? reader(r) : reader[read.length] ?? "down", said = typeof given === "string" ? given : JSON.stringify(given);
		read.push({ ...r, said });
		if (said === "down") throw new Error("the model is down");
		return said;
	} } };
	const draft = await makePlan(s as unknown as Services, { text: "od czego zapala się diesel, a od czego benzyna", about: "", board: undefined, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, lang: "pl", byTutor: false, signal: new AbortController().signal, facts: facts(), sheets: async (steps) => steps.map(sheetOf), ...change });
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
	assert.ok(found({ ...readingOf([other({ moment: 3 })]) }).look.join().includes("come out the same")); // the drawings have the last word: whoever looks decides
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
	for (const system of [CHECK_SYSTEM, SIGHT_SYSTEM]) assert.match(system, /"steps": \[\{"caption": "", "look": "", "params": \{\}, "compare": \{"params": \{\}, "name": "", "other": ""\}\}\]/);
	const blank = await planned([answer()], [{ wrong: "a word is cut", kind: "wording", fix: { title: "", say: "", steps: [{ caption: "W jednym iskra, w drugim gorące powietrze", params: {}, compare: { params: {}, name: "", other: "" } }] } }]);
	assert.deepEqual([blank.now.steps[0]!.caption, blank.now.steps[0]!.compare?.other], ["W jednym iskra, w drugim gorące powietrze", "benzyna"]);
});
test("a picture that cannot be made as it is written is not made at all, and the words are judged by themselves", async () => {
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
		const wrong = { ...lower, fix: { title: "Nowy tytuł", steps: [{ caption: "Tu zostaje sześć", ...change }] } }, { now, draft, logged } = await planned([answer()], [wrong]);
		assert.deepEqual([now.steps[0]!.params, now.steps[0]!.compare], [draft.plan.steps[0]!.params, draft.plan.steps[0]!.compare], what);
		assert.ok(!JSON.stringify(now).includes("sześć") && now.title !== "Nowy tytuł", what); // written for a picture that did not come, and nobody read them beside this one
		assert.equal(now.say, say, what);
		assert.match(logged.join(), /a part of the correction was not made/, what);
		// Read beside the picture that stays, and found right, they stand.
		const read = await planned([answer()], [wrong, { wrong: "" }]);
		assert.deepEqual([read.now.title, read.now.steps[0]!.caption, read.now.steps[0]!.params], ["Nowy tytuł", "Tu zostaje sześć", draft.plan.steps[0]!.params], what);
	}
	// Read, and fault found with something else: nobody has said that those words fit the picture that stayed.
	const other = await planned([answer()], [{ ...lower, fix: { say: "Zapala je gorące powietrze. S to sprężanie.", steps: [{ params: { stages: ["ssanie", "S", "zapłon"] } }] } }, { wrong: "another word is cut", kind: "found", fix: { steps: [{ params: { stages: ["ssanie", "S", "zapłon"] } }] } }]);
	assert.equal(other.now.say, say);
	// The other side keeps its own words when only its numbers are written, and parameters beside "params" are taken as such.
	const made = fitted({ left: [100, 6, 6], compare: { params: { left: [100, 10, 10] } } }, checkPlan(answer(), shelf, undefined, { text: "x", lang: "pl" }).plan!.steps[0]!, chain);
	assert.deepEqual("change" in made && made.change, { params: { left: [100, 6, 6] }, compare: { params: { changes: engines.compare!.params.changes, left: [100, 10, 10] }, name: "diesel", other: "benzyna" } });
	assert.ok(isBlank({ params: {}, name: "", other: "" }) && !isBlank({ params: { a: 0 } }));
});
test("each part of a correction is judged alone: a refused label takes no good title with it", () => {
	const names = ["siostra wpłaca", "ty wpłacasz"], r = readingOf([{ box: "bars", params: { names, values: [60, 180], unit: "min. kąta" }, caption: "Trzy razy tyle" }], { text: "siostra wpłaca do 35 roku życia, a ja od 35" });
	const made = (step: object, more: object = {}) => parts(r, { title: "Wcześniejszy start wygrywa", ...more, steps: [step] });
	// The same verb in another tense is the same thing; a thing that is gone is gone.
	const past = made({ params: { names: ["siostra wpłaciła", "ty wpłacisz"] } });
	assert.deepEqual([past.refused, past.fix.steps[0]!.params, past.picture], [[], { names: ["siostra wpłaciła", "ty wpłacisz"] }, true]);
	const gone = made({ params: { names: ["brat wpłacił", "ty wpłacisz"] }, caption: "Kto pierwszy, ten lepszy" });
	assert.match(gone.refused.join(), /would lose siostr/);
	assert.deepEqual([gone.fix.title, gone.fix.steps, gone.picture], ["Wcześniejszy start wygrywa", [{ caption: "Kto pierwszy, ten lepszy" }], false]);
	const sign = made({ params: { names: ["siostra W", "ty wpłacasz"] } });
	assert.deepEqual([sign.fix.title, sign.fix.steps], ["Wcześniejszy start wygrywa", [{}]]);
	// An excuse, or another language, takes only itself away.
	const excuse = made({}, { say: "Tego obraz nie pokazuje." });
	assert.deepEqual([excuse.fix.title, excuse.fix.say], ["Wcześniejszy start wygrywa", ""]);
	// A call to look is no answer, so it takes the place of none; behind an answer it is welcome.
	for (const pointing of ["Popatrz na dwie strony.", "Spójrz na linie. Porównaj ich końce.", "Look at both lines."]) assert.equal(made({}, { say: pointing }).fix.say, "", pointing);
	assert.equal(made({}, { say: "Wcześniejszy start daje więcej lat zysku. Popatrz na końce linii." }).fix.say, "Wcześniejszy start daje więcej lat zysku. Popatrz na końce linii.");
	// A unit takes no note with it, and a shorter one may not name another thing.
	for (const unit of ["min/60 km", "kąta", "minut", "kąta na 60 km"]) assert.deepEqual([made({ params: { unit } }).fix.steps, made({ params: { unit } }).refused.length], [[{}], 1], unit);
	assert.ok(spoilsUnit("min", "min/60 km") && spoilsUnit("arc min", "min") && !spoilsUnit("%", "% klientów") && !spoilsUnit("tysięcy", "tys. zł") && !spoilsUnit("", "zł/m2"));
	assert.deepEqual(made({ params: { unit: "stopnie", values: [0.5, 0.6] } }).fix.steps[0]!.params, { unit: "stopnie", values: [0.5, 0.6] }); // other amounts have a unit of their own
	assert.match(SIGHT_SYSTEM, /What holds for the whole picture .* goes into the title or the caption, never into a unit/);
});
test("invented amounts may always leave the words of a sketch", async () => {
	const first = answer([{ box: "bars", params: { names: ["studenci", "emeryci"], values: [15, 40], unit: "zł", sketch: true }, caption: "Studenci przy 15 zł, emeryci przy 40 zł" }], { say: "Razem to 2500 zł. Każdy ma swoją cenę." });
	const { now, read } = await planned([first], [{ wrong: "The amounts are nobody's.", kind: "not there", fix: { say: "Każdy ma swoją cenę.", steps: [{ caption: "Studenci wcześniej, emeryci później" }] } }]);
	assert.match(SIGHT_SYSTEM, /no amount that neither they nor the lesson gave, and it stays a sketch/);
	assert.deepEqual([now.say, now.steps[0]!.caption, read.length], ["Każdy ma swoją cenę.", "Studenci wcześniej, emeryci później", 1]);
});

// ---------------------------------------------------------------- a word that is cut
const cutting = (view: string) => async (steps: PlanStep[]) => (await facts()(steps)).map((one) => ({ ...one, cuts: [`cut in the picture (${view}): stages[2] "sprężanie" shows "spręż…"; at most 6 characters there`] }));
const single = { box: "process_steps", params: engines.params, caption: "Samo gorące powietrze zapala" }, cutWord = (stages: string[], more: object = {}) => ({ wrong: "a word is cut", kind: "found", fix: { ...more, steps: [{ params: { stages } }] } });
test("a cut word never gives way to a letter or a cut-off word", async () => {
	for (const stages of [["ssanie", "S", "zapłon"], ["ssanie", "s", "zapłon"], ["ssanie", "spr", "zapłon"], ["ssanie", "sprę.", "zapłon"], ["ssanie", "S2", "zapłon"]]) {
		const { draft, now, logged } = await planned([answer([single])], [cutWord(stages)], { facts: cutting("compact view") });
		assert.deepEqual([now.steps, now.say, now.fit], [draft.plan.steps, say, "exact"], stages[1]); // nothing was wrong with the picture
		assert.match(logged.join(), /in place of a word says nothing/);
	}
	const gone = (now: string, was = "sprężanie powietrza", asked = "") => shrunkToSign(asked, [was], [now]);
	for (const fine of ["ścisk", "ścisk w tłoku", "5 g pary", "80 km/h", "z tłoka", "sprężenie", "ruch ku górze"]) assert.equal(gone(fine), undefined, fine);
	assert.equal(shrunkToSign("", ["kula czarna", "kula biała"], ["C", "B"]), "c");
	assert.equal(gone("G", "wersja gładka"), "g");
	assert.equal(gone("G", "wersja gładka", "groszek GG albo Gp, gdzie G to gładki"), undefined); // their own letters
	assert.equal(gone("tys. zł", "tysięcy złotych"), undefined);
	assert.match(CHECK_SYSTEM, /shorter whole word that means the same, never to a letter/);
	assert.match(checkPrompt({ ...readingOf([single]), rows: await cutting("compact view")(readingOf([single]).plan.steps) }), /at most 6 characters there\. A shorter whole word that means the same, or leave it/);
});
test("a shorter word goes into the narrow picture when only that one cuts the long one", async () => {
	const shorter = cutWord(["ssanie", "ścisk", "zapłon"]);
	const narrow = (await planned([answer([single])], [shorter], { facts: cutting("compact view") })).now.steps[0]!;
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
test("when the rounds run out the first plan stands, without the sentence that was copied as untrue and nothing else", async () => {
	const untrue = { ...faster(7), denied: ["Ziemia odlatuje w dal"] };
	for (const last of ["down", "no idea", { sentence: "Prędkość 9 to za dużo." }]) {
		const { now, read } = await planned([orbit], [untrue, faster(9), last]);
		// Nobody else's sentence stands in its place: what a box says of itself knows nothing of this picture.
		assert.deepEqual([now.steps[0]!.params.speed, now.say, now.title, now.steps[0]!.caption, now.fit], [5, "Spada cały czas, tylko obok. Prędkość 5 trzyma ją na torze.", "Dlaczego nie spada", "", "stretch"]);
		assert.match(read[2]!.prompt, /speed = 9[\s\S]*ANSWER THIS ONLY:\nThe picture has just become another one/);
	}
	// One question about the last numbers is enough to let them stand.
	const good = await planned([orbit], [faster(7), { ...faster(9), fix: { say: "Spada cały czas, tylko obok.", steps: [{ params: { speed: 9 }, caption: "Ziemia krąży" }] } }, { sentence: "NO" }]);
	assert.deepEqual([good.now.steps[0]!.params.speed, good.now.steps[0]!.caption, good.read.length], [9, "Ziemia krąży", 3]);
	// A reader that is gone after it asked for other numbers: nobody has looked at them.
	const gone = await planned([orbit], [faster(7), "down"]);
	assert.equal(gone.now.steps[0]!.params.speed, 5);
});
test("a caption goes only when the caption itself is untrue", async () => {
	// A complaint about the names, whose repair cannot be made: the caption and the fit are as they were.
	const label = await planned([ratio], [{ wrong: "names differ only by a number", kind: "found", fix: { steps: [{ params: { names: ["D", "B"] } }] } }]);
	assert.equal(label.after, undefined);
	const vague = { wrong: "it is the other way round", kind: "opposite", fix: { steps: [{ params: { speed: 7 } }] } };
	const which = await planned([orbit], [vague, "down", { sentence: "Prędkość 5 trzyma ją na torze." }]);
	assert.match(which.read[2]!.prompt, /You noted: "it is the other way round"\. Which sentence/);
	assert.deepEqual([which.now.say, which.now.steps[0]!.caption], ["Spada cały czas, tylko obok.", "Ziemia odlatuje w dal"]);
	// Nobody can say which: they all stay, and it is no longer called exact.
	const none = await planned([orbit], [vague, "down", { sentence: "NO" }]);
	assert.deepEqual([none.now.say, none.now.steps[0]!.caption, none.now.fit], [none.draft.plan.say, "Ziemia odlatuje w dal", "stretch"]);
	const plan = readingOf([engines], {}, { title: "Diesel ma iskrę" }).plan, denied = (...said: string[]) => deniedIn(plan, said);
	assert.deepEqual(denied("Diesel ma iskrę"), { title: true, say: [], captions: [], looks: [] });
	assert.deepEqual(denied("Świece żarowe pomagają tylko przy rozruchu"), { title: false, say: [sentences(say)[1]], captions: [], looks: [] });
	assert.deepEqual(denied('Caption: "W jednym iskra, w drugim samo gorące powietrze"'.slice(9)), { title: false, say: [], captions: [0], looks: [] });
	assert.equal(denied("Zupełnie inne zdanie o czym innym."), undefined);
	// Where the engine tells what this very picture shows, with what is switched on in it, that stands in the empty place.
	const says = await planned([orbit], [{ wrong: "x", kind: "opposite", denied: ["Ziemia odlatuje w dal"] }], { facts: async (steps) => (await facts()(steps)).map((one) => ({ ...one, says: both("goes round", "Ziemia krąży z prędkością 5") })) });
	assert.equal(says.now.steps[0]!.caption, "Ziemia krąży z prędkością 5");
	// All of it untrue, and nothing better written: that is said, in place of an answer.
	const all = await planned([orbit], [{ wrong: "none of it", kind: "opposite", denied: sentences(String(orbit.say)) }]);
	assert.match(all.now.say, /nie zgadzało się z nim, więc zniknęło/);
	// A sentence that was written anew is not taken for the untrue one, however like it.
	const anew = await planned([orbit], [{ wrong: "x", kind: "opposite", denied: ["Prędkość 5 trzyma ją na torze."], fix: { say: "Spada cały czas, tylko obok. Prędkość 5 ledwie trzyma ją na torze." } }]);
	assert.deepEqual([anew.now.say, anew.now.fit], ["Spada cały czas, tylko obok. Prędkość 5 ledwie trzyma ją na torze.", "exact"]);
});
test("a caption that nobody wrote is asked for, and not filled with the box's own line", async () => {
	const { draft, read, now } = await planned([answer([{ ...engines, caption: "" }])], [{ wrong: "the caption is empty", kind: "found", fix: { steps: [{ caption: "Samo gorące powietrze zapala" }] } }]);
	assert.equal(draft.plan.steps[0]!.caption, "");
	assert.match(read[0]!.prompt, /THE PROGRAM FOUND:\n- steps\[0\]\.caption is empty: write what to watch for/);
	assert.equal(now.steps[0]!.caption, "Samo gorące powietrze zapala");
});

const ratio = answer([{ box: "bars", params: { names: ["diesel", "benzyna"], values: [18, 10], unit: "razy" }, caption: "Diesel ściska mocniej" }]);
const opposite = (fix: object) => ({ wrong: "podpis mówi co innego niż obraz", kind: "opposite", fix });
test("another word in the picture is another picture: somebody looks at it again, or it is not made", async () => {
	const cases: [string, object, object][] = [
		["the two sides with each other's names", answer(), { compare: { params: {}, name: "benzyna", other: "diesel" } }],
		["bars with each other's names", ratio, { params: { names: ["benzyna", "diesel"] } }],
		["what happens on one side given to the other", answer(), { params: { changes: engines.compare!.params.changes }, compare: { params: { changes: engines.params.changes }, name: "diesel", other: "benzyna" } }],
		["another number in a label", ratio, { params: { names: ["diesel z 300", "benzyna"] } }],
	];
	for (const [what, plan, step] of cases) {
		const bad = await planned([plan], [opposite({ steps: [step] }), "down"]);
		assert.deepEqual([bad.now.steps[0]!.params, bad.now.steps[0]!.compare], [bad.draft.plan.steps[0]!.params, bad.draft.plan.steps[0]!.compare], what);
		const good = await planned([plan], [opposite({ steps: [step] }), { wrong: "" }]);
		assert.notDeepEqual([good.now.steps[0]!.params, good.now.steps[0]!.compare], [good.draft.plan.steps[0]!.params, good.draft.plan.steps[0]!.compare], what);
	}
	const words = [opposite({ steps: [{ params: { names: ["silnik diesla", "silnik benzynowy"] } }] })];
	assert.deepEqual((await planned([ratio], words)).now.steps[0]!.params.names, ["diesel", "benzyna"]);
	assert.deepEqual((await planned([ratio], [...words, { wrong: "" }])).now.steps[0]!.params.names, ["silnik diesla", "silnik benzynowy"]);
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
	const kept = parts(readingOf([{ box: "bars", params: { names: ["a"], values: [1], unit: "" }, caption: "x" }]), { steps: [{ params: { unit: "%", names: ["brak"], title: "unchanged" } }] });
	assert.deepEqual(kept.fix.steps[0]!.params, { unit: "%", names: ["brak"] });
	const asked = await planned([answer()], [{ told: { "świece": "DENIED" }, wrong: "" }, { sentence: "unchanged" }]);
	assert.equal(asked.now.say, say);
});
test("new words bring no number that nobody has read", async () => {
	const more = opposite({ say: "Diesel ściska 90 razy.", steps: [{ caption: "Diesel ściska 90 razy" }] });
	for (const last of ["down", { wrong: "90 is not so", kind: "opposite", denied: ["Diesel ściska 90 razy."] }]) assert.ok(!JSON.stringify((await planned([ratio], [more, last])).now).includes("90"));
	assert.match((await planned([ratio], [more, { wrong: "" }])).now.say, /90/);
	assert.equal((await planned([ratio], [opposite({ steps: [{ caption: "Diesel ściska 18 razy" }] })])).read.length, 1); // the picture has it
});
test("a plan made anew does not lose a side they named", async () => {
	const { now, logged } = await planned([answer(), answer([{ ...engines, compare: undefined }])], [{ wrong: "the wrong picture", kind: "opposite", other: "one engine" }, { sentence: "NO" }]);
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
	const kinds = ["picture", "opposite", "not there", "question", "lost", "language", "no answer", "denies them", "found", "wording", "", "other"];
	const sentence = () => ({ sentence: pick(["NO", "NO", "", ...sentences(say), "Dwa cylindry", "Zupełnie inne zdanie o czym innym.", "Tego obraz nie pokazuje."]) });
	const verdict = () => ({ halves: pick([undefined, undefined, undefined, { a: "falls; FALSE" }, { a: "stays, REAL" }]), thing: pick([undefined, undefined, "tłok: NAMED", "tłok: DRAWN"]), order: pick([undefined, "a piston rises in a cylinder"]), told: pick([undefined, { iskra: "LEFT OUT" }, { iskra: "DENIED" }]), where: pick([undefined, { powietrze: "NOWHERE" }]), reason: pick([undefined, "proves the OPPOSITE"]), ends: pick([undefined, undefined, { objętość: "stays, OTHER" }]), denied: pick([undefined, [], [], [pick(sentences(say))], ["Dwa cylindry"], [engines.caption], ["Zupełnie inne zdanie"], "Tu jest iskra", [7]]), wrong: pick(["", "the numbers deny it", "podpis mówi co innego", "SAY says it is a spark", "both sides are the same"]), kind: pick(kinds),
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
		const made = readers(seed * 10 + which), { draft, after, now, read } = await planned([first, ...others], (r) => made.say(r.system === LOOK_SYSTEM), change, stronger, seed % 2 === 0);
		const tell = () => `seed ${seed}, plan ${which}\n${read.map(({ system, said }) => `${system === LOOK_SYSTEM ? "LOOK" : "READ"} ${said}`).join("\n")}\nNOW ${JSON.stringify(now)}`, start = draft.plan;
		if (after) changed++; else kept++;
		// Something is always said, and it is no excuse.
		assert.ok(now.title.trim() && now.say.trim() && now.steps.length && !disclaims(now.say), tell());
		// A caption is missing only where nobody wrote one, or somebody copied it as untrue. No sentence of a box stands in for it.
		for (const [i, step] of now.steps.entries()) if (!step.caption.trim() && start.steps[i]?.caption) assert.ok(read.some(({ said }) => /"denied":(?:"|\[[^\]])|"sentence"/.test(said)), tell());
		assert.ok(!/Jedna rzecz przechodzi|Ile czego jest|Prędkość decyduje/.test(JSON.stringify(now)), tell());
		// Other numbers than those of the first plan were seen by a reader that answered something.
		const heard = read.filter(({ system, said }) => (system === LOOK_SYSTEM ? /NO/.test(said) : !!verdictOf(said))).map(({ prompt }) => prompt);
		if (JSON.stringify(drawn(now)) !== JSON.stringify(drawn(start)) && !(stronger && now.steps[0]!.box === "orbit" && now.steps[0]!.params.speed === 7)) // that one is no repair
			assert.ok(heard.some((prompt) => now.steps.every((step) => Object.entries(step.params).every(([name, value]) => typeof (value as unknown[])[0] === "string" || typeof value === "string" || prompt.includes(`${name} = ${JSON.stringify(value)}`)) && Object.entries(step.compare?.params ?? {}).every(([name, value]) => prompt.includes(`${name} = ${JSON.stringify(value)}`)))), `numbers that nobody read: ${tell()}`);
		// With eyes, whoever let another picture stand was shown that very picture.
		if (seed % 2 === 0 && !stronger && JSON.stringify(now.steps.map(sheetOf)) !== JSON.stringify(start.steps.map(sheetOf))) assert.ok(read.some(({ images, said }) => images?.length === now.steps.length && images.every((sheet, i) => sheet === sheetOf({ ...now.steps[i]!, params: { ...now.steps[i]!.params } })) && (verdictOf(said) || /NO/.test(said))), `nobody saw it: ${tell()}`);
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
		if (!read.some(({ said }) => verdictOf(said))) assert.ok(stronger ? now.steps[0]!.box === "orbit" : after === undefined || (which === 3 && JSON.stringify({ ...now, fit: "exact" }) === JSON.stringify(start)), tell());
		// The answer goes only when somebody has found fault with the words.
		const complained = read.some(({ said, system }) => { const v = verdictOf(said); return system === LOOK_SYSTEM || (v && (!v.ok || v.notes.length)); });
		if (!complained) assert.equal(now.say, start.say, tell());
		// If the corrected picture cannot be drawn there is something whole to go back to.
		if (after) assert.ok(after.first && after.first.say.trim() && after.first.steps.every((step, i) => JSON.stringify(step.params) === JSON.stringify(start.steps[i]!.params)), tell());
	}
	assert.ok(changed > SEEDS / 4 && kept > SEEDS / 4, `${changed} changed, ${kept} kept`); // both ways were walked
});

// ---------------------------------------------------------------- what is measured
test("bars that say nowhere what they measure are pointed out; what is only a matter of taste is not", () => {
	const look = (params: object, caption = "Skąd była woda", asked = "x") => found(readingOf([{ box: "bars", params, caption }], { text: asked }, { say: "Tak." })).look.join("\n");
	assert.match(look({ names: ["a", "b"], values: [3, 2] }), /nothing in the picture says what the bars measure/);
	// A name with a number beside its noun is a name; a caption is judged by whoever reads it.
	for (const names of [["kremówka 30%", "kremówka 36%"], ["Southwark", "Lambeth"], ["1 2 3 4", "3 9 14 20"]]) assert.equal(look({ names, values: [30, 36], unit: "% tłuszczu" }, "Jeden słupek jest dłuższy"), "", names[0]);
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
	assert.match(prompt, /The pictures stand on one board: the same quantity has the same value in each/);
	assert.match(SIGHT_SYSTEM, /Where two pictures have the same quantity, they agree at the marked places and at their ends/);
	assert.ok(!checkPrompt(r).includes("WHERE ITS LINES END")); // no lines, no question
	assert.match(CHECK_SYSTEM, /"ends": .*SAME or OTHER/);
});
test("the reader sees the finished picture first, and one that takes no pictures reads the words", async () => {
	const seen = await planned([answer([engines, { box: "orbit", params: { speed: 5, name: "Ziemia" }, caption: "Krąży" }])], [{ sees: "a chain", wrong: "" }], {}, false, true);
	assert.deepEqual([seen.read.length, seen.read[0]!.system === SIGHT_SYSTEM, seen.read[0]!.images], [1, true, seen.draft.plan.steps.map(sheetOf)]);
	assert.match(seen.read[0]!.prompt, /WORDS IN IT[\s\S]*COMPUTED FROM IT/); // the numbers go along
	const blind = await planned([answer()], [{ wrong: "" }]);
	assert.deepEqual([blind.read[0]!.system === CHECK_SYSTEM, blind.read[0]!.images], [true, undefined]);
	// What the box warns of is heard by whoever looks, and that one has the last word; unseen it is no longer called exact.
	const warned = { facts: async (steps: PlanStep[]) => (await facts()(steps)).map((one) => ({ ...one, warnings: ["names say only numbers"] })) };
	assert.deepEqual([(await planned([answer()], [{ wrong: "" }], warned, false, true)).now.fit, (await planned([answer()], [{ wrong: "" }], warned)).now.fit], ["exact", "stretch"]);
	// No film in time: the words are read, and the board does not fail.
	const none = await planned([answer()], [{ wrong: "" }], { sheets: async () => { throw new Error("busy"); } }, false, true);
	assert.deepEqual([none.read[0]!.system === CHECK_SYSTEM, none.after], [true, undefined]);
	// What is seen and wrong changes the picture, and the new one is looked at.
	const lower2 = await planned([orbit], [{ sees: "it flies away", wrong: "the words say it circles, and it flies away", kind: "picture", fix: { steps: [{ params: { speed: 7 }, caption: "Ziemia krąży" }] } }, { sees: "it circles", wrong: "" }], {}, false, true);
	assert.deepEqual([lower2.now.steps[0]!.params.speed, lower2.read[1]!.images], [7, [sheetOf(lower2.now.steps[0]!)]]);
	assert.match(SIGHT_SYSTEM, /holds, pushes, catches or carries something touches it/);
	assert.match(SIGHT_SYSTEM, /"sees": "one line, from the images alone/);
});

// ---------------------------------------------------------------- borrowed boxes, things that are only named, corrections that were not made
test("a box of which a part is nothing in their world, by the planner's own account, is not drawn", async () => {
	const borrowed = { box: "orbit", means: { planet: "your bag", pull: "NONE" }, params: { speed: 5, name: "torba" }, caption: "Torba krąży" }, whole = { ...borrowed, means: { planet: "your bag", pull: "the strap in your hand" } };
	const { asked, draft } = await planned([answer([borrowed]), answer([engines])], [{ wrong: "" }]);
	assert.match(asked[1]!.prompt, /orbit draws "pull" in any case, and by "means" that is nothing here/);
	assert.equal(draft.plan.steps[0]!.box, "process_steps");
	assert.equal((await planned([answer([whole])], [{ wrong: "" }])).asked.length, 1);
	assert.equal((await planned([answer([{ ...borrowed, means: { planet: "nothing but a bag" } }])], [{ wrong: "" }])).asked.length, 1); // a word of theirs is no verdict
});
test("the reader says for each half what happens to their own thing; what is not so in life goes, although all was called well", async () => {
	const halves = { "z iskrą": "the fuel burns, REAL", "bez iskry": "the piston falls to the floor; FALSE, it stays in its cylinder" };
	const { asked, now, read } = await planned([answer([{ box: "orbit", params: { speed: 5, name: "tłok" }, caption: "Tłok krąży" }]), answer([engines])], [{ halves, wrong: "" }, { wrong: "" }], {}, false, true);
	assert.match(asked[1]!.prompt, /bez iskry: the piston falls to the floor[\s\S]*Show instead: another box, each moving part, side and ending of which is true/);
	assert.deepEqual([now.steps[0]!.box, read.length], ["process_steps", 2]);
	// Another picture never came: this one is no longer called exact.
	assert.equal((await planned([orbit, {}], [{ halves, wrong: "" }])).now.fit, "stretch");
	assert.equal((await planned([orbit], [{ halves: { a: "it circles, REAL", b: "REAL; a story of FALSE turns" }, wrong: "" }])).after, undefined);
	for (const system of [SIGHT_SYSTEM, CHECK_SYSTEM]) assert.match(system, /"halves": \{"each picture, and each side of a comparison, by its name"/);
});
test("a picture in which the thing they asked to see is only named is no exact one, and a drawing of it is ordered", async () => {
	const order = "A cylinder cut open: the piston rises, the air glows, the fuel lights. To drag: how far it is squeezed.", thing = "the inside of the engine: NAMED";
	const { now, asked } = await planned([ratio], [{ thing, order, wrong: "" }]);
	assert.deepEqual([now.fit, now.missing, now.say, now.steps[0]!.params.values, asked.length], ["stretch", order, say, [18, 10], 1]);
	// Also when the words were mended on the way; without an order, what should be seen is the order.
	const mended = await planned([ratio], [{ thing, wrong: "a slip", kind: "wording", fix: { steps: [{ caption: "Diesel ściska mocniej niż benzyna" }] } }]);
	assert.deepEqual([mended.now.fit, mended.now.missing, mended.now.steps[0]!.caption], ["stretch", "x", "Diesel ściska mocniej niż benzyna"]);
	// Drawn, or nothing to draw, or only bars again: it stays exact.
	for (const more of [{ thing: "the engine: DRAWN", order }, { thing: "amounts: NONE", order }, { thing, order: "Two bars with the numbers side by side." }]) assert.equal((await planned([ratio], [{ ...more, wrong: "" }])).after, undefined, JSON.stringify(more));
	assert.match(SIGHT_SYSTEM, /"thing": "what they want to see, or whose working they ask about/);
});
const pills = answer([{ box: "bars", params: { names: ["tabletka"], values: [50], unit: "mg" }, caption: "Tyle co dzień" }], { say: "Pominięta tabletka to jedna dziesiąta zapasu." }), missed = { text: "a jak zapomnę jednej tabletki" };
test("a name is lost only when the whole board has lost it, and a refused correction goes back once with the reason", async () => {
	const label = { wrong: "one pill is not 50 a day", kind: "found", fix: { steps: [{ params: { names: ["średnio na dzień"] } }] } };
	const stands = await planned([pills], [label, { wrong: "" }], missed);
	assert.deepEqual([stands.now.steps[0]!.params.names, stands.read.length], [["średnio na dzień"], 2]);
	// Nowhere else: the reason goes back, and the second form can stand.
	const alone = { ...pills, say: "Pominięta to jedna dziesiąta zapasu." }, better = { ...label, fix: { steps: [{ params: { names: ["tabletka, średnio"] } }] } };
	const { now, read } = await planned([alone], [label, better, { wrong: "" }], missed);
	assert.match(read[1]!.prompt, /YOU ANSWERED:\n[\s\S]*THIS OF IT WAS NOT MADE:\n- steps\[0\]: it would lose tabletk/);
	assert.deepEqual([now.steps[0]!.params.names, read.length], [["tabletka, średnio"], 3]);
	// Once: written the same again, or not at all, the picture stays.
	for (const last of [label, "down", { wrong: "" }]) { const kept = await planned([alone], [label, last], missed); assert.deepEqual([kept.now.steps[0]!.params.names, kept.read.length], [["tabletka"], 2]); }
});
test("a correction that nobody can see is no correction: the reader hears it and says it where it is seen", async () => {
	const unit = { wrong: "nothing says what the bar measures", kind: "found", fix: { steps: [{ params: { unit: "zawartość" } }] } }, alike = async (one: PlanStep, other: PlanStep) => JSON.stringify({ ...one.params, unit: 0 }) === JSON.stringify({ ...other.params, unit: 0 });
	const said = { ...unit, fix: { steps: [{ caption: "Słupek to zawartość leku" }] } }, { now, read } = await planned([pills], [unit, said], { ...missed, alike });
	assert.match(read[1]!.prompt, /NOT MADE:\n- steps\[0\]\.params \{"unit":"zawartość"\}: the drawing is the same with it and without it/);
	assert.deepEqual([now.steps[0]!.caption, now.steps[0]!.params.unit, read.length], ["Słupek to zawartość leku", "mg", 2]);
	// One that can be seen is made as ever.
	assert.equal((await planned([pills], [{ ...unit, fix: { steps: [{ params: { values: [60] } }] } }, { wrong: "" }], { ...missed, alike })).read.length, 2);
	assert.deepEqual((await planned([pills], [unit, "down"], { ...missed, alike })).now.steps[0]!.params.unit, "mg");
});
test("a side that is named by its place is told: in the narrow view it stands elsewhere", () => {
	assert.match(found(readingOf([{ ...engines, caption: "Po prawej jest iskra" }])).look.join(), /"Po prawej jest iskra" names a side by its place/);
	assert.ok(!found(readingOf([{ ...engines, compare: undefined, caption: "Po prawej jest iskra" }])).look.join().includes("by its place"));
	assert.ok(!found(readingOf([engines])).look.join().includes("by its place"));
	const alone = readingOf([{ ...engines, compare: undefined, caption: "Po prawej jest iskra" }]);
	assert.match(found({ ...alone, rows: alone.rows.map((one) => ({ ...one, turned: true })) }).look.join(), /by its place/); // the engine says that this one turns
});
