import type { PluginCleanup, PluginFrontendContext } from "learnharness-plugin-api";
import { isProblem } from "../shared/problem.ts";
import { TOOL, type ToolName } from "../shared/types.ts";
import { createApi, type Api } from "./api.ts";
import { setLang, t } from "./i18n.ts";

/** Called once per window. Owned by FRONT, who replaces the bodies below. The ids stay: the app
 * remembers open panels, windows and shortcuts by them. */
export const IDS = { boardView: "board", panel: "companion", openPanel: "open-companion", openBoard: "open-board" } as const;

const boardIcon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21l4-4 4 4"/><path d="M7 13c2-6 4 2 6-2s2-2 4-2"/></svg>';

export async function activate(ctx: PluginFrontendContext): Promise<PluginCleanup> {
	const api = createApi(ctx);
	try { setLang((await api.call("settings.get", { browserLang: navigator.language })).lang); }
	catch { /* The browser's language stays; each part reports its own problems. */ }
	api.on("settings.changed", ({ lang }) => setLang(lang));

	// Companion beside a lesson: context, byproduct and the board of this session.
	const panel = ctx.registerSidePanel({
		id: IDS.panel, title: t("open"),
		mount: (container, { signal }) => placeholder(api, container, signal),
	});
	ctx.registerAction({
		id: IDS.openPanel, name: t("open"),
		shortcut: { scope: { sessions: ["teaching", "practice"] } },
		run: (context) => { if (context.surface === "session") panel.open(context.surfaceTarget); },
	});
	ctx.placeAction({ id: IDS.openPanel, actionId: IDS.openPanel, location: "top-bar", sessions: ["teaching", "practice"], iconOnly: true });

	// The board on its own page, for drawing without a lesson.
	ctx.registerView({ id: IDS.boardView, name: t("board"), mount: (container, signal) => placeholder(api, container, signal) });
	ctx.registerAction({ id: IDS.openBoard, name: t("board"), icon: boardIcon, run: () => ctx.app.openView(IDS.boardView) });
	ctx.placeAction({ id: IDS.openBoard, actionId: IDS.openBoard, location: "sidebar" });

	ctx.registerSettings((container, signal) => placeholder(api, container, signal));

	// One renderer per tutor tool. `tool.output` is ToolDetails[name]; see shared/types.ts.
	const renderTool: Record<ToolName, null> = { show_on_board: null, context_lookup: null, archive_search: null, archive_read: null, archive_save: null };
	for (const toolName of Object.values(TOOL)) {
		if (renderTool[toolName] === null) continue; // Until FRONT adds a mount, the app shows the plain result.
	}
	return () => {};
}

/** SCAFFOLD ONLY: shows that the round trip to the backend works. */
function placeholder(api: Api, container: HTMLElement, signal: AbortSignal): PluginCleanup {
	const root = document.createElement("div");
	root.className = "mfc"; root.dataset.mfcPlaceholder = "";
	root.textContent = t("starting");
	container.append(root);
	api.call("settings.get").then(
		(view) => { if (!signal.aborted) root.textContent = `${t("started")} (${view.version})`; },
		(error) => { if (!signal.aborted) { root.classList.add("mfc-problem"); root.textContent = isProblem(error) ? error.problem.message : String(error); } },
	);
	return () => root.remove();
}
