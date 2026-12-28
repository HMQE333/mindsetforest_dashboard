/** A board is one thing: what sends the eye to a picture belongs to that picture, no two of its words deny each other, and a box says what its axes are in the subject. */
import assert from "node:assert/strict";
import test from "node:test";
import { drawnWrong, sketched } from "../src/backend/board/author.ts";
import { CHECK_SYSTEM, checkPrompt, everyWord, found, isGrave, LOOK_SYSTEM, SIGHT_SYSTEM, verdictOf, type Reading } from "../src/backend/board/check.ts";
import { boxLine, checkPlan, makePlan, needsMeaning, systemPrompt } from "../src/backend/board/planner.ts";
import { brokenProduct, doubtfulNumbers, numbersSaid } from "../src/backend/board/spoken-numbers.ts";
import { SWAP_SYSTEM, swapIn, swapPrompt, wordsStay } from "../src/backend/board/swap.ts";
import { namesGone, sendsTheEye, withoutLook, wrongColour } from "../src/backend/board/wording.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { DrawnWord, FactRow, Manifest, Param, PlanStep } from "../src/shared/types.ts";
import { boardHost, FRAMES_WELL, plan as answerOf, WELL } from "./board-kit.ts";

const both = (en: string, pl = en) => ({ en, pl });
const word = (value = ""): Param => ({ type: "text", max: 40, default: value, label: both("w") }), texts: Param = { type: "list", item: "text", minItems: 1, maxItems: 8, max: 30, default: ["A"], label: both("Names") };
const numbers = { type: "list", item: "number", minItems: 0, maxItems: 8, default: [], label: both("Values") } as Param;
const box = (id: string, params: Record<string, Param>, more: object = {}): Manifest & { group?: string } => ({ id, title: both(id), says: both(`${id}.`), good_for: [], shape: [], origin: "builtin", example: {}, params, facts: {}, ...more });
const bars = box("bars", { names: texts, values: numbers, unit: word(), sketch: { type: "bool", default: false, label: both("s") } }), cut = box("cut_open", { layers: texts, thick: numbers, unit: word("cm") }), ring = box("feedback_loop", { steps: texts });
const plane = box("plane_turn", { start_name: word("start") }, { group: "MATHEMATICS SEEN", title: both("Multiplying turns", "Mnożenie obraca"), good_for: ["complex numbers", "liczby zespolone"] });
const shelf = [bars, cut, ring, plane], pl = { text: "ile czego jest", lang: "pl" as const };
const step = (more: object = {}): PlanStep => ({ box: "bars", params: { names: ["miasto", "wieś"], values: [3, 1] }, caption: "Miasto ma więcej", ...more });
const answer = (steps: unknown[] = [step()], more: object = {}) => ({ see: "amounts", mode: "new", fit: "exact", missing: "", concept: "town and country", title: "Miasto i wieś", say: "W mieście mieszka więcej ludzi.", also: [], steps, ...more });
const row = (one: PlanStep, texts?: DrawnWord[]): FactRow => ({ params: one.params, facts: {}, warnings: [], ...(texts ? { texts } : {}) });
const readingOf = (steps: unknown[], words: object = {}, drawn: (DrawnWord[] | undefined)[] = []): Reading => {
	const plan = checkPlan(answer(steps, words), shelf, undefined, pl).plan!;
	return { text: "x", about: "", lang: "pl", plan, manifests: plan.steps.map((one) => shelf.find((m) => m.id === one.box)!), rows: plan.steps.flatMap((one) => [one, ...(one.compare ? [one] : [])]).map((one, i) => row(one, drawn[i])), line: boxLine, contrast: false, remarks: [], doubts: [] };
};

