import type { PluginActionContext, PluginCleanup, PluginFrontendContext, PluginSessionShape, PluginSurfaceTarget } from "learnharness-plugin-api";
import { HOME_SCOPE, type Problem } from "../shared/types.ts";
import { createApi } from "./api.ts";
import { button, h, Life } from "./dom.ts";
import { mountContextPage, mountHome } from "./home.ts";
import type { BigWindow, BoardView } from "./board-view.ts";
import { mountBoardWindow } from "./board-window.ts";
import { icons } from "./icons.ts";
import { getLang, setLang, t } from "./i18n.ts";
import { lessonNow, type Lesson } from "./lesson.ts";
import { mountPanel, type Panel, type PanelTab } from "./panel.ts";
import type { Shell } from "./ui.ts";
import { mountSettings } from "./settings-page.ts";
import { registerToolCards } from "./tool-cards.ts";

/** The app remembers open panels, windows and shortcuts by these ids: do not rename them. */
export const IDS = { boardView: "board", contextView: "context", openContext: "open-context", boardWindow: "board-window", panel: "companion", openPanel: "open-companion", openBoard: "open-board", talk: "talk-to-board", panelButton: "companion-button", showSelection: "show-on-board" } as const;

/** Runs once per window. */
export async function activate(ctx: PluginFrontendContext): Promise<PluginCleanup> {
	const life = new Life(ctx.signal), api = createApi(ctx), ui = ctx.ui;
	try { setLang((await api.call("settings.get", { browserLang: navigator.language })).lang); }
	catch { /* The browser's language stays; each part reports its own problems. */ }

	// ---------------------------------------------------------------- places
	let settingsPlace: Problem["goTo"];
	const openSettings = (place?: Problem["goTo"]) => { settingsPlace = place; ctx.app.openSettings(); };

	/** The panels alive in this window, by page, and what to do in one that is still opening. */
	const panels = new Map<string, Panel>(), waiting = new Map<string, (panel: Panel) => void>();
	let home: BoardView | undefined;
	/** Live readers of the open lesson, from the top bar: what the tutor has said by now. */
	const lessons = new Map<string, () => PluginActionContext | undefined>();
	const lessonOf = (chatId: string, first?: Parameters<typeof lessonNow>[0]) => (): Lesson | undefined => {
		const now = lessons.get(chatId)?.(), view = now?.surface === "session" && now.sessionId === chatId ? now.view : first;
		try { return view && lessonNow(view); } catch { return undefined; }
	};

	// The large window shows the board of its page. While it is there, the panel steps aside.
	const windows = new Map<string, BoardView>(), windowListeners = new Set<() => void>();
	let clicked = "";
	const tellWindows = () => { for (const listener of [...windowListeners]) listener(); };
	const bigWindow = ctx.registerPageWindow({ id: IDS.boardWindow, title: t("board"), presentation: "floating", dockable: true, mount(container, context) {
		const mine = new Life(context.signal), chatId = context.surface === "session" ? context.sessionId : undefined, pageKey = chatId ?? context.surface;
		if (!chatId && context.surface !== "plugin-view") { container.append(h("p", { class: "mfc mfc-hint" }, t("windowNoBoard"))); return () => { mine.end(); container.replaceChildren(); }; }
		const fresh = clicked === pageKey; clicked = "";
		const view = mountBoardWindow(container, { api, ui, shell: shellFor(pageKey), scope: chatId ?? HOME_SCOPE, fresh, ...(chatId ? { lesson: lessonOf(chatId, context.surface === "session" ? context.view : undefined) } : {}) }, mine);
		windows.set(pageKey, view); tellWindows();
		return () => { mine.end(); if (windows.get(pageKey) === view) { windows.delete(pageKey); tellWindows(); } };
	} });
	const bigFor = (pageKey: string, target?: PluginSurfaceTarget): BigWindow => ({
		open() { clicked = pageKey; if (target) bigWindow.open(target); else bigWindow.open(); },
		close() { if (target) bigWindow.close(target); else bigWindow.close(); },
		get isOpen() { return windows.has(pageKey); },
		onChange(listener) { windowListeners.add(listener); return () => { windowListeners.delete(listener); }; },
	});
	const shellFor = (pageKey: string): Shell => ({ goTo(place) { if (place === "context" || place === "byproduct") inPanel(pageKey, undefined, (p) => p.open(place)); else openSettings(place); } });
	const panel = ctx.registerSidePanel({
		id: IDS.panel, title: t("open"),
		mount(container, context) {
			const mine = new Life(context.signal), made = mountPanel(container, { api, ui, context, openSettings, big: bigFor(context.surface === "session" ? context.sessionId : context.surface, context.surfaceTarget),
				lesson: context.surface === "session" ? lessonOf(context.sessionId, context.view) : () => undefined }, mine);
			panels.set(made.pageKey, made);
			const next = waiting.get(made.pageKey); waiting.delete(made.pageKey); next?.(made);
			return () => { mine.end(); if (panels.get(made.pageKey) === made) panels.delete(made.pageKey); container.replaceChildren(); };
		},
	});
	function inPanel(pageKey: string, target: PluginSurfaceTarget | undefined, run: (panel: Panel) => void) {
		const now = panels.get(pageKey);
		if (!now) waiting.set(pageKey, run);
		if (target) panel.open(target); else panel.open();
		if (now) run(now);
	}
	const openTab = (tab: PanelTab | undefined) => (p: Panel) => { if (tab) p.open(tab); };

	ctx.registerView({ id: IDS.boardView, name: t("board"), mount(container, signal) {
		const mine = new Life(signal);
		home = mountHome(container, { api, ui, shell: shellFor("plugin-view"), big: bigFor("plugin-view"), openContext: () => ctx.app.openView(IDS.contextView) }, mine);
		const own = home;
		return () => { mine.end(); if (home === own) home = undefined; };
	} });
	ctx.registerView({ id: IDS.contextView, name: t("context"), mount(container, signal) {
		const mine = new Life(signal);
		mountContextPage(container, { api, ui, shell: { goTo(place) { if (place !== "context") openSettings(place); } } }, mine);
		return () => mine.end();
	} });
	ctx.registerSettings((container: HTMLElement, signal: AbortSignal) => {
		const mine = new Life(signal), place = settingsPlace; settingsPlace = undefined;
		mountSettings(container, { api, ui, place }, mine);
		return () => mine.end();
	});
	registerToolCards(ctx, api, { goTo: (place) => { if (place === "context" || place === "byproduct") panel.open(); else openSettings(place); } }, () => { panel.open(); for (const p of panels.values()) p.open("board"); });

	// ---------------------------------------------------------------- buttons, shortcuts, selection
	// Released 0.9.3 does not know "free" and refuses a whole registration that names it.
	const withFree = (register: (sessions: PluginSessionShape[]) => () => void): () => void => {
		try { return register(["teaching", "practice", "free"]); } catch { return register(["teaching", "practice"]); }
	};
	/** The board next to this page, or the board page itself. */
	const board = (context: PluginActionContext, run: (view: BoardView) => void) => {
		const large = windows.get(context.surface === "session" ? context.sessionId : context.surface);
		if (large) run(large);
		else if (context.surface === "session") inPanel(context.sessionId, context.surfaceTarget, (p) => { p.open("board"); if (p.board) run(p.board); });
		else if (home && context.surface === "plugin-view") run(home);
		else ctx.app.openView(IDS.boardView);
	};
	/** Names are captured when registered, so a new language registers them again. */
	function registerActions(): () => void {
		const offs = [
			withFree((sessions) => ctx.registerAction({ id: IDS.openPanel, name: t("open"), icon: icons.companion, shortcut: { scope: { sessions, views: [IDS.boardView] }, defaultBinding: "mod+shift+k" },
				run(context) { if (context.surface === "session") inPanel(context.sessionId, context.surfaceTarget, openTab(undefined)); else inPanel("plugin-view", undefined, openTab(undefined)); } })),
			ctx.registerAction({ id: IDS.openBoard, name: t("board"), icon: icons.board, shortcut: { scope: "app", defaultBinding: "mod+shift+o" },
				run(context) { if (context.placement === "sidebar") ctx.app.openView(IDS.boardView); else board(context, (view) => view.focus()); } }),
			ctx.placeAction({ id: IDS.openBoard, actionId: IDS.openBoard, location: "sidebar" }),
			// The name is the state: whether a context is on is known before a lesson starts.
			ctx.registerAction({ id: IDS.openContext, name: contextName === undefined ? t("context") : contextName ? t("contextNamed", { name: contextName }) : t("contextOffNow"), icon: icons.companion, run: () => ctx.app.openView(IDS.contextView) }),
			ctx.placeAction({ id: IDS.openContext, actionId: IDS.openContext, location: "sidebar" }),
			withFree((sessions) => ctx.registerAction({ id: IDS.talk, name: t("talk"), icon: icons.board, shortcut: { scope: { sessions, views: [IDS.boardView] }, defaultBinding: "mod+shift+y" }, run(context) { board(context, (view) => view.talk()); } })),
			withFree((sessions) => ctx.registerTopBarItem({ id: IDS.panelButton, label: t("open"), sessions, views: [IDS.boardView], width: 52, mount: mountTopButton })),
			ctx.registerSelectionAction({ id: IDS.showSelection, name: t("showSelection"), icon: icons.board, otherPluginSessions: true,
				run(selection) {
					const about = (selection.markdown ?? selection.text).slice(0, 6000), text = selection.text.replace(/\s+/g, " ").trim().slice(0, 400);
					inPanel(selection.sessionId, selection.surfaceTarget, (p) => { p.open("board"); void p.board?.ask(text, "selection", { about }); });
				} }),
		];
		return () => { for (const off of offs) off(); };
	}
	/** One button with one count. It never moves, blinks or speaks (O5). */
	function mountTopButton(container: HTMLElement, context: { signal: AbortSignal; surfaceTarget: PluginSurfaceTarget; readContext(): PluginActionContext | undefined }): () => void {
		const mine = new Life(context.signal), now = context.readContext(), chatId = now?.surface === "session" ? now.sessionId : undefined;
		const count = h("span", { class: "mfc-top-count", hidden: true });
		/** The number was the reason to press: it leads to what it counts. */
		let finds = 0;
		const open = button({ label: t("open"), icon: "companion", iconOnly: true, kind: "quiet", id: "companion", run: () => inPanel(chatId ?? "plugin-view", context.surfaceTarget, openTab(finds ? "byproduct" : undefined)) });
		const root = h("div", { class: "mfc mfc-top" }, open, count);
		container.append(root);
		if (chatId) {
			const read0 = () => context.readContext(); lessons.set(chatId, read0);
			mine.own(() => { if (lessons.get(chatId) === read0) lessons.delete(chatId); });
			const paint = (n: number) => { finds = n; count.hidden = !n; count.textContent = n > 99 ? "99+" : String(n); open.title = n ? `${t("open")} · ${t("newFinds", { n })}` : t("open"); open.setAttribute("aria-label", open.title); };
			const read = () => api.call("byproduct.get", { chatId }).then((s) => { if (!mine.over) paint(s.fresh); }, () => {});
			mine.own(api.on("byproduct.changed", (hint) => { if (hint.chatId === chatId) paint(hint.fresh); }));
			mine.own(api.onResync(read)); void read();
		}
		return () => { mine.end(); root.remove(); };
	}

	let contextName: string | undefined;
	let unregister = registerActions();
	const readContexts = async () => {
		let name: string | undefined;
		try { name = (await api.call("context.list")).packs.filter((p) => p.on).map((p) => p.name || t("unnamed")).join(", "); } catch { return; }
		if (life.over || name === contextName) return;
		contextName = name; unregister(); unregister = registerActions();
	};
	life.own(api.on("context.changed", () => void readContexts())); life.own(api.onResync(() => void readContexts())); void readContexts();
	life.own(api.on("settings.changed", ({ lang }) => { if (lang === getLang()) return; setLang(lang); unregister(); unregister = registerActions(); }));
	return () => { unregister(); life.end(); };
}
