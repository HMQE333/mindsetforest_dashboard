import type { BoardScope, BoardSummary, Problem, View } from "../shared/types.ts";
import { mediaUrl, type Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { button, fill, h, icon, sureButton, type Life } from "./dom.ts";
import { getLang, t } from "./i18n.ts";
import { createReader } from "./pump.ts";
import { loadingLine, problemCard, sectionTitle, type Shell } from "./ui.ts";

const PAGE = 24;
/** Pictures made before, found by looking: thumbnails, search, this lesson first, the good ones on top.
 * The same shelf stands in the panel and on the board's own page. */
export function mountHistory(root: HTMLElement, deps: { api: Api; shell: Shell; scope?: BoardScope; view(): View; current(): string | undefined; open(id: string): void }, life: Life) {
	const { api, shell, scope } = deps;
	let mine: BoardSummary[] = [], all: BoardSummary[] | undefined, more = false, trouble: Problem | undefined, query = "";
	const thumbs = new Map<string, string>(), missing = new Set<string>(), waiting: BoardSummary[] = [];
	let fetching = false;
	life.own(() => { for (const url of thumbs.values()) URL.revokeObjectURL(url); });
	const search = h("input", { type: "search", class: "mfc-input", placeholder: t("earlierFind"), aria: { label: t("earlierFind") }, on: { input: () => { query = search.value.trim(); later(); later = life.after(200, () => void read()); } } });
	let later = () => {};
	const list = h("div", { class: "mfc-earlier-list" });
	root.append(search, list);

	const read = createReader(async () => {
		const asked = query ? { query } : {};
		try {
			const [own, page] = await Promise.all([scope ? api.call("board.history", { scope, limit: 60, ...asked }) : undefined, api.call("board.history", { limit: PAGE, ...asked })]);
			mine = own?.boards ?? []; all = page.boards; more = page.total !== undefined ? page.total > page.boards.length : page.boards.length === PAGE; trouble = undefined;
		} catch (error) { trouble = asProblem(error); }
		if (!life.over) paint();
	});
	async function further() {
		try { const page = await api.call("board.history", { limit: PAGE, offset: all?.length ?? 0, ...(query ? { query } : {}) }); all = [...all ?? [], ...page.boards]; more = page.total !== undefined ? page.total > all.length : page.boards.length === PAGE; }
		catch (error) { trouble = asProblem(error); }
		if (!life.over) paint();
	}
	life.own(api.onResync(() => { if (all) void read(); }));

	const seen = new IntersectionObserver((entries) => {
		for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); const board = [...mine, ...all ?? []].find((b) => b.id === (e.target as HTMLElement).dataset.board); if (board?.stepId && !thumbs.has(board.id) && !missing.has(board.id) && !waiting.includes(board)) waiting.push(board); }
		void next();
	});
	life.own(() => seen.disconnect());
	async function next(): Promise<void> {
		if (fetching || life.over) return;
		const board = waiting.shift(); if (!board) return;
		fetching = true;
		try {
			const url = mediaUrl((await api.call("board.still", { boardId: board.id, stepId: board.stepId!, view: deps.view() })).jpeg, "image/jpeg");
			if (life.over) URL.revokeObjectURL(url); else { thumbs.set(board.id, url); for (const slot of list.querySelectorAll(`[data-board="${CSS.escape(board.id)}"] .mfc-thumb`)) fill(slot, picture(url)); }
		} catch { missing.add(board.id); }
		fetching = false; void next();
	}
	const picture = (url: string) => h("img", { src: url, alt: "", draggable: false });

	function paint() {
		if (!all) { fill(list, trouble ? problemCard(shell, trouble, read) : loadingLine()); return; }
		const date = new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
		const here = deps.current(), own = mine.filter((b) => b.id !== here), ids = new Set(mine.map((b) => b.id)), others = all.filter((b) => b.id !== here && !ids.has(b.id));
		const card = (b: BoardSummary) => {
			const url = thumbs.get(b.id), name = b.title || b.asked;
			const node = h("article", { class: "mfc-card mfc-old", data: { board: b.id } },
				h("button", { type: "button", class: "mfc-card-main", title: b.asked && b.asked !== name ? b.asked : name, on: { click: () => deps.open(b.id) } }, h("span", { class: "mfc-thumb" }, url ? picture(url) : icon("board")), h("strong", {}, name),
					h("span", { class: "mfc-card-says" }, b.verdict === "kept" && h("span", { class: "mfc-good-mark", title: t("kept") }, icon("good"), " "), date.format(new Date(b.updatedAt)))),
				h("div", { class: "mfc-old-end" }, sureButton(life, { label: t("deletePicture"), sure: t("deleteSure"), icon: "trash", iconOnly: true, kind: "quiet", async run() { try { await api.call("board.delete", { boardId: b.id }); } catch (error) { trouble = asProblem(error); } await read(); } })));
			if (!url) seen.observe(node);
			return node;
		};
		fill(list, trouble && problemCard(shell, trouble, read),
			...(own.length ? [sectionTitle(t("earlierHere")), h("div", { class: "mfc-olds" }, ...own.map(card))] : []),
			...(others.length ? [scope ? sectionTitle(t(own.length ? "earlierElsewhere" : "earlierAll")) : null, h("div", { class: "mfc-olds" }, ...others.map(card))] : []),
			more && h("div", { class: "mfc-row" }, button({ label: t("showMore"), kind: "plain", id: "more-earlier", run: further })),
			!own.length && !others.length && h("p", { class: "mfc-hint" }, t(query ? "earlierNoMatch" : "noEarlier")));
	}
	return { open() { paint(); void read(); }, focus: () => search.focus() };
}
