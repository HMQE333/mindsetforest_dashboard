import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, GripVertical, Maximize2, Minus } from "lucide-react";
import { SIZE_LABEL, SIZE_SPAN, WIDGETS, type LayoutAction, type WidgetId, type WidgetSlot } from "@/lib/workspace-layout";

interface Props {
  slot: WidgetSlot;
  editing: boolean;
  dragId: WidgetId | null;
  setDragId: (id: WidgetId | null) => void;
  dispatch: (a: LayoutAction) => void;
  badge?: number;
  children: ReactNode;
}

/** One widget on the grid; in edit mode it wobbles and can be dragged, moved, resized or hidden. */
export default function WidgetCard({ slot, editing, dragId, setDragId, dispatch, badge, children }: Props) {
  const meta = WIDGETS[slot.id];
  const [over, setOver] = useState(false);
  const reduce = useReducedMotion();
  const wobble = editing && !reduce && dragId !== slot.id;

  return (
    <motion.div
      layout
      transition={{ type: "spring", stiffness: 420, damping: 38 }}
      className={`${SIZE_SPAN[slot.size]} ${dragId === slot.id ? "opacity-40" : ""}`}
    >
      <motion.div
        animate={wobble ? { rotate: [-0.35, 0.35, -0.35] } : { rotate: 0 }}
        transition={wobble ? { duration: 0.5, repeat: Infinity, ease: "easeInOut" } : { duration: 0.15 }}
        className="h-full"
      >
      <div
        draggable={editing}
        onDragStart={(e) => { setDragId(slot.id); e.dataTransfer.setData("text/plain", slot.id); }}
        onDragEnd={() => { setDragId(null); setOver(false); }}
        onDragOver={(e) => { if (editing && dragId && dragId !== slot.id) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (dragId && dragId !== slot.id) dispatch({ type: "move", from: dragId, to: slot.id });
          setDragId(null);
        }}
        className={`h-full ${editing ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        <section
          aria-label={meta.title}
          className={`glass-card relative h-full min-h-[180px] p-4 md:p-5 ${over ? "ring-2 ring-primary/60" : ""} ${editing ? "pb-14" : ""}`}
        >
          <header className="mb-3.5 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full gradient-purple" />
            <h3 className="text-sm font-bold tracking-tight text-foreground/80">{meta.title}</h3>
            {!!badge && <span className="rounded-full gradient-purple px-1.5 text-[10.5px] font-bold leading-4 text-primary-foreground">{badge}</span>}
          </header>
          <div className={editing ? "pointer-events-none select-none opacity-80" : ""} aria-hidden={editing || undefined}>
            {children}
          </div>

          {editing && (
            <>
              <button
                onClick={() => dispatch({ type: "hide", id: slot.id })}
                aria-label={`Remove ${meta.title} from Workspace`}
                title="Remove (restore it from the bar above)"
                className="absolute -left-2 -top-2 grid h-6 w-6 place-items-center rounded-full border border-white/15 bg-card text-foreground shadow-lg transition-colors hover:bg-red-500 hover:text-white"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <div className="absolute inset-x-0 bottom-3 flex justify-center">
                <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-background/90 p-1 shadow-lg backdrop-blur">
                  <span className="grid h-7 w-7 place-items-center text-muted-foreground" title="Drag to reorder"><GripVertical className="h-3.5 w-3.5" /></span>
                  <ToolButton label="Move earlier" onClick={() => dispatch({ type: "shift", id: slot.id, by: -1 })}><ArrowLeft className="h-3.5 w-3.5" /></ToolButton>
                  <ToolButton label="Move later" onClick={() => dispatch({ type: "shift", id: slot.id, by: 1 })}><ArrowRight className="h-3.5 w-3.5" /></ToolButton>
                  {meta.sizes.length > 1 && (
                    <ToolButton label={`Size: ${SIZE_LABEL[slot.size]} (change)`} onClick={() => dispatch({ type: "resize", id: slot.id })}>
                      <Maximize2 className="h-3.5 w-3.5" />
                    </ToolButton>
                  )}
                  <span className="px-2 text-[11px] text-muted-foreground">{SIZE_LABEL[slot.size]}</span>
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
