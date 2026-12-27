import type { PluginUi } from "learnharness-plugin-api";
import { icons, type IconName } from "./icons.ts";

/** Everything one mount owns: listeners, timers, host widgets, blob URLs. Ends with its parent. */
export class Life {
	readonly #end = new AbortController();
	readonly signal = this.#end.signal;
	readonly #cleanups = new Set<() => void>();
	constructor(parent?: AbortSignal) {
		if (parent?.aborted) this.end();
		else parent?.addEventListener("abort", this.end, { once: true, signal: this.signal });
	}
	get over(): boolean { return this.signal.aborted; }
	own<T extends (() => void) | { dispose(): void }>(thing: T): T {
		const release: () => void = "dispose" in thing ? () => thing.dispose() : thing;
		if (this.over) release(); else this.#cleanups.add(release);
		return thing;
	}
	child(): Life { return new Life(this.signal); }
	after(ms: number, run: () => void): () => void {
		const timer = setTimeout(() => { if (!this.over) run(); }, ms);
		const stop = () => { clearTimeout(timer); this.#cleanups.delete(stop); };
		this.own(stop);
		return stop;
	}
	end = (): void => {
		if (this.over) return;
		this.#end.abort();
		for (const release of [...this.#cleanups]) { try { release(); } catch (error) { console.error(error); } }
		this.#cleanups.clear();
	};
}

type Child = Node | string | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> = Omit<Partial<HTMLElementTagNameMap[K]>, "style" | "children"> & {
	class?: string; data?: Record<string, string>; aria?: Record<string, string>; role?: string; on?: Partial<Record<keyof HTMLElementEventMap, (event: any) => void>>;
};
/** Text always goes in as text: nothing from a model or a note is ever parsed as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props<K>, ...children: Child[]): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	const { class: className, data, aria, role, on, ...rest } = (props ?? {}) as Props<"div">;
	if (className) node.className = className;
	if (role) node.setAttribute("role", role);
	for (const [key, value] of Object.entries(data ?? {})) node.dataset[key] = value;
	for (const [key, value] of Object.entries(aria ?? {})) node.setAttribute(`aria-${key}`, value);
	for (const [name, listener] of Object.entries(on ?? {})) node.addEventListener(name, listener as EventListener);
	Object.assign(node, rest);
	put(node, ...children);
	return node;
}
export function put(parent: Element, ...children: Child[]): void {
	parent.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
}
export function fill(parent: Element, ...children: Child[]): void { parent.replaceChildren(); put(parent, ...children); }

export function icon(name: IconName): SVGSVGElement {
	const holder = document.createElement("template");
	holder.innerHTML = icons[name];
	return holder.content.firstElementChild as SVGSVGElement;
}

export interface ButtonOptions {
	label: string;
	icon?: IconName;
	/** The label becomes the tooltip and the accessible name. */
	iconOnly?: boolean;
	kind?: "primary" | "plain" | "quiet" | "danger";
	pressed?: boolean;
	disabled?: boolean;
	title?: string;
	id?: string;
	run(event: MouseEvent): void | Promise<void>;
}
export interface Button extends HTMLButtonElement { set(change: Partial<Omit<ButtonOptions, "run">>): void }
/** Same look as the app's own buttons. One click at a time: it waits for `run` to settle. */
export function button(options: ButtonOptions): Button {
	const now = { ...options };
	const node = h("button", { type: "button" }) as Button;
	let busy = false;
	const paint = () => {
		node.className = `mfc-button mfc-${now.kind ?? "plain"}${now.iconOnly ? " mfc-icon-only" : ""}`;
		fill(node, now.icon && icon(now.icon), !now.iconOnly && h("span", {}, now.label));
		if (now.iconOnly) node.setAttribute("aria-label", now.label);
		node.title = now.title ?? (now.iconOnly ? now.label : "");
		if (now.pressed !== undefined) node.setAttribute("aria-pressed", String(now.pressed));
		node.disabled = !!now.disabled;
		if (now.id) node.dataset.id = now.id;
	};
	node.set = (change) => { Object.assign(now, change); paint(); };
	node.addEventListener("click", async (event) => {
		event.stopPropagation();
		if (busy) return;
		busy = true; node.setAttribute("aria-busy", "true");
		try { await options.run(event); } finally { busy = false; node.removeAttribute("aria-busy"); }
	});
	paint();
	return node;
}
/** A button that asks again in place instead of opening a dialog. */
export function sureButton(life: Life, options: ButtonOptions & { sure: string }): Button {
	let armed = false, disarm = () => {};
	const node = button({ ...options, async run(event) {
		if (!armed) {
			armed = true; node.set({ label: options.sure, kind: "danger", iconOnly: false });
			disarm = life.after(4000, () => { armed = false; node.set({ label: options.label, kind: options.kind, iconOnly: options.iconOnly }); });
			return;
		}
		disarm(); armed = false;
		node.set({ label: options.label, kind: options.kind, iconOnly: options.iconOnly });
		await options.run(event);
	} });
	return node;
}

/** Words that change under the reader's eyes: the old ones fade out, the new ones fade in, and nothing blinks
 * however often this is called. Words about something else (`of`) are simply put there.
 * Returns true when words about the same thing were replaced. */
export function rewriter(node: HTMLElement, life: Life): (words: string, of: string, put: () => void) => boolean {
	let was: { words: string; of: string } | undefined, stop: (() => void) | undefined;
	return (words, of, put) => {
		const before = was; was = { words, of };
		if (before?.words === words && before.of === of) return false;
		const same = !!before?.words && before.of === of && !!words;
		stop?.(); stop = undefined; node.classList.remove("mfc-fading");
		if (!same || matchMedia("(prefers-reduced-motion: reduce)").matches) { put(); return same; }
		node.classList.add("mfc-fading");
		stop = life.after(220, () => { stop = undefined; put(); node.classList.remove("mfc-fading"); });
		return true;
	};
}

const FOCUSABLE = 'summary, button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [contenteditable="true"], [contenteditable="plaintext-only"], [tabindex="0"]';
/** Chrome gives a control inside a closed <details> a box although nobody can see or focus it. */
const reachable = (node: HTMLElement) => node.getClientRects().length > 0 && (node.checkVisibility?.({ visibilityProperty: true, contentVisibilityAuto: true }) ?? true);
export function focusables(root: HTMLElement): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => (node.tabIndex >= 0 || node.isContentEditable) && reachable(node));
}
const typing = (node: HTMLElement) => node.isContentEditable || node.tagName === "TEXTAREA" || (node.tagName === "INPUT" && !["range", "checkbox", "radio", "button"].includes((node as HTMLInputElement).type));

