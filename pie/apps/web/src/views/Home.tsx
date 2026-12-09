import { motion } from "framer-motion";
import { Brain, Check, FileText, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Composer, ExampleChips, Thread } from "@/ui/Chat";
import { WidgetGrid } from "@/widget-engine/WidgetGrid";
import { useNav } from "@/ui/nav";
import { store, useStore } from "@/data/store";
import { defaultWidgets } from "@/data/fixtures";

export function Home() {
  const { editing, setEditing, open } = useNav();
  const chat = useStore((s) => s.chat);
  const hiddenCount = useStore((s) => s.widgets).filter((w) => w.hidden).length;
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      {/* Top bar */}
      <div className="sticky top-0 z-30 bg-bg/75 backdrop-blur-xl">
      <header className="mx-auto flex h-14 w-full max-w-[1320px] items-center gap-2 px-4 sm:px-6 lg:px-10">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-[9px] accent-grad text-[13px]">🌲</span>
          <span className="text-[15px] font-semibold tracking-tight">MindsetForest</span>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <span className="mr-2 hidden text-[13px] text-faint md:inline">{date}</span>
          {editing ? (
            <>
              <button onClick={() => open({ kind: "add-widget" })} className="btn-soft"><Plus className="h-3.5 w-3.5" /> Widget</button>
              <button onClick={() => store.update("user", "restore_layout", "home", (s) => ({ ...s, widgets: defaultWidgets() }))} className="btn-ghost" title="Restore default layout"><RotateCcw className="h-3.5 w-3.5" /><span className="hidden sm:inline">Default</span></button>
              <button onClick={() => setEditing(false)} className="btn-accent !h-8"><Check className="h-3.5 w-3.5" /> Done</button>
            </>
          ) : (
            <>
              <button onClick={() => open({ kind: "notes" })} className="btn-ghost" title="Notes"><FileText className="h-4 w-4" /><span className="hidden sm:inline">Notes</span></button>
              <button onClick={() => open({ kind: "context" })} className="btn-ghost" title="What MindsetForest knows about you"><Brain className="h-4 w-4" /><span className="hidden sm:inline">Context</span></button>
              <button onClick={() => setEditing(true)} className="btn-ghost" title="Edit Home"><SlidersHorizontal className="h-4 w-4" /><span className="hidden sm:inline">Edit</span></button>
              <span className="ml-1 grid h-8 w-8 place-items-center rounded-full bg-raised text-[12px] font-semibold text-dim">J</span>
            </>
          )}
        </div>
      </header>
      </div>
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 sm:px-6 lg:px-10">

      {/* Chat */}
      <section className="mx-auto mt-8 w-full max-w-[720px] md:mt-14">
        <Composer />
        {chat.length ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-5 px-1">
            <Thread limit={2} />
            <div className="mt-3 flex justify-end gap-3 text-[12px] text-faint">
              {chat.length > 2 && <button onClick={() => open({ kind: "chat" })} className="hover:text-ink">Full conversation</button>}
              <button onClick={() => store.update("user", "clear_chat", "chat", (s) => ({ ...s, chat: [] }))} className="hover:text-ink">Clear</button>
            </div>
          </motion.div>
        ) : (
          <div className="mt-4"><ExampleChips /></div>
        )}
      </section>

      {/* Widgets */}
      <section className="mt-10 md:mt-14">
        {editing && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface/60 px-4 py-2.5 text-[12.5px] text-dim">
            <span>Drag to reorder · resize, pin or configure from each card.</span>
            {hiddenCount > 0 && <button onClick={() => open({ kind: "add-widget" })} className="text-violet hover:underline">{hiddenCount} removed · restore</button>}
          </div>
        )}
        <WidgetGrid />
      </section>
    </div>
    </>
  );
}
