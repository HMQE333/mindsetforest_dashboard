/** The app opens every plugin window at 480 x 360 and offers no other size, which is smaller than the
 * picture in the panel. So the first time we pull its own corners for the learner, the way a mouse
 * would: the app then keeps the size, remembers it, and the learner can change it as ever. If the app
 * changes how its windows work, nothing happens and the window stays small. */
const DEFAULT = { width: 480, height: 360 };
export function roomyFrame(screen: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
	const width = Math.min(760, Math.max(480, Math.round(screen.width * 0.52))), height = Math.min(screen.height - 72, Math.round((width - 26) * 9 / 16) + 250);
	return { x: screen.width - width - 16, y: Math.max(56, Math.round((screen.height - height) / 2)), width, height };
}
const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
function pull(handle: HTMLElement, by: { x: number; y: number }): void {
	const { left, top } = handle.getBoundingClientRect(), at = (x: number, y: number) => ({ bubbles: true, cancelable: true, pointerId: 7717, isPrimary: true, button: 0, clientX: left + x, clientY: top + y });
	// A pulled corner has no real pointer to capture.
	handle.setPointerCapture = () => {};
	try {
		handle.dispatchEvent(new PointerEvent("pointerdown", { ...at(0, 0), buttons: 1 }));
		handle.dispatchEvent(new PointerEvent("pointermove", { ...at(by.x, by.y), buttons: 1 }));
		handle.dispatchEvent(new PointerEvent("pointerup", at(by.x, by.y)));
	} finally { delete (handle as Partial<HTMLElement>).setPointerCapture; }
}
export async function makeRoomy(content: HTMLElement): Promise<void> {
	try {
		await nextFrame();
		const box = content.closest<HTMLElement>("[data-lh-floating-window]");
		if (!box) return; // Pinned beside the lesson: the app's panel has its own width.
		const now = box.getBoundingClientRect();
		if (Math.abs(now.width - DEFAULT.width) > 2 || Math.abs(now.height - DEFAULT.height) > 2) return; // The learner's own size.
		const want = roomyFrame({ width: innerWidth, height: innerHeight });
		const corner = (edge: string) => box.querySelector<HTMLElement>(`[data-floating-resize="${edge}"]`);
		const se = corner("se"), nw = corner("nw");
		if (!se || !nw) return;
		pull(se, { x: want.x + want.width - now.right, y: want.y + want.height - now.bottom });
		await nextFrame();
		pull(nw, { x: want.x - now.left, y: want.y - now.top });
	} catch (error) { console.warn("[mindsetforest-companion] the window keeps its first size:", error); }
}
