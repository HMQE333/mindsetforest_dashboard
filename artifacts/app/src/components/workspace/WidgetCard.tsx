import { useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, GripVertical, Maximize2, Minus } from "lucide-react";
import { SIZE_LABEL, SIZE_SPAN, snapSize } from "@/lib/workspace-layout";
import type { WidgetRow } from "@/hooks/useWorkspaceWidgets";
import type { WidgetSize } from "@/lib/workspace-widget-spec";

interface Props {
  row: WidgetRow;
  editing: boolean;
  dragId: string | null;
  setDragId: (id: string | null) => void;
  /** Drop: the dragged widget takes this one's place. */
  onDropFrom: (fromId: string) => void;
  onShift: (by: -1 | 1) => void;
  onResize: () => void;
  /** Set the size directly (drag handle). */
  onResizeTo: (size: WidgetSize) => void;
  onHide: () => void;
  badge?: number;
  children: ReactNode;
}

/** One widget on the grid; in edit mode it wobbles and can be dragged, moved, resized or hidden. */
export default function WidgetCard({ row, editing, dragId, setDragId, onDropFrom, onShift, onResize, onResizeTo, onHide, badge, children }: Props) {
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState<WidgetSize | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number; grid: number } | null>(null);
  // Dragging the corner: the card follows the pointer, and on release it snaps to the nearest preset.
  // Desktop only (12 columns); on smaller screens the size button still cycles.
  const onHandleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const card = wrapRef.current;
    const grid = card?.parentElement?.clientWidth ?? 0;
    if (!card || !grid) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width: card.getBoundingClientRect().width, grid };
    setPreview(row.size);
  };
  const onHandleMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const cols = Math.max(3, Math.min(12, ((d.width + e.clientX - d.x) / d.grid) * 12));
    setPreview(snapSize(cols));
  };
  const onHandleUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && preview && preview !== row.size) onResizeTo(preview);
    setPreview(null);
  };
  const reduce = useReducedMotion();
  const wobble = editing && !reduce && dragId !== row.id;
  const title = row.title;

  return (
    <motion.div layout transition={{ type: "spring", stiffness: 420, damping: 38 }} ref={wrapRef}
      className={`${SIZE_SPAN[preview ?? row.size]} ${dragId === row.id ? "opacity-40" : ""}`}>
      <motion.div
        animate={wobble ? { rotate: [-0.35, 0.35, -0.35] } : { rotate: 0 }}
        transition={wobble ? { duration: 0.5, repeat: Infinity, ease: "easeInOut" } : { duration: 0.15 }}
        className="h-full"
      >
        <div
          draggable={editing}
          onDragStart={(e) => { setDragId(row.id); e.dataTransfer.setData("text/plain", row.id); }}
          onDragEnd={() => { setDragId(null); setOver(false); }}
          onDragOver={(e) => { if (editing && dragId && dragId !== row.id) { e.preventDefault(); setOver(true); } }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (dragId && dragId !== row.id) onDropFrom(dragId);
            setDragId(null);
          }}
          className={`h-full ${editing ? "cursor-grab active:cursor-grabbing" : ""}`}
        >
          <section aria-label={title}
            className={`glass-card relative h-full min-h-[120px] p-4 md:p-5 ${over ? "ring-2 ring-primary/60" : ""} ${editing ? "pb-14" : ""}`}>
            <header className="mb-3.5 flex items-center gap-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full gradient-purple" />
              <h3 className="min-w-0 truncate text-sm font-bold tracking-tight text-foreground/80">{title}</h3>
              {!!badge && <span className="rounded-full gradient-purple px-1.5 text-[10.5px] font-bold leading-4 text-primary-foreground">{badge}</span>}
              {row.created_by !== "user" && (
                <span className="ml-auto shrink-0 truncate text-[10.5px] text-muted-foreground" title="Made by an agent">{row.created_by.replace(/^agent:/, "")}</span>
              )}
            </header>
            <div className={editing ? "pointer-events-none select-none opacity-80" : ""} aria-hidden={editing || undefined}>
              {children}
            </div>

            {editing && (
              <>
                <button onClick={onHide} aria-label={`Hide ${title}`} title="Hide (restore it from the bar above)"
                  className="absolute -left-2 -top-2 grid h-6 w-6 place-items-center rounded-full border border-white/15 bg-card text-foreground shadow-lg transition-colors hover:bg-red-500 hover:text-white">
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button type="button" aria-label={`Resize ${title} by dragging its corner`} title="Drag to make it bigger or smaller (desktop)"
                  onMouseDown={(e) => e.preventDefault() /* keeps the browser from starting a reorder drag */} onPointerDown={onHandleDown} onPointerMove={onHandleMove} onPointerUp={onHandleUp} onPointerCancel={onHandleUp}
                  className="absolute bottom-1 right-1 hidden h-5 w-5 cursor-nwse-resize touch-none place-items-center rounded-md text-muted-foreground hover:text-foreground xl:grid">
                  <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden><path d="M9 1 1 9M9 5 5 9" stroke="currentColor" strokeWidth="1.4" fill="none" /></svg>
                </button>
                {preview && <span className="absolute right-3 top-2 rounded-full bg-background/90 px-2 py-0.5 text-[11px] text-foreground shadow">{SIZE_LABEL[preview]}</span>}
                <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
                  <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-white/10 bg-background/90 p-1 shadow-lg backdrop-blur">
                    <span className="grid h-7 w-7 place-items-center text-muted-foreground" title="Drag to reorder"><GripVertical className="h-3.5 w-3.5" /></span>
                    <ToolButton label="Move earlier" onClick={() => onShift(-1)}><ArrowLeft className="h-3.5 w-3.5" /></ToolButton>
                    <ToolButton label="Move later" onClick={() => onShift(1)}><ArrowRight className="h-3.5 w-3.5" /></ToolButton>
                    <ToolButton label={`Size: ${SIZE_LABEL[row.size]} (change)`} onClick={onResize}><Maximize2 className="h-3.5 w-3.5" /></ToolButton>
                    <span className="px-2 text-[11px] text-muted-foreground">{SIZE_LABEL[row.size]}</span>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      </motion.div>
    </motion.div>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick}
      className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground">
      {children}
    </button>
  );
}