// ---------------------------------------------------------------- what sends the eye to a picture
test("a sentence that tells them to look is known without a model, and so is one that only sounds like it", () => {
	for (const text of ["Porównaj oba słupki.", "Na wykresie zobacz, jak ubywa lodu.", "Prześledź strzałki po kolei.", "Compare the two bars.", "It settles; watch where the line stops."]) assert.ok(sendsTheEye(text), text);
	for (const text of ["Satelita nie widzi ani nie śledzi telefonu.", "Każde oko dostaje nieco inny obraz.", "Z gór widać dalej.", "People who see well need no glasses.", "Lustro stoi po lewej.", "Zimna woda zostaje na górze.", "Trwa to dłużej, co widać na krzywej.", "On the chart the second one is higher.", "Woda spływa po krzywej rynnie.", "Pies tego nie zauważa.", "Zobacz też, że masz rację.", "Znak znaczy „patrz, uważaj!”."]) assert.ok(!sendsTheEye(text), text);
	// What stood before the looking stands by itself; what comes after leans on it.
	assert.equal(withoutLook("W saunie cel się nie zmienia, więc pocisz się mocno; porównaj na obu schematach, gdzie leży."), "W saunie cel się nie zmienia, więc pocisz się mocno.");
	assert.equal(withoutLook("Po deszczu grzybów jest więcej, co widać po wysokości słupków."), "Po deszczu grzybów jest więcej.");
	assert.equal(withoutLook("Porównaj na słupkach koszt: tu jest najmniejszy."), "");
});
test("what sends the eye to a picture is its own, and stands nowhere else", () => {
	assert.equal(checkPlan(answer([step({ look: "Porównaj oba słupki." })]), shelf, undefined, pl).plan!.steps[0]!.look, "Porównaj oba słupki.");
	// Written behind the answer all the same: it goes to the one picture there is.
	const old = checkPlan(answer([step()], { say: "W mieście mieszka więcej ludzi. Porównaj oba słupki." }), shelf, undefined, pl).plan!;
	assert.deepEqual([old.say, old.steps[0]!.look], ["W mieście mieszka więcej ludzi.", "Porównaj oba słupki."]);
	// A change that writes it again does not say it twice: neither beside the one it takes over nor beside its own.
	const board = { id: "b", title: old.title, say: old.say, concept: old.concept, steps: old.steps.map((one, i) => ({ id: `s${i}`, ...one })) } as unknown as Parameters<typeof checkPlan>[2];
	for (const [look, now] of [[undefined, "Zobacz różnicę na słupkach."], ["Porównaj oba słupki.", "Porównaj oba słupki."]]) {
		const next = checkPlan(answer([{ box: "bars", params: { values: [5, 1] }, ...(look ? { look } : {}) }], { mode: "change", say: `W mieście mieszka więcej ludzi. ${now}` }), shelf, board, pl).plan!;
		assert.deepEqual([next.say, next.steps[0]!.look], ["W mieście mieszka więcej ludzi.", now]);
	}
	assert.equal(checkPlan(answer([{ box: "bars", params: { values: [5, 1] } }], { mode: "change" }), shelf, board, pl).plan!.steps[0]!.look, "Porównaj oba słupki.");
	// It is all of the answer: then it stays, for an empty answer is worse.
	assert.equal(checkPlan(answer([step()], { say: "Porównaj słupki." }), shelf, undefined, pl).plan!.say, "Porównaj słupki.");
	assert.match(systemPrompt(shelf), /"look": "one sentence: what to look at in this picture"/);
});
test("whoever says that it holds, a sentence about a picture leaves with it", () => {
	const say = "Fala odbija się od brzegu. Porównaj na słupkach obie wysokości. Kto stoi dalej, słyszy ją później.", rest = "Fala odbija się od brzegu. Kto stoi dalej, słyszy ją później.";
	const before = { title: "Echo", say, steps: [step()] }, swap = (said: object) => swapIn(JSON.stringify({ wrong: "", ...said }), before, "Zobacz, kiedy fala wraca.", "pl", () => false)!;
	const holds = swap({ words: { "Fala odbija się od brzegu.": "HOLDS", "Porównaj na słupkach obie wysokości.": "HOLDS", "Kto stoi dalej, słyszy ją później.": "HOLDS" }, old: { "1": "NOTHING" } });
	assert.deepEqual([holds.say, holds.look], [rest, "Zobacz, kiedy fala wraca."]);
	assert.equal(wordsStay(say), rest); // with no reader at all
	// Its statement may be saved, and never as another sentence that tells them to look.
	assert.equal(swap({ words: { B: "POINTS" }, fix: { words: { B: "Bliższa jest wyższa." } } }).say, "Fala odbija się od brzegu. Bliższa jest wyższa. Kto stoi dalej, słyszy ją później.");
	assert.equal(swap({ fix: { words: { B: "Porównaj, która jest wyższa." } } }).say, rest);
	// So is what stood in the look of the picture that goes, and only of that one.
	const two = { title: "Echo", say: "Fala odbija się od brzegu.", steps: [step({ look: "Porównaj słupki: cicho nie znaczy nic." }), step({ look: "Prześledź koło." })] };
	const part = swapIn(JSON.stringify({ wrong: "", fix: { words: { B: "To, że jest cicho, nie znaczy, że nic nie wraca.", C: "Koło się zamyka." } }, old: { "1": "NOTHING", "2": "how it goes on" } }), two, "", "pl", () => false)!;
	assert.deepEqual([part.say, part.instead], ["Fala odbija się od brzegu. To, że jest cicho, nie znaczy, że nic nie wraca.", [0]]);
	// Sentences are known by their letters; one that is denied is told.
	assert.match(swap({ words: { A: "SHOWN: the ring comes back", C: "DENIED: all hear it at once" } }).denied.join(), /Kto stoi dalej.*all hear it at once/);
});
test("a new picture brings its own sentence, although the reader calls the old one true and one old picture stays", async () => {
	const steps = [{ box: "tree", params: { paths: ["zamek > szpilka"] }, caption: "Z czego jest zamek", look: "Porównaj gałęzie." }, { box: "feedback_loop", params: { parts: ["a1", "b1", "c1"] }, caption: "Co dalej", look: "Prześledź koło." }];
	const say = "Klucz podnosi szpilki. Porównaj gałęzie, a potem zobacz koło.";
	const host = await boardHost({ sees: true, reader: async (r) => JSON.stringify(r.context.systemPrompt!.includes("take a place on the board") ? { ...WELL, words: { "Klucz podnosi szpilki.": "HOLDS", "Porównaj gałęzie, a potem zobacz koło.": "HOLDS" }, old: { "1": "NOTHING", "2": "how it goes on" } } : WELL), ask: async (r) => {
		if (!r.context.systemPrompt!.includes("You write one new box")) return answerOf({ fit: "none", missing: "pins lifted to a line", concept: "pin lock", steps, say });
		return JSON.stringify(r.context.messages).includes("It can be drawn") ? `OK ${JSON.stringify({ params: { speed: 6 }, caption: "Szpilki stają równo.", sketch: false, point: "Zobacz, gdzie staje każda szpilka." })}` : '```python\nclass A(Box):\n    manifest = {"id": "pin_lock"}\n```';
	} });
	try {
		await host.call("board.ask", { scope: "home", text: "jak zamek poznaje klucz", source: "typed" });
		const now = await host.until(async () => { const b = await host.board("home"); return b?.steps[0]?.box === "pin_lock" && b.phase === "ready" && b; });
		assert.deepEqual([now.say, now.steps.map((one) => one.look)], ["Klucz podnosi szpilki.", ["Zobacz, gdzie staje każda szpilka.", "Prześledź koło."]]);
		// Back is the old picture with its own sentence.
		assert.deepEqual((await host.call("board.back", { boardId: now.id })).steps.map((one) => one.look), ["Porównaj gałęzie.", "Prześledź koło."]);
	} finally { await host.close(); }
});
test("what the words promise of a course is asked of the new picture, and its readings are held against the thing they stand at", () => {
	const fresh = readingOf([step({ look: "Zobacz, gdzie staje poziom." })]), before = readingOf([step()], { say: "Poziom wraca do celu i tam zostaje. Porównaj oba słupki." });
	before.plan.say = "Poziom wraca do celu i tam zostaje. Porównaj oba słupki.";
	const prompt = swapPrompt(fresh, before);
	assert.match(prompt, /THE WORDS that stay:\nA: Poziom wraca do celu i tam zostaje\.\nTITLE/);
	assert.match(prompt, /GOES[^\n]*:\nB: Porównaj oba słupki\./);
	assert.match(SWAP_SYSTEM, /"SHOWN: the thing in the new picture that shows it, and in which moment; or OPEN/);
	assert.match(SWAP_SYSTEM, /comes back, stops at, never reaches, stays the same\) is SHOWN only when the new picture does just that/);
	const before2 = { title: "x", say: "Tak jest.", steps: [step()] }, at = (numbers: string) => JSON.stringify({ wrong: "", frames: { ...FRAMES_WELL, middle: { ...FRAMES_WELL.middle, numbers } } });
	assert.match(swapIn(at("33 % stands with the bicycle, and it is the tram's: DENIED"), before2, "", "pl", () => false)!.wrong, /33 %.*tram/);
	assert.match(drawnWrong(at("14:00 on the clock, and the hand still stands at one, DENIED"))!, /14:00/);
	assert.equal(drawnWrong(at("14:00, and the hand stands at two, FITS")), undefined);
});

