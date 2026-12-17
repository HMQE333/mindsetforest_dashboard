import { useRef, type PointerEvent, type ReactNode } from "react";
import { colsForDrag, columnPitch, heightForDrag, sameDim, type Dim } from "@/lib/card-geometry";

export type { Dim } from "@/lib/card-geometry";

/** A card's width from md up, as full class names so Tailwind keeps them (12-column grid). */
export const MD_COL_SPAN: Record<number, string> = {
  1: "md:col-span-1", 2: "md:col-span-2", 3: "md:col-span-3", 4: "md:col-span-4",
  5: "md:col-span-5", 6: "md:col-span-6", 7: "md:col-span-7", 8: "md:col-span-8",
  9: "md:col-span-9", 10: "md:col-span-10", 11: "md:col-span-11", 12: "md:col-span-12",
};

type Axis = "x" | "y" | "xy";
type Drag = { axis: Axis; x: number; y: number; width: number; height: number; pitch: number; start: Dim };

interface Props {
  cols: number;
  /** Height in px; null lets the content decide. */
  h: number | null;
  /** Whether the handles show (md and up only, they are hidden below that). */
  enabled: boolean;
  label: string;
  /** Live value while dragging, null when the drag ends. */
  onPreview: (g: Dim | null) => void;
  /** Final value on release. Called only when it differs from where the drag started. */
  onCommit: (g: Dim) => void;
  children: ReactNode;
}

/**
 * Wraps one card and adds resize handles on its right edge (width), bottom edge (height) and
 * corner (both). The width is measured from the parent grid (data-free-grid), so the card's
 * columns follow the pointer. Handles sit above the card's toolbar (z-30).
 */
export default function FreeResize({ cols, h, enabled, label, onPreview, onCommit, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const live = useRef<Dim | null>(null);

  const begin = (axis: Axis) => (e: PointerEvent<HTMLButtonElement>) => {
    const el = root.current;
    const grid = el?.closest<HTMLElement>("[data-free-grid]");
    if (!el || !grid) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    // offsetWidth/Height ignore layout-animation transforms, unlike getBoundingClientRect.
    const start: Dim = { cols, h };
    drag.current = { axis, x: e.clientX, y: e.clientY, width: el.offsetWidth, height: el.offsetHeight, pitch: columnPitch(grid.clientWidth, gap), start };
    live.current = start;
  };

  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const next: Dim = {
      cols: d.axis === "y" ? d.start.cols : colsForDrag(d.width, dx, d.pitch),
      h: d.axis === "x" ? d.start.h : heightForDrag(d.height, dy),
    };
    if (sameDim(next, live.current)) return;
    live.current = next;
    onPreview(next);
  };

  const end = () => {
    const d = drag.current;
    const fin = live.current;
    drag.current = null;
    live.current = null;
    onPreview(null);
    if (d && fin && !sameDim(fin, d.start)) onCommit(fin);
  };

  const cancel = () => {
    drag.current = null;
    live.current = null;
    onPreview(null);
  };

  // Stops the browser from starting a native drag (the reorder drag of the parent card).
  const keepPointer = (e: { preventDefault: () => void }) => e.preventDefault();

  return (
    <div ref={root} className="relative h-full" style={h != null ? { height: h } : undefined}>
      {children}
      {enabled && (
        <>
          <button type="button" aria-label={`Change width of ${label}`} title="Drag to change the width (desktop)"
            onMouseDown={keepPointer} onPointerDown={begin("x")} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel}
            className="absolute inset-y-6 -right-1.5 z-30 hidden w-3 cursor-ew-resize touch-none rounded-full hover:bg-primary/30 md:block" />
          <button type="button" aria-label={`Change height of ${label}`} title="Drag to change the height"
            onMouseDown={keepPointer} onPointerDown={begin("y")} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel}
            className="absolute inset-x-8 -bottom-1.5 z-30 hidden h-3 cursor-ns-resize touch-none rounded-full hover:bg-primary/30 md:block" />
          <button type="button" aria-label={`Resize ${label} by dragging its corner`} title="Drag to change the width and height (desktop)"
            onMouseDown={keepPointer} onPointerDown={begin("xy")} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel}
            className="absolute -bottom-1 -right-1 z-30 hidden h-5 w-5 cursor-nwse-resize touch-none place-items-center rounded-md text-muted-foreground hover:text-foreground md:grid">
            <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden><path d="M9 1 1 9M9 5 5 9" stroke="currentColor" strokeWidth="1.4" fill="none" /></svg>
          </button>
        </>
      )}
    </div>
  );
}
