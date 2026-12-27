import assert from "node:assert/strict";
import test from "node:test";
import { CHECK_SYSTEM, LOOK_SYSTEM, checkPrompt, found, verdictOf, type Reading } from "../src/backend/board/check.ts";
import { heldAt, needsNoBox, typicalTry } from "../src/backend/board/plan-checks.ts";
import { boxLine, checkPlan, makePlan, type PlanRequest } from "../src/backend/board/planner.ts";
import { mendPolish, proportions } from "../src/backend/board/wording.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { FactRow, Manifest, Param, Params, PlanStep } from "../src/shared/types.ts";

/** What the program sees in a plan by itself, before the picture is drawn or beside it. */
const both = (en: string, pl = en) => ({ en, pl });
const num = (min: number, max: number, value: number): Param => ({ type: "number", min, max, step: 1, default: value, label: both("n") });
const int = (min: number, max: number, value: number): Param => ({ type: "int", min, max, step: 1, default: value, label: both("n") });
const word = (value: string, max = 40): Param => ({ type: "text", max, default: value, label: both("w") });
const texts: Param = { type: "list", item: "text", minItems: 1, maxItems: 8, max: 24, default: ["A"], label: both("Names") };
const numbers: Param = { type: "list", item: "number", minItems: 0, maxItems: 8, default: [], label: both("Values") };
const flag: Param = { type: "bool", default: false, label: both("flag") };
const box = (id: string, params: Record<string, Param>, more: Partial<Manifest> = {}): Manifest => ({ id, title: both(id), says: both(`${id}.`), good_for: [], shape: [], origin: "builtin", example: {}, params, ...more });
const curves = box("compare_curves", { first: word("0.5*x"), second: word("0.2*x"), x_min: num(-100, 100, 0), x_max: num(-100, 100, 5), x_label: word("time"), mark_x: numbers });
const bars = box("bars", { names: texts, values: { ...numbers, minItems: 1, default: [1] } as Param, unit: word("", 10), highlight: int(0, 8, 0), against: int(0, 8, 0), sketch: flag });
const network = box("network_spread", { links: num(1, 8, 4), draw: int(1, 20, 1) }, { facts: { reached: { label: both("how many it reached") }, rounds: { label: both("steps") }, died_out: { label: both("it died out") } } });
const stages = box("process_steps", { stages: { ...texts, minItems: 2 } as Param, changes: { ...texts, minItems: 2 } as Param });
const shelf = [curves, bars, network, stages];

const answer = (step: object, more: object = {}) => ({ see: "x", mode: "new", fit: "exact", missing: "", concept: "x", title: "Tytuł", say: "Tak to działa.", also: [], steps: [{ caption: "Patrz", params: {}, ...step }], ...more });
const read = (step: object, more: object = {}, lang: "pl" | "en" = "pl", board?: PlanRequest["board"]) => checkPlan(answer(step, more), shelf, board, { text: "x", lang });
const axis = (params: object, more: object = {}, step: object = {}) => read({ box: "compare_curves", params: { first: "15*x", second: "300", x_label: "sprzedane sztuki", ...params }, ...step }, more);
const amounts = (params: object, more: object = {}, step: object = {}) => read({ box: "bars", params: { names: ["rower", "auto"], values: [100, 400], unit: "zł", ...params }, ...step }, more);

type Asked = { prompt: string; system: string };
async function planned(answers: object[], reader: object[] = [], change: Partial<PlanRequest> = {}) {
	const asked: Asked[] = [], reading: Asked[] = [];
	const s = { log: { info() {}, warn() {} }, problem: (code: string) => new Error(code), models: { stronger: async () => false, ask: async (r: Asked) => {
		if (r.system === CHECK_SYSTEM || r.system === LOOK_SYSTEM) { reading.push(r); return JSON.stringify(reader[reading.length - 1] ?? { wrong: "" }); }
		asked.push(r);
		return JSON.stringify(answers[asked.length - 1] ?? answers.at(-1));
	} } };
	const draft = await makePlan(s as unknown as Services, { text: "pokaż mi to", about: "", board: undefined, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, lang: "pl", byTutor: false, signal: new AbortController().signal, ...change });
	return { draft, asked, reading };
}