// ---------------------------------------------------------------- one list of all words
test("the reader gets every word of the board in one numbered list, each with its color, and closed questions about it", () => {
	const r = readingOf([step({ look: "Porównaj słupki.", compare: { params: { names: ["miasto", "las"] }, name: "teraz", other: "dawniej" } })], { say: "W mieście jest tłok. Na wsi jest cicho." }, [[{ text: "wieś", color: "white", beside: "green", at: [12, 20] }, { text: "miasto", color: "white", beside: "red", at: [12, 80] }, { text: "10", color: "grey" }], [{ text: "miasto", color: "white", beside: "red", at: [12, 80] }, { text: "las", color: "green" }]]);
	assert.deepEqual(everyWord(r).split("\n"), ["1 title: Miasto i wieś", "2 say: W mieście jest tłok.", "3 say: Na wsi jest cicho.", "4 caption: Miasto ma więcej", "5 look: Porównaj słupki.", '6 in the picture, "teraz": "miasto" at something red (12/80)', '7 in the picture, "teraz": "wieś" at something green (12/20)', '8 in the picture, "dawniej": "las" in green']);
	assert.ok(checkPrompt(r).includes("6 in the picture"));
	const named = readingOf([step()]);
	named.rows = [{ ...named.rows[0]!, tints: [{ name: "miasto", color: "blue" }, { name: "wieś", color: "empty outline" }] }];
	assert.match(everyWord(named), /"miasto" at something blue\n.*"wieś" at an empty outline/);
	// An engine that does not tell the colors: the names all the same.
	assert.match(everyWord(readingOf([step()])), /in the picture: "miasto"\n.*in the picture: "wieś"/);
	for (const system of [CHECK_SYSTEM, SIGHT_SYSTEM]) for (const key of ["clash", "short", "color"]) assert.match(system, new RegExp(`"${key}": "`));
});
test("a name that denies its color is found by the program; a thing that is gone and drawn solid is asked about", () => {
	for (const [text, at] of [["czerwone", "blue"], ["zielone światło", "purple"], ["brak światła", "pink"], ["red", "green"], ["blue paint", "yellow"]] as const) assert.ok(wrongColour(text, at), text);
	for (const [text, at] of [["czerwone", "red"], ["czerwona lampa", "grey"], ["czerwone wino", "purple"], ["czarna skrzynka", "orange"], ["biały chleb", "yellow"], ["czerwone i zielone", "blue"], ["wieś", "green"], ["ciemność", "black"], ["zielone", undefined]] as const) assert.ok(!wrongColour(text, at), text);
	assert.match(found(readingOf([step()], {}, [[{ text: "zielone", color: "white", beside: "orange" }]])).found.join(), /"zielone" stands at something orange/);
	assert.deepEqual(found(readingOf([step()], {}, [[{ text: "zielone", color: "white", beside: "green" }]])).found, []);
	const gone = (more: object) => found(readingOf([step()], {}, [[{ text: "ubyło: 5 m", color: "white", beside: "orange", ...more }]])).look.join();
	assert.match(gone({}), /names what is not there/);
	assert.ok(namesGone("brak wody") && !gone({ gone: true }).includes("not there"));
	// A ring is read along its last arrow too, where a stage names a direction.
	const loop = (steps: string[]) => found(readingOf([{ box: "feedback_loop", params: { steps }, caption: "Koło" }])).look.join();
	assert.match(loop(["pokój się grzeje", "zawór się zamyka", "mniej ciepła"]), /from "mniej ciepła" back to "pokój się grzeje"/);
	assert.equal(loop(["temperatura", "czujnik", "grzejnik"]), "");
});
async function read(first: object, reader: object[]) {
	const prompts: string[] = [];
	const s = { log: { info() {}, warn() {} }, problem: (code: string) => new Error(code), models: { stronger: async () => false, sees: async () => false, ask: async () => JSON.stringify(first), look: async ({ without }: { without: { system: string; prompt: string } }) => { prompts.push(`${without.system === LOOK_SYSTEM ? "LOOK " : ""}${without.prompt}`); return { text: JSON.stringify(reader[prompts.length - 1] ?? { wrong: "" }), saw: false }; } } };
	const draft = await makePlan(s as unknown as Services, { ...pl, about: "", board: undefined, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, byTutor: false, signal: new AbortController().signal, facts: async (steps) => steps.map((one) => row(one)) });
	return { after: await draft.check(), prompts };
}
test("two words that the reader noted as contradicting and then forgot come back to it once; without a note there is no call more", async () => {
	const bad = answer([step({ caption: "Nikt nie wie, kto wszedł" })], { say: "Ślad zdradza, kto wszedł." }), noted = { clash: "2 and 3: the track tells who, and nobody knows who; 3 is true", short: "NONE", color: "NONE", wrong: "" };
	const mended = await read(bad, [noted, { wrong: "the track tells only that somebody came in", kind: "clash", denied: ["Ślad zdradza, kto wszedł."], fix: { say: "Ślad zdradza, że ktoś wszedł." } }]);
	assert.equal(mended.after!.plan.say, "Ślad zdradza, że ktoś wszedł.");
	assert.deepEqual([mended.prompts.length, /YOU NOTED, and then left it:\n- 2 and 3/.test(mended.prompts[1]!)], [2, true]);
	// It thinks better of it: the board stays, and nobody asks a third time.
	const calm = await read(bad, [noted, noted, noted]);
	assert.deepEqual([calm.after, calm.prompts.length], [undefined, 2]);
	assert.equal((await read(answer(), [{ clash: "NONE", short: "none", color: "NONE - all fit", wrong: "" }])).prompts.length, 1);
	assert.ok(isGrave(verdictOf('{"wrong":"x","kind":"clash"}') as never));
});

