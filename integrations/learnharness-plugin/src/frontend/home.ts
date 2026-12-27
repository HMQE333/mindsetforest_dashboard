import type { PluginUi } from "learnharness-plugin-api";
import { HOME_SCOPE } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { mountBoard, type BoardView } from "./board-view.ts";
import { mountContext } from "./context-tab.ts";
import { button, fill, h, icon, tabs, walkWithKeys, type Life } from "./dom.ts";
import { mountGallery } from "./gallery.ts";
import { mountGraph } from "./graph-view.ts";
import { mountHistory } from "./history.ts";
import { pick, t } from "./i18n.ts";
import { keep, recall } from "./local.ts";
import type { Shell } from "./ui.ts";
import { paper } from "./theme.ts";
import { onWishes } from "./byproduct-tab.ts";

type Shelf = "boxes" | "graph" | "earlier";

/** The board on its own page: a big picture, and under it everything it can draw and has learned. */
export function mountHome(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell; openContext(): void }, life: Life): BoardView {
	const { api, ui, shell } = deps;
	const startSlot = h("div"), boardSlot = h("div", { class: "mfc-home-board" }), names: { key: Shelf; label: string }[] = [{ key: "boxes", label: t("boxes") }, { key: "earlier", label: t("earlier") }, { key: "graph", label: t("understanding") }];
	const pages = Object.fromEntries(names.map(({ key, label }) => [key, h("div", { class: "mfc-shelf", role: "tabpanel", aria: { label }, hidden: true })])) as unknown as Record<Shelf, HTMLElement>;
	const bar = tabs(names, choose), shelves = h("div", { class: "mfc-shelves", hidden: true }, bar.bar, ...names.map(({ key }) => pages[key]));
	const page = h("div", { class: "mfc mfc-home" }, startSlot, boardSlot, shelves);
	root.append(page); life.own(() => page.remove());
	walkWithKeys(page, ui, life); paper(page, life);
	const board = mountBoard(boardSlot, { api, ui, shell, scope: HOME_SCOPE, place: "page" }, life);
	const toBoard = () => boardSlot.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
	const gallery = mountGallery(pages.boxes, { api, shell, show(box) { toBoard(); void board.show([{ box: box.id }], pick(box.title)); } }, life);
	const graph = mountGraph(pages.graph, { api, shell, draw(concept) { toBoard(); void board.ask(concept, "typed"); } }, life);
	const earlier = mountHistory(pages.earlier, { api, shell, view: () => board.store.view, current: () => undefined, open(id) { toBoard(); void board.store.change(() => api.call("board.open", { boardId: id, scope: HOME_SCOPE, view: board.store.view })).catch(() => {}); } }, life);
	mountStart(startSlot, { api, board, openContext: deps.openContext, openByproduct: () => shell.goTo("byproduct") }, life);
	let now: Shelf | undefined;
	function choose(key: Shelf) {
		now = key; bar.select(key); for (const n of names) pages[n.key].hidden = n.key !== key;
		({ boxes: gallery, graph, earlier })[key].open();
	}
	/** Without the engine the shelves have nothing to show but the same problem again. */
	const paint = () => { shelves.hidden = !board.shelvesReady; if (!shelves.hidden && !now) choose("boxes"); };
	life.own(board.onChange(paint)); paint();
	return board;
}

/** The first minutes: three things that make the plugin worth having, each with where to do it. It goes
 * away by itself when all are done, or at once when the learner says so. */
function mountStart(root: HTMLElement, deps: { api: Api; board: BoardView; openContext(): void; openByproduct(): void }, life: Life) {
	const { api, board } = deps;
	if (recall("start") === "over") return;
	let packs: boolean | undefined, wishes: boolean | undefined, shape = "";
	const read = async () => {
		try { packs = (await api.call("context.list")).packs.length > 0; } catch { /* Then this step is simply not ticked. */ }
		try { wishes = (await api.call("byproduct.wishes", {})).on; } catch { /* The same. */ }
		if (!life.over) paint();
	};
	life.own(api.on("context.changed", () => void read())); life.own(onWishes((w) => { wishes = w.on; paint(); })); life.own(board.onChange(() => paint())); void read();
	function paint() {
		const engine = board.engineReady, all = [engine, packs, wishes], next = JSON.stringify(all);
		if (packs === undefined || wishes === undefined || engine === undefined || next === shape) return;
		shape = next;
		if (all.every(Boolean)) { keep("start", "over"); fill(root); return; }
		const step = (n: number, done: boolean, name: string, what: string, act?: () => void, label = "") => h("li", { class: done ? "mfc-start-done" : "" }, h("span", { class: "mfc-start-mark" }, done ? icon("keep") : String(n)),
			h("div", {}, h("strong", {}, name), h("p", {}, what), !done && !!act && button({ label, kind: "plain", id: `start-${n}`, run: act })));
		fill(root, h("section", { class: "mfc-start", aria: { label: t("startTitle") } }, h("div", { class: "mfc-section-title" }, h("h2", { class: "mfc-title" }, t("startTitle")), button({ label: t("startHide"), icon: "close", iconOnly: true, kind: "quiet", id: "start-hide", run() { keep("start", "over"); fill(root); } })),
			h("ol", {}, step(1, !!engine, t("board"), t(engine ? "startBoardDone" : "startBoard")), step(2, !!packs, t("context"), t("startContext"), deps.openContext, t("newContext")), step(3, !!wishes, t("byproduct"), t("startByproduct"), deps.openByproduct, t("choose")))));
	}
}

/** Contexts before any lesson is open: seen, switched and written here, on from the first message. */
export function mountContextPage(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell }, life: Life) {
	const slot = h("div", { class: "mfc-page-context" }), page = h("div", { class: "mfc mfc-context-page" }, h("p", { class: "mfc-hint" }, t("contextPageWhat")), slot);
	root.append(page); life.own(() => page.remove());
	walkWithKeys(page, deps.ui, life);
	return mountContext(slot, deps, life);
}
