import assert from "node:assert/strict";
import test from "node:test";
import { openMemory } from "../src/backend/board/graph.ts";
import type { Services } from "../src/backend/services/index.ts";
import type { Manifest, Plan, Params } from "../src/shared/types.ts";

/** The memory alone: a store in a variable and nobody listening. */
async function memory() {
	let data: unknown;
	const s = { emit() {}, store: ({ empty }: { empty(): unknown }) => ({ read: async () => (data ??= empty()), update: async (change: (draft: unknown) => void) => { const draft = structuredClone(data); change(draft); return (data = draft); } }) };
	return openMemory(s as unknown as Services);
}
const plan = (concept: string, title: string, box = "function_plot", params: Params = {}, fit: Plan["fit"] = "exact") => ({ concept, title, say: "", fit, steps: [{ box, params, caption: "" }] });

test("one formula is not taken for another", async () => {
	const m = await memory();
	await m.record({ plan: plan("parabola", "Parabola"), wordings: ["narysuj y = x^2"] });
	for (const other of ["narysuj y = x + 2", "narysuj y = x - 2", "narysuj y = x / 2", "y = 2^x"]) assert.equal(m.recall(other), undefined, other);
	assert.equal(m.recall("pokaż y=x²")?.label, "parabola");
	assert.equal(m.recall("pokaż y=x²", { concept: "economy", title: "Gospodarka" })?.label, "parabola");
	// Two ideas whose names spell alike stay two ideas.
	const a = await m.record({ plan: plan("y = sin(x)^2", "a", "one"), wordings: [] }), b = await m.record({ plan: plan("y = sin(x^2)", "b", "two"), wordings: [] });
	assert.notEqual(a, b);
	assert.deepEqual([m.recall("y = sin(x)^2")!.plan.title, m.recall("y = sin(x^2)")!.plan.title], ["a", "b"]);
});

test("a short follow-up is not a known idea of its own, neither when it is stored nor when it is read", async () => {
	const m = await memory(), economy = { concept: "money flow in an economy", title: "Obieg pieniądza" };
	await m.record({ plan: plan("pendulum", "Wahadło", "pendulum"), wordings: ["wahadło", "jak działa wahadło w zegarze"] });
	await m.record({ plan: plan("frictionless pendulum", "Wahadło bez tarcia", "pendulum", { damping: 0 }), wordings: ["wahadło bez żadnego tarcia", "bez tarcia", "tarcie", "swinging without friction"], followUp: true });
	assert.equal(m.recall("bez tarcia"), undefined);
	assert.equal(m.recall("tarcie"), undefined);
	assert.equal(m.recall("wahadło bez żadnego tarcia")?.label, "frictionless pendulum");
	// A request on an empty board is stored as it was said; next to another picture it still means that picture.
	await m.record({ plan: plan("vacuum fall", "Spadanie bez powietrza", "x"), wordings: ["bez powietrza", "a = 3"] });
	assert.equal(m.recall("bez powietrza")?.label, "vacuum fall");
	assert.equal(m.recall("bez powietrza", economy), undefined);
	assert.equal(m.recall("a = 3", economy), undefined);
	assert.equal(m.recall("wahadło", economy)?.label, "pendulum");
	assert.equal(m.recall("pendulum", economy)?.label, "pendulum");
});

test("a kept picture keeps its plan, its numbers and its verdict; a rejected one is replaced", async () => {
	const m = await memory();
	const kept = plan("insulin loop", "Insulina", "feedback_loop", { gain: 4.5 }, "stretch");
	await m.record({ plan: kept, wordings: ["insulina"] });
	await m.judge({ ...kept, to: "kept" });
	await m.record({ plan: plan("insulin loop", "Inna", "feedback_loop", { gain: 1 }), wordings: ["cukier we krwi"] });
	await m.record({ plan: plan("insulin loop", "Nowa", "new_box"), wordings: [] });
	for (const text of ["insulina", "cukier we krwi"]) assert.deepEqual([m.recall(text)!.plan.title, m.recall(text)!.plan.steps[0]!.params.gain], ["Insulina", 4.5]);
	const { edges } = m.export([]);
	assert.deepEqual(edges.map((e) => [e.to, e.kept, e.params.gain]), [["box.feedback_loop", 1, 4.5], ["box.new_box", 0, undefined]]);
	assert.equal(m.near("insulina")[0]!.kept, 1);
	// Keeping another picture of the same idea is the learner's newer word.
	const second = plan("insulin loop", "Nowa", "new_box");
	await m.judge({ ...second, to: "kept" });
	assert.equal(m.recall("insulina")!.plan.title, "Nowa");
	await m.record({ plan: plan("rumour", "Plotka", "a"), wordings: ["plotka"] });
	await m.judge({ ...plan("rumour", "Plotka", "a"), to: "rejected" });
	assert.equal(m.recall("plotka"), undefined);
	await m.record({ plan: plan("rumour", "Plotka", "b"), wordings: [] });
	assert.equal(m.recall("plotka")!.plan.steps[0]!.box, "b");
});

