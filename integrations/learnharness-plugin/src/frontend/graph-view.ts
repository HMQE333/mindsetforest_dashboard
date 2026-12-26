import type { Graph, GraphEdge, GraphNode, Problem } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { button, fill, h, sureButton, type Life } from "./dom.ts";
import { pick, quoted, t } from "./i18n.ts";
import { createReader } from "./pump.ts";
import { chip, loadingLine, problemCard, type Shell } from "./ui.ts";

type Concept = Extract<GraphNode, { kind: "concept" }>;
type Box = Extract<GraphNode, { kind: "box" }>;
export interface Layout { concepts: Concept[]; boxes: Box[]; edges: GraphEdge[]; hidden: number }

/** The learner's own language where there is one; the canonical English name is for the planner. */
const nameOf = (n: GraphNode) => n.kind === "concept" ? n.title || n.label : pick(n.label);

/** Concepts by last use; boxes placed near the middle of the concepts that use them, so lines cross little. */
export function layout(graph: Graph, filter: string, limit = 40): Layout {
	const wanted = filter.trim().toLowerCase();
	const label = (n: GraphNode) => n.kind === "concept" ? [n.label, n.title ?? "", ...n.wordings].join("\n") : `${n.label.en}\n${n.label.pl}`;
	const all = graph.nodes.filter((n): n is Concept => n.kind === "concept").sort((a, b) => b.lastUsed.localeCompare(a.lastUsed));
	const byId = new Map(graph.nodes.map((n) => [n.id, n]));
	const matching = !wanted ? all : all.filter((c) => label(c).toLowerCase().includes(wanted) || graph.edges.some((e) => e.from === c.id && byId.has(e.to) && label(byId.get(e.to)!).toLowerCase().includes(wanted)));
	const concepts = matching.slice(0, limit), row = new Map(concepts.map((c, i) => [c.id, i]));
	const edges = graph.edges.filter((e) => row.has(e.from) && byId.get(e.to)?.kind === "box");
	const middle = (id: string) => { const rows = edges.filter((e) => e.to === id).map((e) => row.get(e.from)!); return rows.reduce((a, b) => a + b, 0) / rows.length; };
	const boxes = [...new Set(edges.map((e) => e.to))].map((id) => byId.get(id) as Box).sort((a, b) => middle(a.id) - middle(b.id) || a.id.localeCompare(b.id));
	return { concepts, boxes, edges, hidden: matching.length - concepts.length };
}

const ROW = 34, GAP = 150, NS = "http://www.w3.org/2000/svg";

