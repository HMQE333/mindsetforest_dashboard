import type { PluginUi } from "learnharness-plugin-api";
import type { Api } from "./api.ts";
import { mountBoard, type BoardView } from "./board-view.ts";
import { h, walkWithKeys, type Life } from "./dom.ts";
import type { Lesson } from "./lesson.ts";
import type { Shell } from "./ui.ts";
import { makeRoomy } from "./window-size.ts";

/** The same live board, large, over the lesson: picture, transport, sliders, one line to speak or type. */
export function mountBoardWindow(root: HTMLElement, deps: { api: Api; ui: PluginUi; shell: Shell; scope: string; lesson?(): Lesson | undefined; /** Opened by a click, not restored with the page. */ fresh: boolean }, life: Life): BoardView {
	const page = h("div", { class: "mfc mfc-window" });
	root.append(page); life.own(() => page.remove());
	// The app gives its content no height, only a scrolling frame around it: take that frame's.
	const frame = (() => { for (let n = root.parentElement; n; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowY)) return n; })();
	if (frame) { const fit = new ResizeObserver(() => { page.style.height = `${frame.clientHeight}px`; }); fit.observe(frame); life.own(() => fit.disconnect()); }
	walkWithKeys(page, deps.ui, life);
	const view = mountBoard(page, { ...deps, place: "window" }, life);
	if (deps.fresh) void makeRoomy(page);
	return view;
}