test("a better word that would be cut goes back to the reader, who writes one that fits", async () => {
	const long = "Król wraca z wyprawy i osiada w swoim mieście", first = { wrong: "the war went on", kind: "clash", denied: [], fix: { steps: [{ params: { names: [long, "wieś"] } }] } };
	const { after, prompts } = await read(answer(), [first, { ...first, fix: { steps: [{ params: { names: ["Miasto z królem", "wieś"] } }] } }]);
	assert.match(prompts[1]!, /THIS OF IT WAS NOT MADE:\n- steps\[0\]: names holds at most 30 characters, and "Król wraca z wyprawy i osiada w swoim mieście" has 45/);
	assert.deepEqual(after!.plan.steps[0]!.params.names, ["Miasto z królem", "wieś"]);
});
test("a picture in which a name denies its color is planned again, although a box for it is being written", async () => {
	const asked: string[] = [];
	const other = { box: "feedback_loop", params: { steps: ["czerwień", "zieleń"] }, caption: "Po kolei" };
	const s = { log: { info() {}, warn() {} }, problem: (code: string) => new Error(code), models: { stronger: async () => false, sees: async () => false, ask: async ({ prompt }: { prompt: string }) => { asked.push(prompt); return JSON.stringify(answer([asked.length > 1 ? other : step()], { fit: "stretch", missing: "lamps that mix" })); }, look: async () => ({ text: JSON.stringify(asked.length > 1 ? { wrong: "" } : { wrong: "the red one is blue", kind: "clash", other: "the two one after another" }), saw: false }) } };
	const draft = await makePlan(s as unknown as Services, { ...pl, about: "", board: undefined, another: false, boxes: shelf, evidence: [], likely: [], context: undefined, byTutor: false, signal: new AbortController().signal, facts: async (steps) => steps.map((one) => row(one)) });
	assert.deepEqual([(await draft.check())!.plan.steps[0]!.box, asked.length], ["feedback_loop", 2]);
});

