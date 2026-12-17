import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, GripVertical, Maximize2, Minus } from "lucide-react";
import { SIZE_LABEL } from "@/lib/workspace-layout";
import type { WidgetRow } from "@/hooks/useWorkspaceWidgets";
import type { WidgetSize } from "@/lib/workspace-widget-spec";
import { widgetDim, type Geometry } from "@/lib/card-geometry";
import FreeResize, { MD_COL_SPAN, type Dim } from "./FreeResize";

interface Props {
  row: WidgetRow;
  editing: boolean;
  dragId: string | null;
  setDragId: (id: string | null) => void;
  /** Drop: the dragged widget takes this one's place. */
  onDropFrom: (fromId: string) => void;
  onShift: (by: -1 | 1) => void;
  /** Preset button: moves to the next size and its geometry. */
  onResize: () => void;
  /** Free size, saved on release (width in columns, height in px). */
  onGeometry: (g: Geometry) => void;
  onHide: () => void;
  badge?: number;
  children: ReactNode;
}

/** One widget on the grid; in edit mode it wobbles and can be dragged, moved, resized or hidden. */
export default function WidgetCard({ row, editing, dragId, setDragId, onDropFrom, onShift, onResize, onGeometry, onHide, badge, children }: Props) {
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState<Dim | null>(null);
  const saved = widgetDim(row.geometry, row.size);
  const geo: Dim = preview ?? saved;
  const reduce = useReducedMotion();
  const wobble = editing && !reduce && dragId !== row.id;
  const title = row.title;

  return (
    <motion.div layout transition={{ type: "spring", stiffness: 420, damping: 38 }}
      className={`col-span-1 ${MD_COL_SPAN[geo.cols]} ${dragId === row.id ? "opacity-40" : ""}`}>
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
          <FreeResize cols={geo.cols} h={geo.h} enabled={editing} label={title} onPreview={setPreview}
            onCommit={(g) => onGeometry(g.h == null ? { cols: g.cols } : { cols: g.cols, h: g.h })}>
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
                  {preview && <span className="absolute right-3 top-2 rounded-full bg-background/90 px-2 py-0.5 text-[11px] text-foreground shadow">
                    {preview.cols}/12 · {preview.h != null ? `${preview.h}px` : "auto"}
                  </span>}
                  <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
                    <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-white/10 bg-background/90 p-1 shadow-lg backdrop-blur">
                      <span className="grid h-7 w-7 place-items-center text-muted-foreground" title="Drag to reorder"><GripVertical className="h-3.5 w-3.5" /></span>
                      <ToolButton label="Move earlier" onClick={() => onShift(-1)}><ArrowLeft className="h-3.5 w-3.5" /></ToolButton>
                      <ToolButton label="Move later" onClick={() => onShift(1)}><ArrowRight className="h-3.5 w-3.5" /></ToolButton>
                      <ToolButton label={`Size: ${SIZE_LABEL[row.size as WidgetSize]} (change)`} onClick={onResize}><Maximize2 className="h-3.5 w-3.5" /></ToolButton>
                      <span className="px-2 text-[11px] text-muted-foreground" title="Width in columns of 12">{geo.cols}/12</span>
                    </div>
                  </div>
                </>
              )}
            </section>
          </FreeResize>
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
