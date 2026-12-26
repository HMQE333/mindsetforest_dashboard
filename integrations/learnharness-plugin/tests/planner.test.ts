import assert from "node:assert/strict";
import test from "node:test";
import { boxLine, catalogText, checkPlan, holdsContrast, holds, languageFor, makePlan, systemPrompt, userPrompt, type PlanRequest } from "../src/backend/board/planner.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { FactRow, Manifest, PlanStep } from "../src/shared/types.ts";

const both = (en: string, pl = en) => ({ en, pl });
const loop: Manifest = {
	id: "feedback_loop", title: both("Loop", "Pętla"), says: both("A result weakens its cause.", "Skutek osłabia swoją przyczynę."), always: both("the result returns to its cause"), regime: "gain x delay over 1 overshoots",
	good_for: ["thermostat"], shape: ["feedback"], origin: "builtin", main: ["gain"], ghost: ["gain", "delay"], facts: { settles: { label: both("settles") }, peak: { label: both("peak") } },
	params: {
		title: { type: "text", max: 70, default: "", label: both("Title") },
		steps: { type: "list", item: "text", minItems: 2, maxItems: 5, default: ["temperature", "sensor"], label: both("Steps of the loop") },
		gain: { type: "number", min: 0.1, max: 2, step: 0.1, default: 0.6, label: both("Strength of the reaction") },
		delay: { type: "number", min: 0, max: 4, step: 0.1, default: 1, label: both("Delay") },
		level_name: { type: "text", max: 40, default: "level", label: both("What rises and falls") },
	}, example: { steps: ["sugar", "insulin"], level_name: "sugar" },
};
const bars: Manifest = { id: "bars", title: both("Bars"), says: both("How much of each.", "Ile czego."), good_for: ["amounts"], shape: ["comparison"], origin: "builtin", example: { names: ["a"] }, params: {
	names: { type: "list", item: "text", minItems: 1, maxItems: 10, default: ["A"], label: both("Names") }, values: { type: "list", item: "number", minItems: 1, maxItems: 10, default: [1], label: both("Values") } } };
const shelf = [loop, bars];

const answer = (change: Record<string, unknown> = {}, step: Record<string, unknown> = {}) => ({ see: "x", mode: "new", fit: "exact", missing: "", concept: "insulin loop", title: "Insulina", say: "Cukier wraca do normy.", also: [],
	steps: [{ box: "feedback_loop", params: { steps: ["cukier", "insulina"], level_name: "cukier", gain: 0.5, delay: 1 }, caption: "Patrz, jak poziom wraca", ...step }], ...change });
const board = (more: Partial<PlanStep> & { comparedBy?: string } = {}): NonNullable<PlanRequest["board"]> => ({ title: "Insulina", concept: "insulin loop", steps: [{ box: "feedback_loop", params: { title: "", steps: ["cukier", "insulina"], gain: 0.5, delay: 1, level_name: "cukier" }, caption: "Patrz", controls: [{ param: "gain", label: "czułość na insulinę" }], ...more }] as never });
const request = (change: Partial<PlanRequest> = {}): PlanRequest => ({ text: "pokaż, jak działa insulina", about: "", board: undefined, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, lang: "pl", byTutor: false, signal: new AbortController().signal, ...change });
/** The planner with scripted answers. */
async function planned(answers: object[], change: Partial<PlanRequest> = {}) {
	const asked: { prompt: string; system: string; limits: { silent: number; total: number } }[] = [];
	const s = { log: { info() {}, warn() {} }, problem: (code: string) => new Error(code), models: { ask: async (r: never) => { asked.push(r); return JSON.stringify(answers[asked.length - 1] ?? answers.at(-1)); } } };
	return { draft: await makePlan(s as unknown as Services, request(change)), asked };
}
const facts = (of: (step: PlanStep) => Partial<FactRow>) => async (steps: PlanStep[]): Promise<FactRow[]> => steps.flatMap((step) => [step, ...(step.compare ? [{ ...step, params: { ...step.params, ...step.compare.params } }] : [])]).map((step) => ({ params: step.params, facts: {}, warnings: [], ...of(step) }));

