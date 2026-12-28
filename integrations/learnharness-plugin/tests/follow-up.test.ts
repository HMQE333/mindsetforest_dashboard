/** What the learner said before belongs to the picture on the board: its numbers, its crossing, its names. And who plans it. */
import assert from "node:assert/strict";
import test from "node:test";
import { CHECK_SYSTEM, checkPrompt, found, LOOK_SYSTEM, openNote, verdictOf, type Reading } from "../src/backend/board/check.ts";
import { boxLine, checkPlan, makePlan, userPrompt, type PlanRequest } from "../src/backend/board/planner.ts";
import { brokenProduct, numbersSaid } from "../src/backend/board/spoken-numbers.ts";
import { multiplesIn } from "../src/backend/board/what-if.ts";
import { wordsStay } from "../src/backend/board/swap.ts";
import { createServices, type Services } from "../src/backend/services/index.ts";
import type { FactRow, Manifest, Param, Params, PlanStep } from "../src/shared/types.ts";
import { boardHost, plan as answerOf } from "./board-kit.ts";
import { createHost } from "./fake-host.ts";

const both = (en: string, pl = en) => ({ en, pl });
const num = (min: number, max: number, value: number): Param => ({ type: "number", min, max, step: 1, default: value, label: both("n") });
const word = (value: string, max = 60): Param => ({ type: "text", max, default: value, label: both("w") });
const texts: Param = { type: "list", item: "text", minItems: 1, maxItems: 8, max: 30, default: ["A"], label: both("Names") };
const box = (id: string, params: Record<string, Param>, more: Partial<Manifest> = {}): Manifest => ({ id, title: both(id), says: both(`${id}.`), good_for: [], shape: [], origin: "builtin", example: {}, params, ...more });
const curves = box("compare_curves", { first: word("0.5*x"), second: word("0.2*x^2"), first_name: word("one"), second_name: word("two"), x_min: num(-1e5, 1e5, 0), x_max: num(-100, 1e5, 5), x_label: word("x"), sketch: { type: "bool", default: false, label: both("sketch") } }, { facts: { first_crossing: { label: both("where they are first equal") }, crossings: { label: both("how many times they are equal") } } });
const bars = box("bars", { names: texts, values: { type: "list", item: "number", minItems: 1, maxItems: 8, default: [1], label: both("Values") } });
const steps = box("process_steps", { stages: { ...texts, minItems: 2 } as Param });
const shelf = [curves, bars, steps];

/** "a*x" against "b + c*x", computed as the engine does. */
const lines = (params: Params): FactRow => {
	const of = (text: string) => { const m = /^(?:(\d+)\+)?(\d+)\*x$/.exec(text)!; return [Number(m[1] ?? 0), Number(m[2])] as const; };
	const [a0, a] = of(String(params.first)), [b0, b] = of(String(params.second)), x = (b0 - a0) / (a - b), inside = a !== b && x >= Number(params.x_min) && x <= Number(params.x_max);
	return { params, facts: { first_crossing: inside ? x : null, crossings: inside ? 1 : 0 }, warnings: [] };
};
const engine: Pick<PlanRequest, "facts" | "tries"> = { facts: async (all) => all.map(({ params }) => lines(params)), tries: async (_box, all) => all.map(lines) };

// A printer at 1200, 8 pages a day at 5 groszy: the sum of the first request is 40.
const ASKED = "drukarka za tysiąc dwieście, drukuję osiem kartek dziennie po pięć groszy, a w punkcie płacę siedemdziesiąt groszy dziennie";
const drawn = { box: "compare_curves", params: { first: "70*x", second: "1200+40*x", first_name: "punkt", second_name: "drukarka", x_min: 0, x_max: 60, x_label: "dni", sketch: false }, caption: "Po czterdziestu dniach drukarka się zwraca" };
const board = { title: "Kiedy zwróci się drukarka", concept: "printer payback", say: "Po 40 dniach wychodzi tyle samo.", asked: [ASKED], steps: [drawn] as never as NonNullable<PlanRequest["board"]>["steps"] };
const change = (params: object, more: object = {}) => ({ see: "x", mode: "change", fit: "exact", missing: "", concept: "printer payback", title: "Droższy papier", say: "Zwrot przyjdzie później.", also: [], steps: [{ box: "compare_curves", params, caption: "Drukarka goni punkt wolniej" }], ...more });