/** What the board has learned: which phenomenon was shown with which box, and how that went. */
export function mountGraph(root: HTMLElement, deps: { api: Api; shell: Shell; draw(concept: string): void }, life: Life) {
	const { api, shell } = deps;
	let graph: Graph | undefined, trouble: Problem | undefined, filter = "", chosen = "";
	const search = h("input", { type: "search", class: "mfc-input mfc-graph-search", placeholder: t("graphFind"), aria: { label: t("graphFind") }, on: { input: () => { filter = search.value; paint(); } } });
	const map = h("div", { class: "mfc-graph" }), detail = h("div", { class: "mfc-graph-detail" }), top = h("div", { class: "mfc-graph-top" }, h("p", { class: "mfc-hint" }, t("graphWhat")), search);
	root.append(top, h("div", { class: "mfc-graph-body" }, map, detail));
	const read = createReader(async () => { try { graph = await api.call("board.graph"); trouble = undefined; } catch (error) { trouble = asProblem(error); } if (!life.over) paint(); });
	life.own(api.on("board.library", () => { if (graph) void read(); }));
	life.own(api.onResync(() => { if (graph) void read(); }));
	const prune = async (input: { nodes?: string[]; edges?: string[] }) => { try { graph = await api.call("board.prune", input); trouble = undefined; } catch (error) { trouble = asProblem(error); } paint(); };

	function paint() {
		const g = graph;
		top.hidden = !g?.nodes.length;
		if (!g) { fill(map, trouble ? problemCard(shell, trouble, read) : loadingLine()); fill(detail); return; }
		if (!g.nodes.length) { fill(map, h("div", { class: "mfc-empty" }, h("h2", { class: "mfc-title" }, t("graphEmpty")), h("p", { class: "mfc-hint" }, t("graphEmptyMore")))); fill(detail); return; }
		const { concepts, boxes, edges, hidden } = layout(g, filter);
		if (chosen && !g.nodes.some((n) => n.id === chosen)) chosen = "";
		const height = Math.max(concepts.length, boxes.length) * ROW, top0 = (n: number) => (height - n * ROW) / 2;
		const lit = (id: string) => !chosen || id === chosen || edges.some((e) => (e.from === chosen && e.to === id) || (e.to === chosen && e.from === id));
		const node = (n: Concept | Box, i: number, count: number) => {
			const el = h("button", { type: "button", class: `mfc-node mfc-node-${n.kind}${lit(n.id) ? "" : " mfc-dim"}`, title: nameOf(n), data: { node: n.id }, aria: { pressed: String(chosen === n.id) }, on: { click: () => { chosen = chosen === n.id ? "" : n.id; paint(); map.querySelector<HTMLElement>(`[data-node="${CSS.escape(n.id)}"]`)?.focus(); } } },
				h("span", {}, nameOf(n)), h("small", {}, String(n.uses)));
			el.style.top = `${top0(count) + i * ROW + 3}px`;
			return el;
		};
		const svg = document.createElementNS(NS, "svg");
		svg.setAttribute("viewBox", `0 0 ${GAP} ${height}`); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true"); svg.style.height = `${height}px`;
		for (const e of edges) {
			const y1 = top0(concepts.length) + (concepts.findIndex((c) => c.id === e.from) + 0.5) * ROW, y2 = top0(boxes.length) + (boxes.findIndex((b) => b.id === e.to) + 0.5) * ROW;
			const path = document.createElementNS(NS, "path");
			path.setAttribute("d", `M0 ${y1}C${GAP * 0.5} ${y1} ${GAP * 0.5} ${y2} ${GAP} ${y2}`);
			path.setAttribute("class", `mfc-edge${e.kept > e.rejected ? " mfc-edge-kept" : e.rejected > e.kept ? " mfc-edge-rejected" : ""}${!chosen || e.from === chosen || e.to === chosen ? "" : " mfc-dim"}`);
			path.style.strokeWidth = String(Math.min(5, 1 + Math.log2(1 + e.uses)));
			svg.append(path);
		}
		const left = h("div", { class: "mfc-graph-side", role: "group", aria: { label: t("concepts") } }, ...concepts.map((c, i) => node(c, i, concepts.length)));
		const right = h("div", { class: "mfc-graph-side", role: "group", aria: { label: t("boxes") } }, ...boxes.map((b, i) => node(b, i, boxes.length)));
		left.style.height = right.style.height = `${height}px`;
		const canvas = h("div", { class: "mfc-graph-canvas" }, left, h("div", { class: "mfc-graph-lines" }), right);
		canvas.children[1]!.append(svg);
		fill(map, trouble && problemCard(shell, trouble, read), h("div", { class: "mfc-graph-heads" }, h("span", {}, t("concepts")), h("span", {}, t("boxes"))), concepts.length ? canvas : h("p", { class: "mfc-hint" }, t("graphNoMatch")), hidden > 0 && h("p", { class: "mfc-hint" }, t("graphMore", { n: hidden })));
		paintDetail(g);
	}
	function paintDetail(g: Graph) {
		const n = g.nodes.find((x) => x.id === chosen);
		if (!n) { fill(detail, h("p", { class: "mfc-hint" }, t("graphChoose"))); return; }
		const links = g.edges.filter((e) => n.kind === "concept" ? e.from === n.id : e.to === n.id).sort((a, b) => a.order - b.order || b.uses - a.uses);
		const other = (e: GraphEdge) => { const o = g.nodes.find((x) => x.id === (n.kind === "concept" ? e.to : e.from)); return o ? nameOf(o) : ""; };
		fill(detail, h("h3", {}, nameOf(n)),
			n.kind === "concept" && n.wordings.length > 0 && h("p", { class: "mfc-hint" }, `${t("askedAs")} ${n.wordings.slice(0, 5).map((w) => quoted(w)).join(", ")}`),
			h("ul", { class: "mfc-links" }, ...links.map((e) => h("li", {}, h("div", {}, h("strong", {}, other(e)), e.caption && h("p", { class: "mfc-hint" }, e.caption)),
				h("span", { class: "mfc-row" }, chip(t("usedN", { n: e.uses })), e.kept > 0 && chip(t("keptN", { n: e.kept })), e.rejected > 0 && chip(t("rejectedN", { n: e.rejected })), sureButton(life, { label: t("forgetLink"), sure: t("forgetSure"), icon: "close", iconOnly: true, kind: "quiet", run: () => prune({ edges: [e.id] }) }))))),
			h("div", { class: "mfc-row" }, n.kind === "concept" && button({ label: t("drawAgain"), kind: "primary", icon: "board", run: () => deps.draw(n.wordings[0] ?? n.label) }),
				sureButton(life, { label: t(n.kind === "concept" ? "forgetConcept" : "forgetBox"), sure: t("forgetSure"), icon: "trash", kind: "quiet", run: () => prune({ nodes: [n.id] }) })));
	}
	return { open: () => { if (!graph) { paint(); void read(); } } };
}