test("an axis that is cut, or a mark outside of it, goes back before anything is drawn", async () => {
	assert.match(axis({ x_max: 1600 }).problems.join(), /x_max: 1600 is outside -100\.\.100; 100 is drawn\. Use a larger or smaller unit/);
	assert.match(axis({ x_max: 40, mark_x: [60] }).problems.join(), /60 is to be marked, but the axis runs from 0 to 40/);
	assert.match(axis({ x_max: 40 }, {}, { caption: "Przy 60 sztukach obie linie się spotykają" }).problems.join(), /speak of 60 sztukach, but the axis runs from 0 to 40/);
	for (const good of [axis({ x_max: 80, mark_x: [60] }, {}, { caption: "Przy 60 sztukach się spotykają" }), axis({ x_max: 40 }, { say: "Przy 60 sztukach byłoby już za dużo." }), axis({ x_max: 40 }, {}, { caption: "Zostaje 300 złotych, po 15 na godzinę" }), axis({ x_max: 40, x_label: "sztuki, tys." }, {}, { caption: "Przy 800 sztukach nic" })])
		assert.deepEqual(good.problems, []);
	// The planner hears it at once, and only the second plan is drawn.
	const { draft, asked } = await planned([answer({ box: "compare_curves", params: { first: "15*x", second: "12000", x_label: "sztuki", x_max: 1600 } }), answer({ box: "compare_curves", params: { first: "1.5*x", second: "12", x_label: "setki sztuk", x_max: 16, mark_x: [8] } })]);
	assert.equal(asked.length, 2);
	assert.match(asked[1]!.prompt, /IT CANNOT BE USED AS IT IS:\n- steps\[0\]\.params\.x_max: 1600 is outside/);
	assert.equal(draft.plan.steps[0]!.params.x_max, 16);
	// A number that nobody speaks of is worth no wait; one that the sentence names is.
	const network = (links: number, say: string) => read({ box: "network_spread", params: { links } }, { say });
	assert.deepEqual([network(12, "Dużo dróg.").problems, network(12, "Dużo dróg.").doubts.length], [[], 1]);
	assert.match(network(12, "Każdy ma 12 sąsiadów.").problems.join(), /links: 12 is outside 1\.\.8/);
	// The other side of a comparison is cut as quietly.
	assert.match(axis({ x_max: 50 }, {}, { compare: { params: { x_max: 900 }, name: "a", other: "b" } }).problems.join(), /compare\.params\.x_max: 900 is outside/);
	// What the learner had set before is no fault of a change that does not touch it.
	const old = { title: "x", concept: "x", steps: [{ box: "compare_curves", params: { first: "x", second: "3", x_min: 0, x_max: 5, x_label: "sztuki", mark_x: [7] }, caption: "" }] } as never;
	assert.deepEqual(read({ box: "compare_curves", params: { first: "2*x" } }, { mode: "change" }, "pl", old).problems, []);
	assert.match(read({ box: "compare_curves", params: { x_max: 6 } }, { mode: "change" }, "pl", old).problems.join(), /7 is to be marked/);
});

test("one chart twice with another bar ringed is drawn once, measured by the other bar", () => {
	const twice = amounts({ highlight: 2 }, {}, { compare: { params: { highlight: 1 }, name: "auto", other: "rower" } }), step = twice.plan!.steps[0]!;
	assert.deepEqual([step.compare, step.params.highlight, step.params.against], [undefined, 2, 1]);
	assert.deepEqual(twice.problems, []);
	assert.match(twice.doubts.join(), /is drawn once, without "compare"/);
	// The reader is not asked for the comparison again.
	assert.ok(!found({ ...reading(twice.plan!.steps), contrast: true, doubts: twice.doubts }).look.join().includes("nothing is compared"));
	assert.ok(amounts({}, {}, { compare: { params: { values: [100, 200] }, name: "a", other: "b" } }).plan!.steps[0]!.compare); // other amounts are another case
});