test("a slider gets the subject's name and unit; a sloppy list of controls costs nothing", async () => {
	const { draft, asked } = await planned([answer({}, { controls: [{ param: "gain", label: "jak mocno działa insulina na mięśnie i wątrobę" }, { param: "steps", label: "x" }, { param: "delay", label: "opóźnienie", unit: "min" }, { param: "delay", label: "again" }], compare: { params: {}, name: "", other: "" } })]);
	assert.deepEqual(draft.plan.steps[0]!.controls, [{ param: "gain", label: "jak mocno działa insulina na" }, { param: "delay", label: "opóźnienie", unit: "min" }]);
	assert.equal(draft.plan.steps[0]!.compare, undefined);
	assert.equal(asked.length, 1);
	assert.deepEqual(asked[0]!.limits, { silent: 25_000, total: 60_000 });
	// In a change the names stay unless new ones are given.
	const read = checkPlan(answer({ mode: "change" }, { params: { gain: 2 } }), shelf, board(), { text: "x", lang: "pl" });
	assert.deepEqual(read.plan!.steps[0]!.controls, [{ param: "gain", label: "czułość na insulinę" }]);
	assert.deepEqual(read.named, [["gain"]]);
});

test("a contrast becomes two sides on the board", async () => {
	for (const said of ["czemu huśtawka staje i co by było bez tarcia", "why do some videos explode and others die", "with and without friction", "kawa o szesnastej, a jakbym wypił rano", "przy 15 procent, a przy 3", "a jakby opóźnienie było dwa razy większe", "co mi da osiem zamiast sześciu, w porównaniu z tym co teraz", "insulina zdrowa kontra oporna", "what if I drink half as much", "dlaczego jedne filmy wybuchają a inne umierają"]) assert.ok(holdsContrast(said), said);
	for (const said of ["pokaż insulinę", "jak działa huśtawka", "show me a wave", "chcę widzieć te wywołania", "pierwszy raz w życiu widzę całkę"]) assert.ok(!holdsContrast(said), said);
	assert.match(userPrompt(request({ text: "huśtawka z tarciem i bez tarcia" })), /one side against another/);
	const good = checkPlan(answer({}, { compare: { params: { gain: 0.1, delay: 1 }, name: "zdrowo", other: "insulinooporność i jeszcze coś" } }), shelf, undefined, { text: "", lang: "pl" });
	assert.deepEqual(good.plan!.steps[0]!.compare, { params: { gain: 0.1 }, name: "zdrowo", other: "insulinooporność i" }); // only what differs, cut at a word
	assert.deepEqual(good.problems, []);
	for (const [compare, why] of [[{ params: { gain: 0.5 }, name: "a", other: "b" }, /nothing to compare/], [{ params: { gain: 2 }, name: "a", other: "a" }, /two different short names/], [{ params: { speed: 2 }, name: "a", other: "b" }, /no such parameter/]] as const)
		assert.match(checkPlan(answer({}, { compare }), shelf, undefined, { text: "", lang: "pl" }).problems.join(), why);
	// The plan's comparison survives a change; the learner's "with before" is about another before.
	const kept = { params: { delay: 0 }, name: "a", other: "b" };
	const change = answer({ mode: "change" }, { params: { gain: 2 } });
	assert.deepEqual(checkPlan(change, shelf, board({ compare: kept, comparedBy: "plan" }), { text: "" }).plan!.steps[0]!.compare, kept);
	assert.equal(checkPlan(change, shelf, board({ compare: kept, comparedBy: "learner" }), { text: "" }).plan!.steps[0]!.compare, undefined);
	assert.equal(checkPlan(answer({ mode: "change" }, { params: { delay: 0 } }), shelf, board({ compare: kept }), { text: "" }).plan!.steps[0]!.compare, undefined);
});

test("another way is another picture, not the same one with other numbers", async () => {
	const other = answer({ steps: [{ box: "bars", params: { names: ["rano", "wieczór"], values: [2, 3] }, caption: "Wieczorem więcej" }] });
	const { draft, asked } = await planned([answer({ mode: "change" }, { params: { gain: 2 } }), other], { text: "pokaż to inaczej", another: true, board: board() });
	assert.match(asked[0]!.prompt, /ANOTHER WAY.*other boxes than feedback_loop/s);
	assert.match(asked[1]!.prompt, /They asked for another way/);
	assert.deepEqual([draft.mode, draft.plan.steps[0]!.box], ["new", "bars"]);
});

test("the answer is in the language of the request", async () => {
	const caption = "Illustrative: 1 in 100 sick, test right 90% of the time";
	const { draft, asked } = await planned([answer({}, { caption }), answer()]);
	assert.match(asked[1]!.prompt, /steps\[0\]\.caption is in English; write it in Polish/);
	assert.equal(draft.plan.steps[0]!.caption, "Patrz, jak poziom wraca");
	assert.match(checkPlan(answer({}, { params: { steps: ["cukier we krwi", "to nie jest po angielsku", "x"], level_name: "sugar" } }), shelf, undefined, { text: "", lang: "en" }).problems.join(), /params\.steps is in Polish/);
	// A tutor who writes the tool call in English does not make the picture English.
	assert.deepEqual(languageFor(request({ byTutor: true, text: "Show the level that returns to the target", about: "Poziom cukru wraca do normy, bo insulina go zbija" })), { lang: "pl", sure: true });
	assert.deepEqual(languageFor(request({ text: "show me why it swings" })), { lang: "en", sure: true });
	assert.deepEqual(languageFor(request({ text: "zeige mir bitte eine Welle" })).sure, false);
});

