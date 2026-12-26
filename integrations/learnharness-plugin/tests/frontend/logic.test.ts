import assert from "node:assert/strict";
import { test } from "node:test";
import type { ByproductItem, Graph } from "../../src/shared/types.ts";
import { grouped } from "../../src/frontend/byproduct-tab.ts";
import { layout } from "../../src/frontend/graph-view.ts";
import { allWords, format } from "../../src/frontend/i18n.ts";
import { bridge } from "../../src/frontend/panel.ts";
import { onGrid, readList, showNumber } from "../../src/frontend/params.ts";
import { createPump, createReader } from "../../src/frontend/pump.ts";

const later = () => { let done!: (value: string) => void; const promise = new Promise<string>((r) => { done = r; }); return { promise, done }; };
const settle = () => new Promise((r) => setImmediate(r));

test("a drag keeps one request in flight and only the newest wish behind it", async () => {
	const sent: number[] = [], shown: string[] = [], gates: ReturnType<typeof later>[] = [];
	const pump = createPump((n: number) => { sent.push(n); const gate = later(); gates.push(gate); return gate.promise; }, (out) => shown.push(out), () => {});
	for (let i = 1; i <= 50; i++) pump.push(i);
	assert.deepEqual(sent, [1]);
	gates[0]!.done("one"); await settle();
	assert.deepEqual(sent, [1, 50]);
	gates[1]!.done("fifty"); await settle();
	assert.deepEqual(shown, ["one", "fifty"]);
	pump.push(51); pump.stop(); gates[2]!.done("late"); await settle();
	assert.deepEqual(shown, ["one", "fifty"], "nothing is shown after the view is gone");
});
test("a failed frame does not stop the ones after it", async () => {
	let n = 0; const failed: unknown[] = [], shown: number[] = [];
	const pump = createPump(async (x: number) => { if (!n++) throw new Error("no"); return x; }, (x) => shown.push(x), (e) => failed.push(e));
	pump.push(1); pump.push(2); await settle(); await settle();
	assert.equal(failed.length, 1); assert.deepEqual(shown, [2]);
});
test("hints that arrive during a read cause exactly one more", async () => {
	let reads = 0; const gate = later();
	const ask = createReader(async () => { reads++; if (reads === 1) await gate.promise; });
	void ask(); void ask(); const last = ask(); gate.done(""); await last;
	assert.equal(reads, 2);
});
test("any planned number lands on the slider's grid", () => {
	for (const [min, max, step] of [[0, 1, 0.1], [-3, 7, 0.35], [0, 10, 3], [1, 9, 1], [0.05, 2, 0.0195]] as const) {
		for (const v of [min - 5, min, (min + max) / 2, 0.333, max, max + 5]) {
			const x = onGrid(v, { min, max, step }), n = (x - min) / step;
			assert.ok(x >= min && x <= max && Math.abs(n - Math.round(n)) <= 1e-7, `${v} on ${min}..${max}/${step} gave ${x}`);
		}
	}
	assert.equal(showNumber(-0.5, 0.05), "\u22120.50"); assert.equal(showNumber(4, 1), "4");
});
test("list fields accept what people type and refuse what the box cannot take", () => {
	const words = { type: "list", item: "text", minItems: 2, maxItems: 3, default: [], label: { en: "", pl: "" } } as const;
	assert.deepEqual(readList(" a \n\nb, c\nd\ne", { ...words, default: [] as string[] }), ["a", "b, c", "d"]);
	assert.equal(readList("a", { ...words, default: [] as string[] }), null);
	assert.deepEqual(readList("1,5; 2\n\u22123", { ...words, item: "number", default: [] as number[] }), [1.5, 2, -3]);
	assert.equal(readList("1 x", { ...words, item: "number", default: [] as number[] }), null);
});
test("every string exists in both languages with the same values in it", () => {
	const names = (s: string) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort();
	for (const [key, { en, pl }] of Object.entries(allWords)) {
		assert.ok(en.trim() && pl.trim(), key); assert.deepEqual(names(en), names(pl), key);
		for (const forms of `${en}${pl}`.matchAll(/\{\w+:([^}]*)\}/g)) assert.equal(forms[1]!.split("|").length, 3, key);
	}
	const finds = (n: number) => format("{n:nowe znalezisko|nowe znaleziska|nowych znalezisk}", { n }, "pl");
	assert.deepEqual([1, 2, 5, 12, 22].map(finds), ["1 nowe znalezisko", "2 nowe znaleziska", "5 nowych znalezisk", "12 nowych znalezisk", "22 nowe znaleziska"]);
});
test("the graph keeps only links of the concepts shown and finds a concept by its box or by past words", () => {
	const at = "2026-01-01T00:00:00Z", edge = (id: string, from: string, to: string) => ({ id, from, to, order: 0, params: {}, caption: "", uses: 1, kept: 0, rejected: 0, lastUsed: at });
	const graph: Graph = {
		nodes: [{ id: "c1", kind: "concept", label: "insulin", wordings: ["cukier we krwi"], uses: 1, lastUsed: at }, { id: "c2", kind: "concept", label: "interest", wordings: [], uses: 1, lastUsed: "2026-02-01T00:00:00Z" }, { id: "b1", kind: "box", label: { en: "Loop", pl: "Pętla" }, boxId: "loop", origin: "builtin", uses: 1, lastUsed: at }, { id: "b2", kind: "box", label: { en: "Plot", pl: "Wykres" }, boxId: "plot", origin: "builtin", uses: 1, lastUsed: at }],
		edges: [edge("e1", "c1", "b1"), edge("e2", "c2", "b2"), edge("e3", "c2", "gone")],
	};
	assert.deepEqual(layout(graph, "").concepts.map((c) => c.id), ["c2", "c1"]); assert.equal(layout(graph, "").edges.length, 2);
	for (const word of ["cukier", "pętla"]) assert.deepEqual(layout(graph, word).concepts.map((c) => c.id), ["c1"]);
	assert.equal(layout(graph, "", 1).hidden, 1);
});
test("finds: pinned first and once, dismissed never", () => {
	const item = (id: string, kind: ByproductItem["kind"], state: ByproductItem["state"]): ByproductItem => ({ id, kind, state, chatId: "c", title: id, body: "", quote: "", createdAt: "" });
	const groups = grouped([item("1", "story", "new"), item("2", "video-idea", "seen"), item("3", "story", "pinned"), item("4", "metaphor", "dismissed")]);
	assert.deepEqual(groups.map((g) => [g.key, g.items.map((i) => i.id)]), [["pinned", ["3"]], ["video-idea", ["2"]], ["story", ["1"]]]);
});
test("an analogy fits the parameters of the box made for it", () => {
	const step = bridge({ anchorId: "a1", anchorName: "Stop loss", text: "", breaks: "once only", maps: [{ known: "price", fresh: "sugar" }, { known: "order", fresh: "insulin" }] }, "Insulin");
	assert.deepEqual([step.params.known, step.params.new, step.params.known_parts, step.params.new_parts, step.params.breaks], ["Stop loss", "Insulin", ["price", "order"], ["sugar", "insulin"], "once only"]);
});