const reading = (steps: PlanStep[], more: Partial<Reading> = {}, say = "Tak to działa."): Reading => ({ text: "x", about: "", lang: "pl", plan: { title: "Tytuł", say, concept: "x", fit: "exact", steps }, manifests: steps.map((step) => shelf.find((m) => m.id === step.box)!), rows: steps.map((step) => ({ params: step.params, facts: {}, warnings: [] })), line: boxLine, contrast: false, remarks: [], doubts: [], ...more });
test("a part or a multiple in the words is told beside what the amounts are", () => {
	const names = ["Rower", "Pączek", "Obiad"], values = [90, 330, 700], say = (text: string) => proportions([text], names, values).flatMap(({ pairs }) => pairs);
	assert.deepEqual(say("rower to mniej niż ćwierć pączka"), ["Rower = 0.27 x Pączek"]);
	assert.deepEqual(say("obiad to trzy pączki"), ["Pączek = 0.47 x Obiad"]);
	for (const right of ["rower to trochę ponad ćwierć pączka", "obiad to ponad dwa pączki", "obiad to dwa razy tyle co pączek", "obiad i pączek razem", "dwa dni bez obiadu i pączka", "pół na pół: obiad i pączek", "half the time"]) assert.deepEqual(say(right), [], right);
	const steps = [{ box: "bars", params: { names, values, unit: "kcal/h" }, caption: "Patrz" }];
	const { look } = found(reading(steps, {}, "Obiad jest duży, a rower to mniej niż ćwierć pączka."));
	assert.match(look.join("\n"), /"a rower to mniej niż ćwierć pączka\." speaks of a part or a multiple\. In the picture Rower = 0\.27 x Pączek/);
	assert.match(look.join("\n"), /unit "kcal\/h" is written at every bar\. Is it true of each one: Rower, Pączek, Obiad\?/);
	assert.deepEqual(found(reading([{ box: "bars", params: { names, values, unit: "kcal" }, caption: "Patrz" }])).look, []);
});

test("a note is read beside its own stage, and two like parts that take turns are asked about", () => {
	const text = checkPrompt(reading([{ box: "process_steps", params: { stages: ["Drzwi otwarte", "Ludzie wchodzą", "Drzwi zamknięte"], changes: ["wieje", "robi się tłok"] }, caption: "" }]));
	assert.match(text, /STAND TOGETHER, so the second must be true of the first: Drzwi otwarte - wieje; Ludzie wchodzą - robi się tłok; Drzwi zamknięte - \(nothing\)/);
	assert.match(text, /"Drzwi otwarte" and "Drzwi zamknięte"\. If there are two such things that take turns/);
});

test("made-up amounts are drawn as a sketch when the words call them one", () => {
	const steps = amounts({}, {}, { caption: "Schemat: auto kosztuje więcej" }).plan!.steps;
	assert.equal(steps[0]!.params.sketch, true);
	assert.match(checkPrompt(reading(steps)), /DRAWN AS A SKETCH: .* none of these amounts/);
	assert.equal(amounts({}).plan!.steps[0]!.params.sketch, false);
	assert.equal(amounts({ sketch: false }, {}, { caption: "Schemat" }).plan!.steps[0]!.params.sketch, false);
});

test("no new box is asked for where bars or curves already stand", () => {
	const step = (id: string): PlanStep[] => [{ box: id, params: {}, caption: "" }];
	for (const wish of ["Two bars, each a sketch: the share who buy.", "A line chart of the price.", "The times stay in words: a row of them beside the bars."]) assert.ok(needsNoBox(wish, step("bars")), wish);
	for (const wish of ["A lock from the side: two gates and a boat.", "Barrels roll down a ramp.", "A curved mirror that gathers rays."]) assert.ok(!needsNoBox(wish, step("bars")), wish);
	assert.ok(!needsNoBox("Two bars", step("process_steps")));
	// It begins like a chart, or says that something stays in words, and yet something of the thing itself moves, rises or sits inside something.
	for (const wish of ["Two columns of water side by side: heat enters below, a warm blob rises and spreads.", "A graph beside a tank: ink spreads in the water. To drag: time.", "Bars for the pressure, and a cork inside the bottle neck.", "How the seed swells stays in words: a seed in the soil opens and a root pushes down."]) assert.ok(!needsNoBox(wish, step("bars")), wish);
	// That an amount rises is a chart again, and so is what the slider and the formula do.
	for (const wish of ["Two curves: one rises, the other falls. To drag: a ball that rolls.", "Bars for each month, the share falls as the count rises.", "Two bars growing. Rule: heat moves with the fourth power.", "Columns of numbers, the total climbs."]) assert.ok(needsNoBox(wish, step("bars")), wish);
	const plan = amounts({}, { fit: "stretch", missing: "Two bars, one shorter than the other." }).plan!;
	assert.deepEqual([plan.fit, plan.missing], ["exact", undefined]);
	assert.equal(amounts({}, { fit: "stretch", missing: "Coins that fall into two jars." }).plan!.missing, "Coins that fall into two jars.");
});