test("a claim the numbers contradict is corrected once, and never shown", async () => {
	const claims = answer({}, { expect: { settles: true, peak: [null, 1] } });
	const calm = answer({}, { params: { steps: ["cukier", "insulina"], level_name: "cukier", gain: 0.2, delay: 0 }, expect: { settles: true } });
	const real = facts((step) => ({ facts: { settles: Number(step.params.delay) < 1, peak: 3 }, warnings: [] }));
	const fixed = await planned([claims, calm], { facts: real });
	assert.match(fixed.asked[1]!.prompt, /settles is false, not true, peak is 3, not \[null,1\]\. All facts of this picture: \{"settles":false,"peak":3\}/);
	assert.deepEqual(fixed.asked[1]!.limits, { silent: 20_000, total: 40_000 });
	assert.deepEqual([fixed.draft.plan.fit, fixed.draft.plan.say], ["exact", "Cukier wraca do normy."]);
	const stubborn = await planned([claims], { facts: real });
	assert.equal(stubborn.asked.length, 2);
	assert.deepEqual([stubborn.draft.plan.fit, stubborn.draft.plan.say, stubborn.draft.plan.steps[0]!.caption], ["stretch", "Skutek osłabia swoją przyczynę.", ""]);
	assert.ok(!stubborn.draft.plan.missing);
	// A warning of the box counts too, also on the other side of a comparison.
	const limit = facts((step) => ({ warnings: step.params.delay === 4 ? ["time_at_limit is 0.6: the curve is cut flat"] : [] }));
	const sides = await planned([answer({}, { compare: { params: { delay: 4 }, name: "szybko", other: "późno" } }), answer()], { facts: limit });
	assert.match(sides.asked[1]!.prompt, /the side "późno": time_at_limit is 0\.6/);
	const same = await planned([answer({}, { compare: { params: { gain: 2 }, name: "a", other: "b" } }), answer()], { facts: facts(() => ({ facts: { peak: 3 } })) });
	assert.match(same.asked[1]!.prompt, /both sides of the comparison come out the same/);
	// No engine yet, or one that does not answer: the plan goes on.
	for (const facts of [async () => { throw new Error("starting"); }, async () => []]) assert.equal((await planned([claims], { facts })).asked.length, 1);
});
test("an expected value is read the way a person would", () => {
	assert.ok(holds([null, 10], 9) && holds([5, null], 5) && !holds([5, null], 2) && holds(100, 101) && !holds(100, 150));
	assert.ok(holds(null, null) && !holds(null, 4) && !holds([null, 10], null) && holds(true, true) && !holds(true, false) && holds(3, undefined));
});

test("the prompt: one line per box, stable, small, own boxes last and only 20 of them in full", () => {
	assert.equal(boxLine(loop), 'feedback_loop - A result weakens its cause. ALWAYS the result returns to its cause. (gain x delay over 1 overshoots)\n| steps[2..5] "Steps of the loop"; gain~ 0.1..2=0.6 "Strength of the reaction"; delay~ 0..4=1; level_name | facts: settles, peak');
	const own = (n: number): Manifest => ({ ...bars, id: `own_${n}`, origin: "user" });
	const many = Array.from({ length: 30 }, (_, n) => own(n));
	const text = catalogText([many[0]!, ...shelf, ...many.slice(1)]);
	assert.ok(text.startsWith("feedback_loop -") && text.indexOf("own_0") > text.indexOf("bars -"));
	assert.equal(text.match(/parameters on request/g)!.length, 10);
	assert.ok(systemPrompt([...shelf, own(1)]).startsWith(systemPrompt(shelf))); // a new box does not spoil the cached part
	const full = new Set(["own_3"]);
	assert.match(checkPlan(answer({ steps: [{ box: "own_4", params: {}, caption: "" }] }), many, undefined, { text: "", full }).problems.join(), /Its parameters:\nown_4 - .*\n\| names\[1\.\.10\]/);
	assert.ok(!userPrompt(request()).includes("BOXES THAT MATCH"));
	for (const said of ["wolniej", "slower"]) assert.ok(!systemPrompt(shelf).includes(`"${said}"`)); // the film, not the physics
});
