import type { Life } from "./dom.ts";

/** "Bigger" beside the lesson: the app's own side panel gets wider and the lesson flows on beside it,
 * so nothing is ever covered. A plugin cannot ask for a width, so we pull the panel's edge the way a mouse
 * would. The app then keeps the size and remembers it, and the learner can change it as ever. */
export interface WidePanel {
	/** The panel is wide enough for the wide picture already, by the button or by hand. */
	readonly on: boolean;
	/** False: this app or this screen has no room for it. */
	toggle(): Promise<boolean>;
	onChange(listener: () => void): () => void;
}
/** The app's first width, and the smallest one that holds the wide picture with its margins. */
export const NARROW = 352, WIDE = 550;
/** `total`: what lesson and panel share. Undefined: the lesson would become too narrow to read. */
export function widthFor(total: number): number | undefined {
	const width = Math.min(860, Math.max(WIDE, Math.round(total * 0.54)));
	return total - width >= 400 ? width : undefined;
}
const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
function pull(edge: HTMLElement, by: number): void {
	const { left, top } = edge.getBoundingClientRect(), at = (x: number) => ({ bubbles: true, cancelable: true, pointerId: 7717, isPrimary: true, button: 0, clientX: left + x, clientY: top + 40 });
	// A pulled edge has no real pointer to capture.
	edge.setPointerCapture = () => {};
	try {
		edge.dispatchEvent(new PointerEvent("pointerdown", { ...at(0), buttons: 1 }));
		edge.dispatchEvent(new PointerEvent("pointermove", { ...at(by), buttons: 1 }));
		edge.dispatchEvent(new PointerEvent("pointerup", at(by)));
	} finally { delete (edge as Partial<HTMLElement>).setPointerCapture; }
}
/** What the learner had before, for the way back. */
let before = NARROW;
export function openWidePanel(content: HTMLElement, life: Life): WidePanel {
	const listeners = new Set<() => void>();
	const panel = () => content.closest<HTMLElement>("[data-right-panel]"), width = () => panel()?.getBoundingClientRect().width ?? 0;
	const wide = () => width() >= WIDE - 1;
	let was = false;
	const sizes = new ResizeObserver(() => { const now = wide(); if (now === was || !width()) return; was = now; for (const listener of [...listeners]) listener(); });
	sizes.observe(content); life.own(() => sizes.disconnect());
	return {
		get on() { return wide(); },
		async toggle() {
			const aside = panel(), edge = aside?.querySelector<HTMLElement>(':scope > [role="separator"]'), now = width();
			if (!aside || !edge) return false;
			const want = wide() ? before : widthFor(aside.parentElement!.clientWidth);
			if (!want) return false;
			if (!wide()) before = Math.round(now);
			pull(edge, now - want);
			await nextFrame();
			return Math.abs(width() - want) < 4;
		},
		onChange(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
	};
}