test("a unit is never cut inside a word", () => {
	assert.equal(amounts({ unit: "% kierowców" }).plan!.steps[0]!.params.unit, "%");
	assert.deepEqual(amounts({ unit: "% kierowców" }).problems, []);
	assert.match(amounts({ unit: "kierowcówiekierowców" }).problems.join(), /would break off in the middle of a word/);
});

test("slips of Polish that have one right form are put right by the program", () => {
	for (const [wrong, right] of [["zysk z sprzedaży", "zysk ze sprzedaży"], ["Z szkoły", "Ze szkoły"], ["w wtorek", "we wtorek"], ["po około dwóch lat", "po około dwóch latach"], ["po kilkunastu minut", "po kilkunastu minutach"], ["kawa z zbiornika", "kawa ze zbiornika"]] as const) assert.equal(mendPolish(wrong), right);
	for (const fine of ["kod z SMS-a", "zysk z siedzenia", "z szeregu", "w wodzie", "po pięciu latach", "około pięciu lat", "od dwóch lat", "w ciągu dwóch lat", "x^2 z y"]) assert.equal(mendPolish(fine), fine);
	const plan = amounts({ names: ["zysk z sprzedaży", "auto"] }, { say: "Zwróci się po trzech lat." }).plan!;
	assert.deepEqual([plan.steps[0]!.params.names, plan.say], [["zysk ze sprzedaży", "auto"], "Zwróci się po trzech latach."]);
	assert.equal(read({ box: "bars", params: { names: ["z sprzedaży"], values: [1] } }, {}, "en").plan!.steps[0]!.params.names![0 as never], "z sprzedaży");
});

