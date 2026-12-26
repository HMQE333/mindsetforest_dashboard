import type { PluginActionContext, PluginCleanup, PluginFrontendContext, PluginSessionShape, PluginSurfaceTarget } from "learnharness-plugin-api";
import type { Problem } from "../shared/types.ts";
import { createApi } from "./api.ts";
import { button, h, Life } from "./dom.ts";
import { mountHome } from "./home.ts";
import type { BoardView } from "./board-view.ts";
import { icons } from "./icons.ts";
import { getLang, setLang, t } from "./i18n.ts";
import { mountPanel, type Panel, type PanelTab } from "./panel.ts";
import { mountSettings } from "./settings-page.ts";
import { registerToolCards } from "./tool-cards.ts";

/** The app remembers open panels, windows and shortcuts by these ids: do not rename them. */
export const IDS = { boardView: "board", panel: "companion", openPanel: "open-companion", openBoard: "open-board", talk: "talk-to-board", panelButton: "companion-button", showSelection: "show-on-board" } as const;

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
	const panel = ctx.registerSidePanel({
		id: IDS.panel, title: t("open"),
		mount(container, context) {
			const mine = new Life(context.signal), made = mountPanel(container, { api, ui, context, openSettings }, mine);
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
	const openTab = (tab: PanelTab | undefined, focus: boolean) => (p: Panel) => { if (tab) p.open(tab, focus); else if (focus) p.open("board", true); };

	ctx.registerView({ id: IDS.boardView, name: t("board"), mount(container, signal) {
		const mine = new Life(signal);
		home = mountHome(container, { api, ui, shell: { goTo(place) {
			if (place === "context" || place === "byproduct") inPanel("plugin-view", undefined, (p) => p.open(place)); else openSettings(place);
		} } }, mine);
		const own = home;
		return () => { mine.end(); if (home === own) home = undefined; };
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
		if (context.surface === "session") inPanel(context.sessionId, context.surfaceTarget, (p) => { p.open("board"); if (p.board) run(p.board); });
		else if (home && context.surface === "plugin-view") run(home);
		else ctx.app.openView(IDS.boardView);
	};
	/** Names are captured when registered, so a new language registers them again. */
	function registerActions(): () => void {
		const offs = [
			withFree((sessions) => ctx.registerAction({ id: IDS.openPanel, name: t("open"), icon: icons.companion, shortcut: { scope: { sessions, views: [IDS.boardView] }, defaultBinding: "mod+shift+k" },
				run(context) { if (context.surface === "session") inPanel(context.sessionId, context.surfaceTarget, openTab(undefined, false)); else inPanel("plugin-view", undefined, openTab(undefined, false)); } })),
			ctx.registerAction({ id: IDS.openBoard, name: t("board"), icon: icons.board, shortcut: { scope: "app", defaultBinding: "mod+shift+o" },
				run(context) { if (context.placement === "sidebar") ctx.app.openView(IDS.boardView); else board(context, (view) => view.focus()); } }),
			ctx.placeAction({ id: IDS.openBoard, actionId: IDS.openBoard, location: "sidebar" }),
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
		const open = button({ label: t("open"), icon: "companion", iconOnly: true, kind: "quiet", id: "companion", run: () => inPanel(chatId ?? "plugin-view", context.surfaceTarget, openTab(undefined, false)) });
		const root = h("div", { class: "mfc mfc-top" }, open, count);
		container.append(root);
		if (chatId) {
			const paint = (n: number) => { count.hidden = !n; count.textContent = n > 99 ? "99+" : String(n); open.title = n ? `${t("open")} · ${t("newFinds", { n })}` : t("open"); open.setAttribute("aria-label", open.title); };
			const read = () => api.call("byproduct.get", { chatId }).then((s) => { if (!mine.over) paint(s.fresh); }, () => {});
			mine.own(api.on("byproduct.changed", (hint) => { if (hint.chatId === chatId) paint(hint.fresh); }));
			mine.own(api.onResync(read)); void read();
		}
		return () => { mine.end(); root.remove(); };
	}

	let unregister = registerActions();
	life.own(api.on("settings.changed", ({ lang }) => { if (lang === getLang()) return; setLang(lang); unregister(); unregister = registerActions(); }));
	return () => { unregister(); life.end(); };
}
