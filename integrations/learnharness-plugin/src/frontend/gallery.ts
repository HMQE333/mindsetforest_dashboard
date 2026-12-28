import type { BoxInfo, Problem } from "../shared/types.ts";
import { mediaUrl, type Api } from "./api.ts";
import { asProblem } from "./board-store.ts";
import { creditLines } from "./credit.ts";
import { fill, h, sureButton, type Life } from "./dom.ts";
import { getLang, pick, t } from "./i18n.ts";
import { boxGlyph } from "./icons.ts";
import { createReader } from "./pump.ts";
import { loadingLine, problemCard, type Shell } from "./ui.ts";

/** Every box the board can draw with. A click puts its example up at once, with no model. */
export function mountGallery(root: HTMLElement, deps: { api: Api; shell: Shell; show(box: BoxInfo): void }, life: Life) {
	const { api, shell } = deps;
	let boxes: BoxInfo[] | undefined, trouble: Problem | undefined, filter = "";
	const thumbs = new Map<string, string>(), missing = new Set<string>(), waiting: string[] = [];
	let fetching = false, refused = 0, asked = false;
	life.own(() => { for (const url of thumbs.values()) URL.revokeObjectURL(url); });
	const search = h("input", { type: "search", class: "mfc-input mfc-graph-search", placeholder: t("boxFind"), aria: { label: t("boxFind") }, on: { input: () => { filter = search.value.trim().toLowerCase(); paint(); } } });
	const grid = h("div", { class: "mfc-gallery" }), top = h("div", { class: "mfc-graph-top" }, h("p", { class: "mfc-hint" }, t("galleryWhat")), search);
	root.append(top, grid);
	const read = createReader(async () => { try { boxes = (await api.call("board.boxes")).boxes; trouble = undefined; } catch (error) { trouble = asProblem(error); } if (!life.over) paint(); });
	life.own(api.on("board.library", (hint) => { if (asked && hint.reason !== "graph") { missing.clear(); refused = 0; void read(); } }));
	life.own(api.onResync(() => { if (asked) void read(); }));

	/** Pictures come one at a time and only for cards that were on screen. */
	const seen = new IntersectionObserver((entries) => {
		for (const e of entries) if (e.isIntersecting) { const id = (e.target as HTMLElement).dataset.box!; seen.unobserve(e.target); if (!thumbs.has(id) && !missing.has(id) && !waiting.includes(id)) waiting.push(id); }
		void next();
	});
	life.own(() => seen.disconnect());
	async function next() {
		if (fetching || life.over || refused > 2) return;
		const id = waiting.shift(); if (!id) return;
		fetching = true;
		try {
			const url = mediaUrl((await api.call("board.thumb", { box: id })).jpeg, "image/jpeg");
			if (life.over) URL.revokeObjectURL(url); else { thumbs.set(id, url); refused = 0; const slot = grid.querySelector(`[data-box="${CSS.escape(id)}"] .mfc-thumb`); if (slot) fill(slot, picture(url)); }
		} catch { missing.add(id); refused++; }
		fetching = false; void next();
	}
	const picture = (url: string) => h("img", { src: url, alt: "", draggable: false });
	const glyph = (box: BoxInfo) => { const span = h("span", { class: "mfc-glyph" }); span.innerHTML = boxGlyph(box.shape); return span; };

	function paint() {
		top.hidden = !boxes?.length;
		if (!boxes) { fill(grid, trouble ? problemCard(shell, trouble, read) : loadingLine()); return; }
		if (!boxes.length) { fill(grid, h("div", { class: "mfc-empty" }, h("h2", { class: "mfc-title" }, t("galleryEmpty")), h("p", { class: "mfc-hint" }, t("galleryEmptyMore")))); return; }
		const collator = new Intl.Collator(getLang());
		const list = boxes.filter((b) => !filter || [b.title.en, b.title.pl, b.says.en, b.says.pl, ...b.good_for, ...b.shape, b.credit?.author ?? "", b.credit?.work ?? ""].join("\n").toLowerCase().includes(filter))
			.sort((a, b) => Number(b.origin === "user") - Number(a.origin === "user") || b.uses - a.uses || collator.compare(pick(a.title), pick(b.title)));
		fill(grid, trouble && problemCard(shell, trouble, read), ...list.map((box) => {
			const url = thumbs.get(box.id);
			const card = h("article", { class: "mfc-card", data: { box: box.id } },
				h("button", { type: "button", class: "mfc-card-main", title: t("showExample"), on: { click: () => deps.show(box) } }, h("span", { class: "mfc-thumb" }, url ? picture(url) : glyph(box)), h("strong", {}, pick(box.title)), h("span", { class: "mfc-card-says" }, pick(box.says))),
				...creditLines([box]),
				(box.origin === "user" || box.uses > 0) && h("div", { class: "mfc-row mfc-card-foot" }, box.origin === "user" && h("span", { class: "mfc-chip" }, t("madeForYou")), box.uses > 0 && h("span", { class: "mfc-hint" }, t("usedN", { n: box.uses })), h("span", { class: "mfc-grow" }),
					box.origin === "user" && sureButton(life, { label: t("removeBox"), sure: t("deleteSure"), icon: "trash", iconOnly: true, kind: "quiet", async run() { try { await api.call("board.removeBox", { box: box.id }); await read(); } catch (error) { trouble = asProblem(error); paint(); } } })));
			if (!url) seen.observe(card);
			return card;
		}), !list.length && h("p", { class: "mfc-hint" }, t("graphNoMatch")));
	}
	return { open: () => { asked = true; if (!boxes) { paint(); void read(); } } };
}