/** LearnHarness turns the browser's Tab off everywhere. So Up and Down walk through our controls,
 * and Tab leaves a text field (the app lets an editor claim it). */
export function walkWithKeys(root: HTMLElement, ui: PluginUi, life: Life): void {
	const step = (from: HTMLElement, by: number) => {
		const all = focusables(root), at = all.indexOf(from);
		if (at === -1) return false;
		// Whatever refuses the focus (inert, covered) must not stop the walk.
		for (let i = at + by; all[i]; i += by) {
			all[i]!.focus();
			if (document.activeElement === all[i]) { all[i]!.scrollIntoView({ block: "nearest" }); return true; }
		}
		from.focus();
		return false;
	};
	root.addEventListener("keydown", (event) => {
		if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		const target = event.target as HTMLElement;
		if (typing(target) || target.getAttribute("aria-expanded") === "true") return;
		event.preventDefault(); event.stopPropagation();
		step(target, event.key === "ArrowDown" ? 1 : -1);
	}, { capture: true, signal: life.signal });
	const claimed = new WeakSet<HTMLElement>();
	root.addEventListener("focusin", (event) => {
		const target = event.target as HTMLElement;
		if (!typing(target) || claimed.has(target) || typeof ui.registerEditorTabHandler !== "function") return;
		claimed.add(target);
		try { life.own(ui.registerEditorTabHandler(target, (key) => step(target, key.shiftKey ? -1 : 1), { signal: life.signal })); }
		catch { /* An app without it: the arrows still work from every other control. */ }
	}, { signal: life.signal });
}

/** Escape in a side panel closes the whole panel, and with it whatever was being typed. So in our fields it
 * does only what it can do there: `inner` closes the one thing standing open, a search is cleared. */
export function holdEscape(root: HTMLElement, life: Life, inner: () => boolean): void {
	root.addEventListener("keydown", (event) => {
		const target = event.target as HTMLElement;
		if (event.key !== "Escape" || event.defaultPrevented || target.getAttribute("aria-expanded") === "true") return;
		if (target instanceof HTMLInputElement && target.type === "search" && target.value) { target.value = ""; target.dispatchEvent(new Event("input", { bubbles: true })); }
		else if (!inner() && !typing(target)) return;
		event.preventDefault();
	}, { signal: life.signal });
}

/** Tabs with Left/Right/Home/End. Pages stay mounted, so drafts and scroll positions survive. */
export function tabs<K extends string>(names: { key: K; label: string }[], choose: (key: K) => void): { bar: HTMLElement; select(key: K): void; count(key: K, n: number, title: string): void; mark(key: K, on: boolean, title: string): void } {
	const bar = h("div", { class: "mfc-tabs", role: "tablist" });
	const made = new Map<K, HTMLButtonElement>();
	for (const { key, label } of names) {
		const tab = h("button", { type: "button", role: "tab", class: "mfc-tab", data: { tab: key }, on: { click: () => choose(key) } }, h("span", {}, label), h("span", { class: "mfc-tab-count" }));
		made.set(key, tab); bar.append(tab);
	}
	bar.addEventListener("keydown", (event) => {
		const all = [...made.keys()], at = all.findIndex((key) => made.get(key) === event.target);
		const to = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : -1;
		if (at === -1 || !all[to]) return;
		event.preventDefault(); event.stopPropagation();
		choose(all[to]); made.get(all[to])!.focus();
	});
	const badge = (key: K, text: string, title: string, dot: boolean) => {
		const spot = made.get(key)!.lastElementChild as HTMLElement;
		spot.textContent = text; spot.title = title; spot.classList.toggle("mfc-dot", dot);
	};
	return {
		bar,
		select(key) { for (const [name, tab] of made) { tab.setAttribute("aria-selected", String(name === key)); tab.tabIndex = name === key ? 0 : -1; } },
		count: (key, n, title) => badge(key, n ? String(n) : "", n ? title : "", false),
		mark: (key, on, title) => badge(key, "", on ? title : "", on),
	};
}
