import type { Theme } from "../shared/types.ts";
import type { Life } from "./dom.ts";

/** Is the page behind us light? Read from its real colour: the app has many themes and may get more. */
export function isLight(css: string): boolean {
	const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
	if (!pen) return false;
	pen.fillStyle = "#000"; pen.fillStyle = css; pen.fillRect(0, 0, 1, 1);
	const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
	return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 140;
}
export const pageTheme = (): Theme => isLight(getComputedStyle(document.documentElement).getPropertyValue("--background").trim() || "#000") ? "light" : "dark";
/** The app puts its colours on <html>, at any moment and without telling plugins. */
export function onTheme(change: (theme: Theme) => void, life: Life): Theme {
	let now = pageTheme();
	const watcher = new MutationObserver(() => { const next = pageTheme(); if (next !== now) { now = next; change(next); } });
	watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
	life.own(() => watcher.disconnect());
	return now;
}
/** The ground of our pictures in this theme, for the empty places around them. */
export function paper(root: HTMLElement, life: Life): void { root.dataset.paper = onTheme((theme) => { root.dataset.paper = theme; }, life); }