test("a box is named to the planner only when something tells for it", async () => {
	const m = await memory(), both = (en: string, pl = en) => ({ en, pl });
	const box = (id: string, good_for: string[], origin: Manifest["origin"] = "builtin"): Manifest => ({ id, title: both(id.replaceAll("_", " ")), says: both("Shows a change in time."), good_for: ["change", ...good_for], shape: ["time"], params: {}, example: {}, origin });
	const shelf = [box("feedback_loop", ["thermostat", "termostat", "hormony"]), box("balance_point", ["supply and demand", "popyt i podaż"]), box("orbit", ["planets", "kometa"]), box("timeline", ["history", "kalendarium"]), box("cycle", ["seasons"]), box("bars", ["comparison"])];
	assert.deepEqual(m.rank("czemu niebo jest niebieskie", shelf), []);
	assert.deepEqual(m.rank("how does it change in time", shelf), []);
	assert.deepEqual(m.rank("pokaż popyt i podaż mieszkań", shelf).map((b) => b.id), ["balance_point"]);
	assert.deepEqual(m.rank("no dobra słuchaj bo ja nigdy nie kumałem jednej rzeczy z tymi kometami że ona gdzieś tam daleko prawie stoi", shelf).map((b) => b.id), ["orbit"]);
	await m.record({ plan: plan("sky colour", "Niebo", "bars"), wordings: ["czemu niebo jest niebieskie"] });
	await m.judge({ ...plan("sky colour", "Niebo", "bars"), to: "kept" });
	assert.deepEqual(m.rank("niebieskie niebo", shelf).map((b) => b.id), ["bars"]);
	assert.deepEqual(m.near("zupa pomidorowa"), []); // a kept picture is not similar to everything
	const own = Array.from({ length: 23 }, (_, i) => box(`own_${i}`, [], "user"));
	await m.touch(["own_0"]);
	const full = m.inFull([...shelf, ...own]);
	assert.deepEqual([full.length, full[0], full[1], full.includes("own_1")], [20, "own_0", "own_22", false]);
});

test("a short question that got a picture of its own beside another one is known the next time (ux11)", async () => {
	const m = await memory(), beside = { concept: "money flow in an economy", title: "Obieg pieniądza" };
	const asked = async (text: string, concept: string, title: string, more: { other?: boolean; also?: string[] } = {}) => { await m.record({ plan: plan(concept, title), wordings: [...(more.also ?? []), text], followUp: true, other: more.other ?? true }); return m.recall(text, beside)?.label; };
	assert.equal(await asked("jak działa magnes", "magnet field", "Magnes ma dwa bieguny"), "magnet field");
	assert.equal(await asked("skąd się bierze tęcza", "light split in drops", "Kropla rozdziela światło", { also: ["jak powstaje tęcza po deszczu"] }), "light split in drops");
	// Without a word of the new idea it may have been about the picture that was there; so may one that goes on from it.
	assert.equal(await asked("dlaczego spada", "inflation", "Ceny rosną"), undefined);
	assert.equal(await asked("bez podatków", "taxes", "Bez podatków"), undefined);
	assert.equal(await asked("n = 5", "queue", "Kolejka", { also: ["kolejka, w której n = 5"] }), undefined);
	// The same boxes again: a change of the picture, whatever the model calls it.
	assert.equal(await asked("podatki", "tax flow", "Podatki płyną do państwa", { other: false }), undefined);
});

test("the same words that get the same picture beside two other ones are known the third time (ux2)", async () => {
	const m = await memory(), beside = (concept: string) => ({ concept, title: concept });
	const asked = async (text: string, concept: string, title: string, next: string, other = true) => { const known = m.recall(text, beside(next))?.label; if (!known) await m.record({ plan: plan(concept, title), wordings: [text], followUp: true, other, beside: next }); return known; };
	// The model answers in words of its own: nothing in them says that this is recursion.
	assert.equal(await asked("jak działa rekurencja", "nested function calls", "Silnia: każde wywołanie czeka", "bayes theorem"), undefined);
	assert.equal(await asked("Jak działa rekurencja?", "nested function calls", "Silnia czeka na wywołanie", "doppler effect"), undefined);
	assert.equal(await asked("jak działa rekurencja", "x", "x", "burnout"), "nested function calls");
	// It depends on what stands there: another subject in the same box, or always beside the same picture.
	for (const [concept, next] of [["insulin loop", "sugar"], ["thermostat loop", "heating"], ["insulin loop", "sugar"]] as const) assert.equal(await asked("dlaczego spada", concept, concept.split(" ")[0]!, next), undefined);
	for (let i = 0; i < 3; i++) assert.equal(await asked("skąd ta różnica", "tax gap", "Luka", "taxes"), undefined);
	// A remark, and a change of the same picture, never become an idea.
	for (const next of ["one", "two", "three"]) { assert.equal(await asked("bez podatków", "tax gap", "Luka", next), undefined); assert.equal(await asked("mocniejsze światło", "tax gap", "Luka", next, false), undefined); }
});
