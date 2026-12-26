import type { PluginUi } from "learnharness-plugin-api";
import { HOME_SCOPE, type BoardSummary, type Problem } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { mountBoard, type BoardView } from "./board-view.ts";
import { fill, h, sureButton, tabs, walkWithKeys, type Life } from "./dom.ts";
import { mountGallery } from "./gallery.ts";
import { mountGraph } from "./graph-view.ts";
import { getLang, pick, t } from "./i18n.ts";
import { createReader } from "./pump.ts";
import { loadingLine, problemCard, type Shell } from "./ui.ts";

type Shelf = "boxes" | "graph" | "earlier";

/** The board on its own page: a big picture, and under it everything it can draw and has learned. */
export function mountHome(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell }, life: Life): BoardView {
	const { api, ui, shell } = deps;
	const boardSlot = h("div", { class: "mfc-home-board" }), names: { key: Shelf; label: string }[] = [{ key: "boxes", label: t("boxes") }, { key: "graph", label: t("understanding") }, { key: "earlier", label: t("earlier") }];
	const pages = Object.fromEntries(names.map(({ key, label }) => [key, h("div", { class: "mfc-shelf", role: "tabpanel", aria: { label }, hidden: true })])) as unknown as Record<Shelf, HTMLElement>;
	const bar = tabs(names, choose);
	const page = h("div", { class: "mfc mfc-home" }, boardSlot, bar.bar, ...names.map(({ key }) => pages[key]));
	root.append(page); life.own(() => page.remove());
	walkWithKeys(page, ui, life);
	const board = mountBoard(boardSlot, { api, ui, shell, scope: HOME_SCOPE }, life);
	const toBoard = () => boardSlot.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
	const gallery = mountGallery(pages.boxes, { api, shell, show(box) { toBoard(); void board.show([{ box: box.id, params: box.example, caption: "" }], pick(box.title)); } }, life);
	const graph = mountGraph(pages.graph, { api, shell, draw(concept) { toBoard(); void board.ask(concept, "typed"); } }, life);
	const earlier = mountEarlier(pages.earlier, { api, shell, open(id) { toBoard(); void board.store.change(() => api.call("board.open", { boardId: id, scope: HOME_SCOPE })).catch(() => {}); } }, life);
	function choose(key: Shelf) {
		bar.select(key); for (const n of names) pages[n.key].hidden = n.key !== key;
		({ boxes: gallery, graph, earlier })[key].open();
	}
	choose("boxes");
	return board;
}

/** Pictures of every lesson, newest first. */
function mountEarlier(root: HTMLElement, deps: { api: Api; shell: Shell; open(id: string): void }, life: Life) {
	const { api, shell } = deps;
	let boards: BoardSummary[] | undefined, trouble: Problem | undefined;
	const list = h("div"); root.append(list);
	const read = createReader(async () => { try { boards = (await api.call("board.history", { limit: 60 })).boards; trouble = undefined; } catch (error) { trouble = asProblem(error); } if (!life.over) paint(); });
	function paint() {
		if (!boards) { fill(list, trouble ? problemCard(shell, trouble, read) : loadingLine()); return; }
		const date = new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
		fill(list, trouble && problemCard(shell, trouble, read), !boards.length && h("div", { class: "mfc-empty" }, h("p", { class: "mfc-hint" }, t("noEarlier"))),
			h("ul", { class: "mfc-history" }, ...boards.map((b) => h("li", {}, h("button", { type: "button", class: "mfc-history-main", on: { click: () => deps.open(b.id) } }, h("strong", {}, b.title || b.asked), h("span", { class: "mfc-hint" }, date.format(new Date(b.updatedAt)), b.verdict === "kept" ? ` · ${t("kept")}` : "")),
				sureButton(life, { label: t("delete"), sure: t("deleteSure"), icon: "trash", iconOnly: true, kind: "quiet", async run() { try { await api.call("board.delete", { boardId: b.id }); } catch (error) { trouble = asProblem(error); } await read(); } })))));
	}
	return { open: () => { paint(); void read(); } };
}
