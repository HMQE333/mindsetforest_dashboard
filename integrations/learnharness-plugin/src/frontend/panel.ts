import type { PluginSidePanelContext, PluginUi } from "learnharness-plugin-api";
import type { Analogy, Problem } from "../shared/types.ts";
import type { Api } from "./api.ts";
import { mountBoard, type BoardView } from "./board-view.ts";
import { mountByproduct } from "./byproduct-tab.ts";
import { mountContext } from "./context-tab.ts";
import { h, holdEscape, tabs, walkWithKeys, type Life } from "./dom.ts";
import { t } from "./i18n.ts";
import type { Lesson } from "./lesson.ts";
import { paper } from "./theme.ts";
import type { Shell } from "./ui.ts";

export type PanelTab = "board" | "context" | "byproduct";
export interface Panel { open(tab: PanelTab, focus?: boolean): void; board?: BoardView; pageKey: string }

/** What analogy_bridge draws without cutting: its `max` for these texts (tests/bridge.test.ts asks the engine). */
export const FITS = { head: 60, part: 40, link: 28, breaks: 240, /** What a line under a picture may have (board.show). */ caption: 300 };
/** Too long for the picture: it ends after a whole word, and not on one that only leads to the next. The card beside it has the full text. */
export function shortened(text: string, max: number): string {
	const all = text.replace(/\s+/g, " ").trim();
	if (all.length <= max) return all;
	const words = all.slice(0, max).split(" ").slice(0, -1);
	while (words.length > 1 && /^(?:\p{L}{1,2}|dla|nad|pod|bez|przez|przed|oraz|albo|jak|czy|the|and|for|with|from|into|that)$/iu.test(words.at(-1)!)) words.pop();
	return `${words.length ? words.join(" ").replace(/[\s,.;:–—(-]+$/u, "") : all.slice(0, max - 1)}…`;
}
/** As many whole sentences as there is room for. */
function sentences(text: string, max: number): string {
	let out = "";
	for (const s of text.replace(/\s+/g, " ").trim().split(/(?<=[.!?…]["”)]?) /)) { if (out.length + s.length + 1 > max) break; out += `${out && " "}${s}`; }
	return out || shortened(text, max);
}
/** The built-in box made for analogies. Its parameters are known, so drawing one needs no model, and nobody but this function
 * sees that a text does not fit. A link that is too long says less than the plain word for it. */
export const bridge = (a: Analogy, lesson: string) => ({ box: "analogy_bridge", caption: sentences(a.text, FITS.caption), params: {
	title: "", known: shortened(a.anchorName, FITS.head), new: shortened(lesson, FITS.head), known_parts: a.maps.map((m) => shortened(m.known, FITS.part)), new_parts: a.maps.map((m) => shortened(m.fresh, FITS.part)),
	links: a.maps.map((m) => (m.link && m.link.length <= FITS.link ? m.link : t("likeness"))), break_at: 0, breaks: shortened(a.breaks, FITS.breaks),
} });

const remembered = new Map<string, PanelTab>(); // per page, for this window only
export function mountPanel(root: HTMLElement, deps: { api: Api; ui: PluginUi; context: PluginSidePanelContext; openSettings(place?: Problem["goTo"]): void; lesson(): Lesson | undefined }, life: Life): Panel {
	const { api, ui, context } = deps;
	const chatId = context.surface === "session" ? context.sessionId : undefined, pageKey = chatId ?? context.surface;
	const lesson = context.surface === "session" && context.view.title.trim() || t("newThing");
	const names: { key: PanelTab; label: string }[] = [...(chatId ? [{ key: "board" as const, label: t("board") }] : []), { key: "context", label: t("context") }, { key: "byproduct", label: t("byproduct") }];
	let now: PanelTab = remembered.get(pageKey) ?? names[0]!.key;
	const shell: Shell = { goTo(place) { if (place === "context" || place === "byproduct") open(place); else deps.openSettings(place); } };
	const bar = tabs(names, (key) => open(key));
	const pages = Object.fromEntries(names.map(({ key, label }) => [key, h("div", { class: `mfc-page mfc-page-${key}`, role: "tabpanel", aria: { label }, hidden: true })])) as unknown as Record<PanelTab, HTMLElement>;
	const page = h("div", { class: "mfc mfc-panel" }, bar.bar, ...names.map(({ key }) => pages[key]));
	root.append(page); paper(page, life);
	walkWithKeys(root, ui, life); holdEscape(root, life, () => false);

	const board = chatId ? mountBoard(pages.board, { api, ui, shell, scope: chatId, place: "panel", lesson: deps.lesson }, life) : undefined;
	mountContext(pages.context, { api, ui, shell, chatId, ...(board ? { showAnalogy: (a: Analogy) => { open("board"); void board.show([bridge(a, lesson)], a.anchorName, "analogy"); } } : {}) }, life);
	const byproduct = mountByproduct(pages.byproduct, { api, ui, shell, chatId, looking: () => now === "byproduct" && root.isConnected && !document.hidden && root.getClientRects().length > 0 }, life);

	// Signs on the tabs: a number for finds, a dot while a context is on.
	const paintContext = async () => { try { bar.mark("context", (await api.call("context.list")).packs.some((p) => p.on), t("contextOn")); } catch { /* The tab itself says what is wrong. */ } };
	void paintContext(); life.own(api.on("context.changed", (hint) => bar.mark("context", hint.anyOn, t("contextOn"))));
	if (chatId) {
		const paintFresh = (n: number) => bar.count("byproduct", now === "byproduct" ? 0 : n, t("newFinds", { n }));
		api.call("byproduct.get", { chatId }).then((s) => { if (!life.over) paintFresh(s.fresh); }, () => {});
		life.own(api.on("byproduct.changed", (hint) => { if (hint.chatId === chatId) paintFresh(hint.fresh); }));
	}

	function open(tab: PanelTab, focus = false) {
		if (!pages[tab]) return;
		if (now === "byproduct" && tab !== now) byproduct.leave();
		now = tab; remembered.set(pageKey, tab); bar.select(tab);
		for (const { key } of names) pages[key].hidden = key !== tab;
		if (tab === "byproduct") { bar.count("byproduct", 0, ""); void byproduct.look(); }
		if (focus && tab === "board") board?.focus();
	}
	open(now);
	return { open, board, pageKey };
}
