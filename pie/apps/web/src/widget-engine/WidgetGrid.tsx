import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronRight, GripVertical, Maximize2, Minus, Pin, PinOff, Settings2 } from "lucide-react";
import type { Widget } from "@/core/types";
import { store, useStore } from "@/data/store";
import { useNav } from "@/ui/nav";
import { accentBg } from "@/ui/accent";
import { REGISTRY, SPAN } from "./registry";

export function moveWidget(from: string, to: string) {
  store.update("user", "reorder_widgets", `${from}->${to}`, (s) => {
    const list = [...s.widgets];
    const a = list.findIndex((w) => w.id === from);
    const b = list.findIndex((w) => w.id === to);
    if (a < 0 || b < 0) return s;
    const [w] = list.splice(a, 1);
    list.splice(b, 0, w);
    return { ...s, widgets: list };
  });
}

export const patchWidget = (id: string, patch: Partial<Widget>, action = "update_widget") =>
  store.update("user", action, id, (s) => ({ ...s, widgets: s.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)) }));

export function WidgetGrid() {
  const widgets = useStore((s) => s.widgets);
  const { editing } = useNav();
  const [dragId, setDragId] = useState<string | null>(null);
  // Home shows pinned widgets; edit mode also shows unpinned ones, faded, so they can come back.
  const visible = widgets.filter((w) => !w.hidden && (w.pinned || editing));
  return (
    <div className="grid grid-flow-row-dense grid-cols-2 gap-3 md:grid-cols-6 md:gap-4 xl:grid-cols-12 xl:gap-5">
      {visible.map((w) => (
        <WidgetCard key={w.id} widget={w} dragId={dragId} setDragId={setDragId} />
      ))}
    </div>
  );
}

function WidgetCard({ widget, dragId, setDragId }: { widget: Widget; dragId: string | null; setDragId: (v: string | null) => void }) {
  const def = REGISTRY[widget.type];
  const { editing, open } = useNav();
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  if (!def) return null;
  const Comp = def.component;
  const compact = widget.size === "small" || widget.size === "medium";
  const cycleSize = () => {
    const i = def.sizes.indexOf(widget.size);
    patchWidget(widget.id, { size: def.sizes[(i + 1) % def.sizes.length] }, "resize_widget");
  };
  const header = () => {
    if (editing) return;
    if (def.sheet === "notes" && widget.source.type === "tag_query") open({ kind: "notes", tag: widget.source.tags[0] });
    else if (def.sheet && def.sheet !== "notes") open({ kind: def.sheet });
  };

  return (
    <motion.div
      layout
      transition={{ type: "spring", stiffness: 420, damping: 38 }}
      className={`${SPAN[widget.size]} ${!widget.pinned ? "opacity-45" : ""} ${dragId === widget.id ? "opacity-30" : ""}`}
    >
     <div
      ref={ref}
      draggable={editing}
      onDragStart={(e) => { setDragId(widget.id); e.dataTransfer.setData("text/plain", widget.id); }}
      onDragEnd={() => { setDragId(null); setOver(false); }}
      onDragOver={(e) => { if (editing && dragId && dragId !== widget.id) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (dragId && dragId !== widget.id) moveWidget(dragId, widget.id); }}
      className={`h-full ${editing ? "jiggle cursor-grab active:cursor-grabbing" : ""}`}
     >
      <section className={`card relative h-full p-4 md:p-5 ${over ? "ring-2 ring-violet/60" : ""} ${widget.size === "small" ? "min-h-[150px]" : "min-h-[180px]"}`}>
        {widget.appearance.showTitle && (
          <header className="mb-3.5 flex items-center justify-between">
            <button onClick={header} className="group flex items-center gap-2">
              <span className={`h-1.5 w-1.5 rounded-full ${accentBg[widget.appearance.accent]}`} />
              <h3 className="text-[13px] font-semibold tracking-tight text-dim group-hover:text-ink transition-colors">{widget.title}</h3>
              {def.sheet && !editing && <ChevronRight className="h-3.5 w-3.5 text-faint opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />}
            </button>
            {widget.createdBy !== "user" && !editing && <span className="chip !text-[10px]">by {widget.createdBy === "ai" ? "AI" : widget.createdBy}</span>}
          </header>
        )}
        <div className={editing ? "pointer-events-none select-none" : ""}>
          <Comp widget={widget} compact={compact} />
        </div>

        {editing && (
          <>
            <button onClick={() => patchWidget(widget.id, { hidden: true }, "hide_widget")} aria-label="Remove from Home"
              className="absolute -left-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-raised text-ink shadow-lift ring-1 ring-line hover:bg-coral hover:text-white">
              <Minus className="h-3.5 w-3.5" />
            </button>
            <div className="absolute inset-x-0 bottom-3 flex justify-center">
              <div className="flex items-center gap-0.5 rounded-full bg-bg/90 p-1 shadow-lift ring-1 ring-line backdrop-blur">
                <span className="grid h-7 w-7 place-items-center text-faint"><GripVertical className="h-3.5 w-3.5" /></span>
                <ToolBtn label="Resize" onClick={cycleSize}><Maximize2 className="h-3.5 w-3.5" /></ToolBtn>
                <ToolBtn label={widget.pinned ? "Unpin" : "Pin"} onClick={() => patchWidget(widget.id, { pinned: !widget.pinned }, widget.pinned ? "unpin_widget" : "pin_widget")}>
                  {widget.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                </ToolBtn>
                <ToolBtn label="Configure" onClick={() => open({ kind: "widget", id: widget.id })}><Settings2 className="h-3.5 w-3.5" /></ToolBtn>
              </div>
            </div>
          </>
        )}
      </section>
     </div>
    </motion.div>
  );
}

function ToolBtn({ children, label, onClick }: { children: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button title={label} aria-label={label} onClick={onClick} className="grid h-7 w-7 place-items-center rounded-full text-dim hover:bg-raised hover:text-ink">
      {children}
    </button>
  );
}