// ---------------------------------------------------------------- a box from another world
test("a box of mathematics for something else is used only when its axes and marks mean something there", () => {
	const ship = (more: object = {}) => checkPlan(answer([{ box: "plane_turn", params: { start_name: "port" }, caption: "Statek skręca", ...more }], { concept: "ship and clock" }), shelf, undefined, { text: "gdzie jest statek", lang: "pl" }).problems.join();
	assert.match(ship(), /plane_turn is a picture of mathematics, and nothing says what its axes/);
	assert.match(ship({ means: { "the turning arrow": "the ship" } }), /picture of mathematics/); // one of them only
	assert.match(ship({ means: { "the turning arrow": "the ship", "axis with i": "NONE" } }), /draws "axis with i" in any case/);
	assert.equal(ship({ means: { "the turning arrow": "the Earth", "the axes": "noon and midnight" } }), "");
	// Asked twice and not told: the other pictures stand without it; alone it is the nearest at best, and one of its own is written.
	const stubborn = { box: "plane_turn", params: { start_name: "port" }, caption: "Statek skręca" }, of = (steps: unknown[]) => checkPlan(answer(steps, { concept: "ship and clock", see: "the Earth turns" }), shelf, undefined, { text: "gdzie jest statek", lang: "pl" }).plan!;
	assert.deepEqual([of([stubborn, step()]).steps.map((one) => one.box), of([stubborn, step()]).fit], [["bars"], "exact"]);
	assert.deepEqual([of([stubborn]).fit, of([stubborn]).missing], ["none", "the Earth turns"]);
	assert.equal(needsMeaning(plane, {}, "co to są liczby zespolone"), ""); // its own subject
	assert.equal(needsMeaning(bars, {}, "gdzie jest statek"), "");
	assert.match(systemPrompt(shelf), /each axis, fixed mark, moving part, drive and ending"/);
});

test("a correction reaches the picture that is left when one from another world went", async () => {
	const { after } = await read(answer([{ box: "plane_turn", params: { start_name: "port" }, caption: "Statek skręca" }, step()]), [{ wrong: "a word is cut", kind: "wording", fix: { steps: [{ caption: "Miasto ma trzy razy więcej" }] } }]);
	assert.deepEqual(after!.plan.steps.map((one) => [one.box, one.caption]), [["bars", "Miasto ma trzy razy więcej"]]);
});

// ---------------------------------------------------------------- captions, sketches, prices
test("a caption that loses its number keeps something to say", () => {
	const at = (caption: string, own: string) => sketched(caption, "x", { box: "a", params: {}, caption }, "pl", own);
	assert.equal(at("Poziom spada o 7 % przy każdym łyku.", "Głębokość dołka mówi, ile ubyło."), "Głębokość dołka mówi, ile ubyło. To schemat, nie pomiar.");
	assert.equal(at("Poziom spada przy każdym łyku.", "Coś innego."), "Poziom spada przy każdym łyku. To schemat, nie pomiar.");
	assert.equal(at("Schemat: im dłużej, tym mniej zostaje w kubku.", "Coś innego."), "Schemat: im dłużej, tym mniej zostaje w kubku.");
});
test("a sketch prints no measures that nobody gave", () => {
	const plan = (caption: string, more: object = {}, text = "z czego jest pień") => checkPlan(answer([{ box: "cut_open", params: { layers: ["kora", "drewno"], thick: [0.5, 4], unit: "mm", ...more }, caption }]), shelf, undefined, { text, lang: "pl" }).remarks.join();
	assert.match(plan("Schemat: kora chroni drewno"), /prints 0\.5, 4 mm as if measured, which nobody gave/);
	assert.ok(!plan("Kora chroni drewno").includes("measured") && !plan("Schemat: kora chroni drewno", { unit: "" }).includes("measured"));
	assert.ok(!plan("Schemat pnia", {}, "kora ma 0,5 mm a drewno 4 mm").includes("measured"));
});
test("spoken prices are read as they are meant, and a doubtful one sends no plan back", () => {
	for (const [text, all] of [["wychodzi złoty dwadzieścia za bułkę", [1.2]], ["ser po cztery pięćdziesiąt a chleb za sześć złotych", [4.5, 6]], ["pięć złotych i trzydzieści groszy", [5.3]], ["trzy złote czterdzieści pięć groszy", [3.45]], ["kosztuje 3 zł 20", [3.2]], ["za pięć złotych plus pięćdziesiąt groszy kaucji", [5, 0.5]], ["złotówka od sztuki", [1]], ["po pięć groszy", [5]], ["złoty medal dla trzech", [3]], ["sto pięćdziesiąt złotych", [150]], ["dwa, pięćdziesiąt złotych", [2, 50]]] as [string, number[]][]) assert.deepEqual([numbersSaid(text), doubtfulNumbers(text)], [all, false], text);
	assert.deepEqual([numbersSaid("za pięć złotych dwadzieścia minut"), doubtfulNumbers("za pięć złotych dwadzieścia minut")], [[5, 20, 5.2], true]);
	assert.equal(brokenProduct("4.5*x", "1.2*x", numbersSaid("ser po cztery pięćdziesiąt, za sześć złotych"), numbersSaid("a jak złoty dwadzieścia za sztukę")), undefined);
	const curve = box("curve", { first: word("x"), names: texts }), board = { title: "Ser", concept: "c", say: "", asked: ["osiem sztuk po pięć"], steps: [{ box: "curve", params: { first: "40*x", names: ["ser"] }, caption: "x" }] } as never;
	const back = (text: string) => checkPlan({ ...answer([{ box: "curve", params: { first: "90*x" }, caption: "x" }]), mode: "change" }, [curve], board, { text, lang: "pl", earlier: ["osiem sztuk po pięć"] });
	assert.match(back("a jak po sześć").problems.join(), /no such product/);
	const doubt = back("a jak dwa siedemdziesiąt");
	assert.deepEqual([doubt.problems, /no such product/.test(doubt.doubts.join())], [[], true]);
});