// ---------------------------------------------------------------- chance
const reached = (draw: number, links: number) => (links < 3 ? [1, 1, 5, 1, 2, 1, 1, 9][draw % 8]! : 40 + draw);
const tries = async (_box: string, all: Params[]): Promise<FactRow[]> => all.map((params) => { const n = reached(Number(params.draw), Number(params.links)); return { params, facts: { reached: n, rounds: n > 1 ? 2 : 0, died_out: n < 10 }, warnings: [] }; });
const fire = (caption: string) => answer({ box: "network_spread", params: { links: 2 }, caption, compare: { params: { links: 5 }, name: "mało dróg", other: "dużo dróg" } });
test("a picture of chance opens with a usual try in which something happens, and the reader hears of the others", async () => {
	const { draft, asked, reading: seen } = await planned([fire("Zwykle gaśnie po kilku")], [], { tries });
	const draw = Number(draft.plan.steps[0]!.params.draw);
	assert.equal(reached(draw, 2), 2); // the first try would stand still; this one is the nearest that moves
	assert.equal(asked.length, 1);
	assert.equal(await draft.check(), undefined);
	assert.match(seen[0]!.prompt, /THIS IS ONE TRY OF MANY.*20 tries with the same numbers:\n- "mało dróg": how many it reached: in the middle 1, from 1 to 9; .*it died out: in 20 of 20\n- "dużo dróg": how many it reached: in the middle 50/);
	assert.equal((await planned([answer({ box: "network_spread", params: { links: 2, draw: 7 } })], [], { tries })).draft.plan.steps[0]!.params.draw, 7); // chosen on purpose
	assert.equal((await planned([fire("x")], [], { tries: async () => { throw new Error("busy"); } })).draft.plan.steps[0]!.params.draw, 1);
	// A box that knows itself what is usual: no other tries are asked for, so nothing waits, and the reader hears it all the same.
	let asked2 = 0;
	const knows = { ...network, facts: { ...network.facts, usually: { label: both("the usual number") } } }, own = await planned([fire("Zwykle gaśnie po kilku")], [], { boxes: [curves, bars, knows, stages], tries: async (...all) => { asked2++; return tries(...all); } });
	await own.draft.check();
	assert.deepEqual([asked2, own.draft.plan.steps[0]!.params.draw], [0, 1]);
	assert.match(own.reading[0]!.prompt, /THIS IS ONE TRY OF MANY/);
	const still = (value: number): FactRow => ({ params: {}, facts: { reached: value }, warnings: [] });
	assert.equal(typicalTry([[still(0), still(0)]]), 0); // nothing ever happens: any will do
});
test("one try is not made a rule: the reader is asked again when it takes the word usually away", async () => {
	const rule = { wrong: "it stays at the first", kind: "opposite", fix: { steps: [{ caption: "Gaśnie od razu" }] } }, usual = { sentence: "Zwykle gaśnie na pierwszym" };
	const { draft, reading: seen } = await planned([fire("Zwykle gaśnie po kilku")], [rule, usual], { tries });
	assert.equal((await draft.check())!.plan.steps[0]!.caption, "Zwykle gaśnie na pierwszym");
	assert.match(seen[1]!.prompt, /ANSWER THIS ONLY:\n"Gaśnie od razu" makes a rule out of one try; "Zwykle gaśnie po kilku" said "usually"/);
	const plain = await planned([answer({ box: "bars", params: { names: ["a"], values: [1] }, caption: "Zwykle tyle" })], [rule]);
	await plain.draft.check();
	assert.equal(plain.reading.length, 1); // nothing of chance in it
});