type Asked = { prompt: string; system: string; strong?: boolean };
async function planned(answers: object[], request: Partial<PlanRequest>, reader: object[] = [], stronger = false) {
	const asked: Asked[] = [], reading: Asked[] = [], logged: string[] = [];
	const s = { log: { info: (line: string) => logged.push(line), warn() {} }, problem: (code: string) => new Error(code), models: { stronger: async () => stronger, sees: async () => false, look: async ({ images: _images, without, ...r }: any) => ({ text: await s.models.ask({ ...r, ...without }) as string, saw: false }), ask: async (r: Asked): Promise<string> => {
		if (r.system === CHECK_SYSTEM || r.system === LOOK_SYSTEM) { reading.push(r); return JSON.stringify(reader[reading.length - 1] ?? { wrong: "" }); }
		asked.push(r);
		return JSON.stringify(answers[asked.length - 1] ?? answers.at(-1));
	} } };
	const all: PlanRequest = { text: "a jak papier podrożeje do sześciu groszy", about: "", board: undefined, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, lang: "pl", byTutor: false, signal: new AbortController().signal, ...request };
	return { draft: await makePlan(s as unknown as Services, all), asked, reading, logged, all };
}

test("numbers are read as they are dictated", () => {
	for (const [text, all] of [[ASKED, [1200, 8, 5, 70]], ["dwa i pół tysiąca na 5 %", [2500, 5]], ["siedem i pół litra po sześć", [7.5, 6]], ["dwadzieścia pięć tysięcy trzysta", [25300]], ["mam 20 000 zł i 4,05", [20000, 4.05]], ["trzy, cztery, pięć", [3, 4, 5]], ["three and a half hours, twenty-one cats", [3.5, 21]], ["pokaż to", []]] as const) assert.deepEqual(numbersSaid(text), all, text);
});
test("a number made of theirs is made again when one of its parts changes", () => {
	const theirs = numbersSaid(ASKED);
	assert.match(brokenProduct("1200+40*x", "1200+60*x", theirs, [6])!, /40 came out of their own numbers, 8 x 5\. Now they say 6, and 60 is no such product: .*8 x 6 gives 48/);
	// Of two pairs with the same digits, the plain one.
	assert.match(brokenProduct("2000+240*x", "2000+300*x", [2000, 1.2, 8, 3], [5])!, /24[^,]*, 8 x 3\. .*8 x 5 gives 400/);
	for (const right of ["1200+48*x", "1200+30*x", "1200+240*x", "1200+46*x"]) assert.equal(brokenProduct("1200+40*x", right, theirs, [6]), undefined, right); // the price, the amount, times, more
	assert.equal(brokenProduct("70*x", "90*x", theirs, [90]), undefined); // given as it is
	assert.equal(brokenProduct("37*x", "50*x", theirs, [6]), undefined); // nobody knows where it is from
	assert.equal(brokenProduct("1200+40*x", "1200+60*x", theirs, []), undefined);
});
test("a change is planned with the words, the numbers and the sentence of the picture on the board, and read with them", async () => {
	const { asked, reading, draft, all } = await planned([change({ second: "1200+60*x", sketch: true }), change({ second: "1200+48*x" })], { board, ...engine });
	assert.ok(asked[0]!.prompt.includes(`IT WAS MADE FOR THESE WORDS:\n"""${ASKED}"""`));
	assert.match(asked[0]!.prompt, /What was said beside it: "Po 40 dniach wychodzi tyle samo\."/);
	assert.match(asked[0]!.prompt, /Their numbers so far: 1200, 8, 5, 70\./);
	// The wrong sum went back before anything was drawn.
	assert.match(asked[1]!.prompt, /params\.second: 40 came out of their own numbers, 8 x 5/);
	assert.equal(draft.plan.steps[0]!.params.second, "1200+48*x");
	await draft.check();
	assert.match(reading[0]!.prompt, /MADE FOR THESE WORDS; their numbers still hold[^\n]*\n"""drukarka za tysiąc/);
	// An empty board, or one from the examples, has nothing to add; a new subject is not read against the old one.
	assert.ok(!userPrompt({ ...all, board: { ...board, asked: [] } }).includes("IT WAS MADE FOR"));
	const other = await planned([change({}, { mode: "new", steps: [{ box: "bars", params: { names: ["a"], values: [1] }, caption: "x" }] })], { board, text: "jak rośnie drzewo" });
	await other.draft.check();
	assert.ok(!other.reading[0]!.prompt.includes("MADE FOR THESE WORDS"));
});
test("their own numbers do not become a sketch because one of them changed", () => {
	const read = (sketch: boolean, asked: string[]) => checkPlan(change({ second: "1200+48*x", sketch: true }), shelf, { ...board, asked, steps: [{ ...drawn, params: { ...drawn.params, sketch } }] as never }, { text: "a jak po sześć groszy", lang: "pl", earlier: asked });
	assert.equal(read(false, [ASKED]).plan!.steps[0]!.params.sketch, false);
	assert.match(read(false, [ASKED]).remarks.join(), /the numbers are their own \(1200, 8, 5, 70, 6\), so this is no sketch/);
	assert.equal(read(true, [ASKED]).plan!.steps[0]!.params.sketch, true);
	assert.equal(read(false, ["pokaż mi to"]).plan!.steps[0]!.params.sketch, true);
});

test("a crossing that a change pushes to the edge or out of the picture stays in it", async () => {
	for (const [second, x] of [["1200+48*x", 1200 / 22], ["1200+60*x", 120]] as const) { // at 54.5 of 60, and beyond the end
		const { draft, reading } = await planned([change({ second })], { board: { ...board, asked: [] }, ...engine });
		const { x_max } = draft.plan.steps[0]!.params as { x_max: number };
		assert.ok(x / x_max > 0.6 && x / x_max < 0.7, `${second}: ${x_max}`);
		assert.deepEqual(draft.named![0]!.sort(), ["second", "x_max"]);
		await draft.check();
		assert.match(reading[0]!.prompt, /THE PROGRAM FOUND:\n- steps\[0\]: the program made the axis longer, x_max = \d+ instead of 60, so that "where they are first equal" \([\d.]+\) is in the picture\. Words that say it lies beyond/);
	}
	// It stands well inside, they named the axis themselves, there was none before, or there is none anywhere: nothing is touched.
	const kept = async (params: object, before = board) => (await planned([change(params)], { board: { ...before, asked: [] }, ...engine })).draft.plan.steps[0]!.params.x_max;
	assert.equal(await kept({ second: "1200+30*x" }), 60);
	assert.equal(await kept({ second: "1200+60*x", x_max: 80 }), 80);
	assert.equal(await kept({ second: "1200+60*x" }, { ...board, steps: [{ ...drawn, params: { ...drawn.params, x_max: 20 } }] as never }), 20);
	assert.equal(await kept({ second: "1200+70*x" }), 60);
	assert.equal((await planned([change({ second: "1200+60*x" })], { board })).draft.plan.steps[0]!.params.x_max, 60); // no engine yet: as it was planned
});

// ---------------------------------------------------------------- the rule they have just learned
const tank = box("stock_and_flow", { stock_name: word("level"), inflow: num(0, 1000, 10), drain: num(0, 100, 10), start: num(0, 1000, 100) }, { main: ["inflow", "drain", "start"], regime: "settles at 100 x inflow / drain", facts: { settles_at: { label: both("level it settles at") } } });
const level = (params: Params): FactRow => ({ params, facts: { settles_at: Number(params.inflow) * 100 / Number(params.drain) }, warnings: [] });
const library = { title: "Wypożyczone książki", concept: "books out", say: "Co tydzień wraca co piąta wypożyczona książka.", asked: ["wypożyczamy sto książek na tydzień, a co piąta wraca"], steps: [{ box: "stock_and_flow", params: { stock_name: "książki u ludzi", inflow: 100, drain: 20, start: 500 }, caption: "x", controls: [{ param: "drain", label: "ile wraca", unit: "%" }] }] as never as NonNullable<PlanRequest["board"]>["steps"] };
test("a change by multiples is worked out with the rule on the board, and another rule goes back once", async () => {
	assert.deepEqual(["dwa razy tyle, a zapisze się o połowę więcej", "twice as many", "half as many again", "o połowę mniej", "trzy razy wolniej", "o 20 procent więcej", "raz na dwa dni", "pół roku"].map(multiplesIn), [[2, 1.5], [2], [1.5], [0.5], [1 / 3], [1.2], [], []]);
	const line = (last: number) => ({ name: "książki", first: 500, middle: 300, last, highest: 500, highest_at: 0, lowest: last, lowest_at: 12 });
	const falls = { see: "x", mode: "new", fit: "exact", missing: "", concept: "books out", title: "Znikną", say: "Po dziesięciu tygodniach nie będzie żadnej.", also: [], steps: [{ box: "compare_curves", params: { first: "500-40*x", second: "500+0*x", first_name: "książki u ludzi", second_name: "jak dotąd", x_label: "tygodnie" }, caption: "Książki wracają" }] };
	const kept = { ...falls, mode: "change", say: "Ustali się niżej, przy 375.", steps: [{ box: "stock_and_flow", params: { inflow: 150, drain: 40 }, caption: "Ustala się niżej" }] };
	const run = (answers: object[], text = "a jakby wracało dwa razy tyle, a wypożyczali o połowę więcej", end = 0) => planned(answers, { text, board: library, boxes: [...shelf, tank], tries: async (_box, all) => all.map(level), facts: async (all) => all.map(({ box: id, params }) => (id === "stock_and_flow" ? level(params) : { ...lines({ ...params, first: "1*x", second: "2*x" }), course: [line(end)] })) });
	const { draft, asked, reading: seen } = await run([falls, kept]);
	assert.match(asked[0]!.prompt, /THE RULE ON THE BOARD: stock_and_flow \(settles at 100 x inflow \/ drain\), with drain = 20 "ile wraca", inflow = 100.*It was told so: "Co tydzień wraca co piąta/);
	assert.match(asked[0]!.prompt, /\n- drain = 40 and inflow = 150: level it settles at 375\n/);
	assert.match(asked[1]!.prompt, /this picture ends at 0, and the rule that they were just shown does not come there/);
	assert.deepEqual([asked.length, draft.mode, draft.plan.steps[0]!.box], [2, "change", "stock_and_flow"]);
	await draft.check();
	assert.match(seen[0]!.prompt, /WORKED OUT by the program with this rule[\s\S]*Then SAY tells openly that the rule before was too simple/);
	// It goes back once; what comes then stands, for the reader to judge.
	const stubborn = await run([falls, falls]);
	assert.deepEqual([stubborn.asked.length, stubborn.draft.plan.steps[0]!.box], [2, "compare_curves"]);
	// Another drawing that comes to the same end is no other rule; without a multiple nothing is worked out.
	assert.equal((await run([falls], undefined, 372)).asked.length, 1);
	const plain = await run([falls], "a co z książkami w wakacje");
	assert.ok(plain.asked.length === 1 && !plain.asked[0]!.prompt.includes("WORKED OUT"));
	// Another subject has nothing to do with that rule.
	assert.ok(!(await run([falls], "czemu gepard biega dwa razy szybciej od konia")).asked[0]!.prompt.includes("WORKED OUT"));
});

const reading = (step: PlanStep, more: Partial<Reading> = {}, plan: object = {}): Reading => ({ text: "x", about: "", lang: "pl", plan: { title: "Tytuł", say: "Tak to działa.", concept: "x", fit: "exact", steps: [step], ...plan }, manifests: [shelf.find((m) => m.id === step.box)!], rows: [], line: boxLine, contrast: false, remarks: [], doubts: [], ...more });
test("words that point at a crossing the picture does not have are told", () => {
	const at = (x_max: number, say: string) => { const step = { ...drawn, params: { ...drawn.params, x_max }, caption: "Patrz" }; return found(reading(step, { rows: [lines(step.params)] }, { say })).found.join(); };
	assert.match(at(20, "Widać, że przecięcie przesuwa się w prawo."), /meet nowhere in this picture, and these words send the eye there: "Widać, że przecięcie/);
	assert.equal(at(60, "Widać, że przecięcie przesuwa się w prawo."), "");
	assert.equal(at(20, "Tu linie nigdy się nie przecinają."), "");
});

test("a colour of the thing itself does not take the answer away with the old picture", () => {
	assert.equal(wordsStay("Czerwone wino ma garbniki ze skórek, a białe prawie nie. Czerwona linia rośnie szybciej.", { goes: new Set(["Czerwona linia rośnie szybciej."]) }), "Czerwone wino ma garbniki ze skórek, a białe prawie nie.");
	assert.equal(wordsStay("Green tea is the same leaf. Watch the green line."), "Green tea is the same leaf.");
});

test("a reason that proves the opposite is asked about once more", async () => {
	assert.match(CHECK_SYSTEM, /"reason": .*SUPPORTS.*OPPOSITE/);
	const of = (more: object) => verdictOf(JSON.stringify({ wrong: "", ...more }))!.notes;
	assert.deepEqual([of({ reason: "It SUPPORTS the claim, not the opposite" }), of({ reason: "NONE" }), of({ reason: "80 h against 120 h: OPPOSITE" }).length], [[], [], 1]);
	const first = change({}, { mode: "new", say: "Liczy się droga, nie czas. Auto jedzie tylko godzinę.", steps: [{ box: "bars", params: { names: ["auto", "rower"], values: [60, 20] }, caption: "Auto ucieka" }] }), text = "rower i auto, co się liczy";
	const { draft, reading: seen } = await planned([first], { text }, [
		{ told: { "myślę, że auto jest zepsute": "LEFT OUT" }, reason: "an hour is time: OPPOSITE", wrong: "" }, { sentence: "Liczy się droga. W godzinę auto przejeżdża jej trzy razy więcej." }, { sentence: "never asked" }]);
	const better = (await draft.check())!.plan;
	assert.equal(seen.length, 2);
	assert.match(seen[1]!.prompt, /the reason in SAY proves the opposite.*an hour is time/s);
	assert.equal(better.say, "Liczy się droga. W godzinę auto przejeżdża jej trzy razy więcej.");
	const calm = await planned([first], { text }, [{ reason: "SUPPORTS", wrong: "" }]);
	assert.deepEqual([await calm.draft.check(), calm.reading.length], [undefined, 1]);
});
test("a wrong belief that would explain what they saw gets its sentence", () => {
	const r = reading({ box: "bars", params: { names: ["a"], values: [1] }, caption: "Patrz" }); r.text = "trzeszczy, to wina taniego głośnika";
	const open = openNote(verdictOf('{"told":{"to wina taniego głośnika":"LEFT OUT"},"wrong":""}')!, r)!;
	assert.match(open.ask, /What they believe, and it is wrong.*how much of it is true/);
	assert.equal(open.say('{"sentence":"Głośnik zmienia tu niewiele, dobry da to samo.","from":{"it changes little":"to wina taniego głośnika","a good one does the same":"Tak to działa"}}'), "Tak to działa. Głośnik zmienia tu niewiele, dobry da to samo.");
	assert.equal(open.say('{"sentence":"NO"}'), "");
});

test("pictures are planned by the Strong model, unless the learner wants them faster or chose another", async () => {
	const host = await createHost({ cheap: "small-model", ask: (r) => (r.model as { id: string }).id }), s = await createServices(host.ctx, {});
	const who = (more: object = {}) => s.models.ask({ use: "planner", system: "", prompt: "", purpose: "user", ...more });
	assert.deepEqual([(await s.models.all()).planner!.from, await who(), await s.models.stronger("planner")], ["strong", "fake-model", false]);
	assert.deepEqual([(await s.models.all()).digest!.from, (await s.models.all()).byproduct!.from], ["cheap", "cheap"]);
	await s.settings.save({ board: { pictures: "faster" } });
	assert.deepEqual([await who(), await s.models.stronger("planner"), await who({ strong: true })], ["small-model", true, "fake-model"]);
	await s.settings.save({ board: { pictures: "slowest" } } as never);
	assert.equal(s.settings.get().board.pictures, "faster");
	await s.settings.save({ board: { pictures: "better" }, models: { planner: { provider: "fake", id: "own" } } });
	assert.deepEqual([await who(), await s.models.stronger("planner")], ["own", true]);
	await host.close();
});
test("a faster model's half-fitting picture of words or made-up amounts is planned once more by the strong one, while it is up", async () => {
	const words = change({}, { mode: "new", fit: "stretch", missing: "x", steps: [{ box: "process_steps", params: { stages: ["ziarno", "mąka"] }, caption: "Ziarno" }] }), good = change({}, { mode: "new", title: "Mocny", steps: [{ box: "bars", params: { names: ["mąka"], values: [3] }, caption: "Mąka" }] });
	const { draft, asked, reading: seen } = await planned([words, good], { text: "z 3 kg ziarna" }, [], true);
	assert.deepEqual([asked.length, draft.plan.steps[0]!.box], [1, "process_steps"]); // the first picture did not wait
	const better = await draft.check();
	assert.deepEqual([better!.plan.title, better!.plan.fit, asked.length, asked[1]!.strong, seen[0]!.strong], ["Mocny", "exact", 2, true, true]);
	const again = async (plan: object, stronger: boolean, second: object = good) => { const p = await planned([plan, second], { text: "z 3 kg ziarna" }, [], stronger); const after = await p.draft.check(); return [p.asked.length, (after ?? p.draft).plan.steps[0]!.box]; };
	const amounts = (value: number, fit = "stretch") => change({}, { mode: "new", fit, missing: "x y z", title: "T", steps: [{ box: "compare_curves", params: { first: "x", second: "2*x", first_name: "a", second_name: "b", x_label: "c", x_max: value }, caption: "Patrz" }] });
	assert.deepEqual(await again(words, false), [1, "process_steps"]); // it is the same model
	assert.deepEqual(await again({ ...words, fit: "exact" }, true), [1, "process_steps"]);
	assert.deepEqual(await again(amounts(17), true), [2, "bars"]); // nobody said 17
	assert.deepEqual(await again(amounts(3), true), [1, "compare_curves"]);
	assert.deepEqual(await again(words, true, { say: "hm" }), [2, "process_steps"]); // nothing better came
});

test("a chain of changes carries the first request and the newest; an unrelated picture carries nothing over", async () => {
	const host = await boardHost({ ask: (r) => { const said = JSON.stringify(r.context.messages).split("ON THE BOARD NOW")[0]!; return /bez|a jak/.test(said) ? answerOf({ mode: "change", steps: [{ box: "feedback_loop", params: { gain: 1 }, caption: "" }] }) : answerOf({ concept: said.includes("piec") ? "stove" : "sugar" }); } });
	const say = async (text: string, about = "") => { await host.call("board.ask", { scope: "home", text, source: "typed", ...(about ? { about } : {}) }); await host.settled("home"); return JSON.stringify(host.requests.at(-1)!.context.messages); };
	await say("cukier po trzech pączkach", "");
	assert.match(await say("a jak pięć"), /IT WAS MADE FOR THESE WORDS:\\n\\"\\"\\"cukier po trzech pączkach\\"\\"\\"\\n/);
	const third = await say("bez śniadania");
	assert.ok(third.indexOf("trzech pączkach") > 0 && third.indexOf("trzech pączkach") < third.indexOf("a jak pięć"), third.slice(0, 300));
	await say("piec kaflowy stygnie");
	const last = await say("a jak dwa piece");
	assert.ok(last.includes("piec kaflowy") && !last.includes("pączkach"));
	// The passage it was asked about is part of the request.
	await say("pokaż to", "Kocioł ma 90 stopni i traci 7 na godzinę.");
	assert.match(await say("a jak 80 stopni"), /Kocioł ma 90 stopni.*Their numbers so far: 90, 7\./);
	await host.close();
});