// ---------------------------------------------------------------- what they saw
test("what they saw and the words leave out is asked about once more, and then explained", async () => {
	const noise = { asked: "why", told: { "it squeaks": "LEFT OUT", "it is slow": "the belt slips" }, seen: "x", wrong: "" }, say = "Tak to działa. Dlatego też piszczy.";
	const first = answer({ box: "bars", params: { names: ["a"], values: [1] } });
	const { draft, asked, reading: seen } = await planned([first], [noise, { sentence: "Dlatego też piszczy." }]);
	assert.equal(seen.length, 0); // the first picture did not wait for any of it
	assert.equal((await draft.check())!.plan.say, say);
	assert.match(seen[1]!.prompt, /They told this, and SAY leaves it out: "it squeaks"/);
	assert.deepEqual([asked.length, seen.length], [1, 2]);
	assert.equal(seen[1]!.system, LOOK_SYSTEM); // one question, not the whole form again
	// Nothing to add: nothing changes, and nobody asks a third time.
	const calm = await planned([first], [noise, { sentence: "NO" }]);
	assert.equal(await calm.draft.check(), undefined);
	assert.equal(calm.reading.length, 2);
	assert.deepEqual(verdictOf(JSON.stringify(noise)), { ok: true, open: ["it squeaks"] });
	// What stands in the picture or beside it is dealt with: nobody is asked.
	const topic = await planned([answer({ box: "bars", params: { names: ["wielki wybuch"], values: [1] } })], [{ ...noise, told: { "Wielkiego wybuchu": "LEFT OUT" } }]);
	assert.deepEqual([await topic.draft.check(), topic.reading.length], [undefined, 1]);
	// What the words deny is said anew as a whole; an excuse is no answer.
	const denied = { ...noise, told: { "it squeaks": "DENIED" } }, anew = await planned([first], [denied, { sentence: "Pasek się ślizga i dlatego piszczy." }]);
	assert.equal((await anew.draft.check())!.plan.say, "Pasek się ślizga i dlatego piszczy.");
	assert.equal(await (await planned([first], [denied, { sentence: "Tego obraz nie pokazuje." }])).draft.check(), undefined);
	// The sentence goes before what sends the eye to the picture, and beside another correction it is not lost.
	const both2 = await planned([answer({ box: "bars", params: { names: ["a"], values: [1] } }, { say: "Pasek się zużył. Patrz na słupek." })], [{ ...noise, wrong: "odd word", kind: "language", fix: { title: "Pasek" } }, { sentence: "Dlatego też piszczy." }]);
	assert.deepEqual([(await both2.draft.check())!.plan].map((p) => [p.title, p.say])[0], ["Pasek", "Pasek się zużył. Dlatego też piszczy. Patrz na słupek."]);
	assert.deepEqual(verdictOf('{"told":{"x":"the belt"},"wrong":""}'), { ok: true });
	assert.match(CHECK_SYSTEM, /"told": \{"each thing they name, saw or felt/);
});
test("mending the grammar may not write something else", async () => {
	const first = answer({ box: "bars", params: { names: ["a"], values: [1] }, caption: "Trzy jest przed pięć" }, { say: "Płytki sklejają dziurę przez 5 minut." }), fix = (say: string) => ({ wrong: "grammar", kind: "wording", fix: { say, steps: [{ caption: "Słupek a jest najniższy" }] } });
	const good = (await (await planned([first], [fix("Płytki zaklejają dziurę przez 5 minut."), {}])).draft.check())!;
	assert.deepEqual([good.plan.say, good.plan.steps[0]!.caption], ["Płytki zaklejają dziurę przez 5 minut.", "Słupek a jest najniższy"]);
	for (const other of ["Płytki sklejają dziurę przez 9 minut.", "Organizm sam wie, co robić."]) assert.equal((await (await planned([first], [fix(other)])).draft.check())!.plan.say, "Płytki sklejają dziurę przez 5 minut.");
});

test("a loss and a multiple that are read off two places of the curves are no strange numbers", () => {
	const point = (name: string, first: number, last: number) => ({ name, first, middle: (first + last) / 2, last, highest: Math.max(first, last), highest_at: 0, lowest: Math.min(first, last), lowest_at: 5 });
	const step = { box: "compare_curves", params: { first: "x", second: "x", x_min: 0, x_max: 5 }, caption: "Patrz" }, rows = [{ params: step.params, facts: {}, warnings: [], course: [point("jeden", 100, 42), point("drugi", 80, 14)] }];
	assert.deepEqual(found(reading([step], { rows }, "Jeden traci 58, a na końcu stoi 3 razy wyżej, o 28 więcej.")).look, []);
	assert.match(found(reading([step], { rows }, "Jeden traci 91.")).look.join(), /does not show: 91/);
});

// ---------------------------------------------------------------- analogies
const bridge = box("analogy_bridge", { known: word("a"), new: word("b"), known_parts: { ...texts, minItems: 2, max: 40 } as Param, new_parts: { ...texts, minItems: 2, max: 40 } as Param, links: { ...texts, minItems: 0, max: 28 } as Param, break_at: int(0, 4, 0), breaks: word("it leaks here", 240) });
const likened = (params: object, caption = "x") => checkPlan(answer({ box: "analogy_bridge", params, caption }), [bridge], undefined, { text: "x", lang: "pl" });
const river = { known: "rzeka", new: "ruch na drodze", known_parts: ["szerokość koryta", "woda", "tama"], new_parts: ["liczba pasów", "auta", "wypadek"], links: ["ile zmieści naraz", "płynie", "zatrzymuje"] };
test("the pair that is greyed is the one of which the break speaks", () => {
	const at = (break_at: number, breaks: string) => likened({ ...river, break_at, breaks }).plan!.steps[0]!.params.break_at;
	assert.equal(at(1, "Tama nie puszcza nic, a wypadek zwykle zostawia jeden pas wolny."), 3);
	assert.equal(at(3, "Tama nie puszcza nic, a wypadek zwykle zostawia jeden pas wolny."), 3);
	assert.equal(at(2, "Kierowcy sami wybierają objazd."), 2); // the words do not tell: the reader is asked
	assert.equal(at(0, "Tama nie puszcza nic."), 0);
	const step = { box: "analogy_bridge", params: { ...river, break_at: 2, breaks: "Kierowcy sami wybierają objazd." }, caption: "x" };
	const asked = { text: "x", about: "", lang: "pl", plan: { title: "T", say: "S.", concept: "x", fit: "exact", steps: [step] }, manifests: [bridge], rows: [], line: boxLine, contrast: false, remarks: [], doubts: [] } as unknown as Reading;
	assert.match(found(asked).look.join(), /greyed as the pair that does NOT match: "woda" and "auta" \(płynie\)\. .*Kierowcy sami.*if none, to 0/);
	// The sentence is written before the number that points at it.
	assert.match(boxLine(bridge), /breaks[^;]*; break_at[^;]*$/);
});
test("two parts of one mechanism are no analogy: the plan goes back before anything is drawn", async () => {
	const gears = { known: "koło", new: "łańcuch", known_parts: ["ząb 1", "ząb 2", "ząb 3"], new_parts: ["ogniwo 1", "ogniwo 2", "ogniwo 3"], links: ["zaczep", "zaczep", "zaczep"], breaks: "x x" };
	assert.match(likened(gears).problems.join(), /analogy_bridge sets something they know well beside something new.*parts of one thing/);
	assert.deepEqual(likened({ ...river, breaks: "Tama nie puszcza nic." }).problems, []);
	assert.deepEqual(likened({ ...river, links: [], breaks: "Tama nie puszcza nic." }).problems, []);
	const { asked, draft } = await planned([answer({ box: "analogy_bridge", params: gears }), answer({ box: "bars", params: { names: ["a"], values: [1] } })], [], { boxes: [...shelf, bridge] });
	assert.deepEqual([asked.length, draft.plan.steps[0]!.box], [2, "bars"]);
});

test("a caption about an earlier stage holds the film there", () => {
	const text = (value: string): Param => ({ type: "text", max: 30, default: value, label: { en: "w", pl: "w" } }), list: Param = { type: "list", item: "text", minItems: 2, maxItems: 6, default: ["a", "b"], label: { en: "l", pl: "l" } };
	const steps: Manifest = { ...shelf[0]!, id: "process_steps", params: { stages: list, changes: list, end_name: text("end"), moment: { type: "int", min: 0, max: 6, step: 1, default: 6, label: { en: "Hold after stage", pl: "Zatrzymaj po etapie" } } } };
	const letter = { stages: ["wrzucenie listu", "opróżnienie skrzynki", "doręczenie"], changes: ["leży w skrzynce", "jedzie do sortowni", "trafia do rąk"], end_name: "przeczytany", moment: 6 };
	assert.equal(heldAt(steps, letter, "Po wrzuceniu listu nadal leży on na rogu ulicy"), 1);
	assert.equal(heldAt(steps, letter, "Po opróżnieniu skrzynki list wciąż jest w drodze"), 2);
	assert.equal(heldAt(steps, { ...letter, stages: ["wrzucenie listu", "opróżnienie skrzynki", "zamknięcie skrzynki"] }, "Po wrzuceniu listu nadal widać go w skrzynce"), 1); // the place is no later stage
	for (const caption of ["Po wrzuceniu listu ktoś go zabiera", "Po doręczeniu list nadal jest zaklejony", "Po wrzuceniu listu nadal czeka na doręczenie", "Nadal nic nie wiadomo", "Po wrzuceniu listu nadal nie jest przeczytany"]) assert.equal(heldAt(steps, letter, caption), undefined, caption);
	const { moment: _all, ...words } = letter, plan = (params: object, more: object = {}) => checkPlan({ mode: "new", fit: "exact", title: "List", say: "Leży.", steps: [{ box: "process_steps", params, caption: "Po wrzuceniu listu nadal leży on na rogu ulicy", ...more }] }, [steps], undefined, { text: "gdzie jest mój list", lang: "pl" }).plan!.steps[0]!.params.moment;
	assert.deepEqual([plan(words), plan({ ...words, moment: 3 }), plan(words, { compare: { params: { end_name: "zgubiony" }, name: "a", other: "b" } })], [1, 3, 6]); // what the plan says itself stays
});
