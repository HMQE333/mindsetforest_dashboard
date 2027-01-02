import { lazy, Suspense, useState } from "react";
import { motion } from "framer-motion";
import { Check, Plus, Sparkles, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import ReportBoard from "./ReportBoard";
import { useWorkspaceData } from "@/hooks/useWorkspaceData";
import { useWorkspaceWidgets, type WidgetRow } from "@/hooks/useWorkspaceWidgets";
import { useAssistant } from "@/hooks/useAssistant";
import { hideChange, hiddenWidgets, nextSize, reorderChanges, showChange, shiftChanges, visibleWidgets } from "@/lib/workspace-layout";
import { PRESET_COLS, widgetDim } from "@/lib/card-geometry";
import WidgetCard from "./WidgetCard";
import WidgetBody from "./WidgetBody";
import WaitingWidget from "./WaitingWidget";

const CanvasBoard = lazy(() => import("./CanvasBoard"));
const Bookmarks = lazy(() => import("./WorkspaceBookmarks"));

/** Asked of the assistant from the empty Workspace: each one makes a widget. */
export const EXAMPLE_REQUESTS = [
  "Show my open tasks",
  "Make a counter for push-ups",
  "List my notes tagged #learn",
  "Make a list of places with photos and links",
];

export default function WorkspaceView() {
  const ws = useWorkspaceData();
  const wd = useWorkspaceWidgets();
  const assistant = useAssistant();
  const [editing, setEditing] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [tab, setTab] = useState<"Overview" | "Bookmarks">("Overview");
  const shown = visibleWidgets(wd.widgets);
  const hidden = hiddenWidgets(wd.widgets);
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  const ask = (text: string) => {
    if (assistant.isStreaming) { toast("The assistant is still answering. Try again in a moment."); return; }
    assistant.openPanel();
    void assistant.sendMessage(text);
  };

  const removeWidget = async (w: WidgetRow) => {
    const res = await wd.remove(w);
    if (!res.ok) toast.error(res.error);
  };

  const move = (fromId: string, toId: string) => void wd.applyLayout(reorderChanges(wd.widgets, fromId, toId));

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full pb-24">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="text-left">
          <h2 className="text-xl font-bold tracking-tight">Workspace</h2>
          <p className="text-xs text-muted-foreground">{date}</p>
        </div>
        {editing ? (
          <button onClick={() => setEditing(false)} className="inline-flex items-center gap-1.5 rounded-xl gradient-purple px-3.5 py-2 text-xs font-bold text-primary-foreground glow-sm">
            <Check className="h-3.5 w-3.5" /> Done
          </button>
        ) : (
          <button hidden={tab === "Bookmarks"} onClick={() => setEditing(true)} title="Edit Workspace" disabled={wd.loading || tab === "Bookmarks"}
            className="inline-flex items-center gap-1.5 rounded-xl glass-card px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50">
            <SlidersHorizontal className="h-3.5 w-3.5" /> Edit
          </button>
        )}
      </div>

      <nav className="flex gap-1 border-b border-white/10 pb-2" aria-label="Workspace sections">
        {(["Overview", "Bookmarks"] as const).map(name => <button key={name} disabled={editing} aria-pressed={tab === name} onClick={() => setTab(name)}
          className={tab === name ? "rounded-lg bg-purple-500/15 px-4 py-2 text-sm font-bold text-purple-300" : "px-4 py-2 text-sm text-muted-foreground"}>{name}</button>)}
      </nav>
      {tab === "Bookmarks" ? <Suspense fallback={<WidgetSkeleton />}><Bookmarks /></Suspense> : <>

      <Suspense fallback={null}><CanvasBoard /></Suspense>
      {!ws.missing && <ReportBoard rows={ws.reports} loading={ws.loading} editing={editing}
        onReorder={(from, to) => void ws.reorderReports(from, to).then((r) => { if (!r.ok) toast.error(r.error); })}
        onShift={(id, by) => void ws.shiftReport(id, by).then((r) => { if (!r.ok) toast.error(r.error); })} />}

      {(ws.missing || wd.missing) && (
        <div className="mx-auto mt-6 max-w-[720px] rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
          Workspace tables are not set up in this database yet. Apply the migrations
          <code className="mx-1 rounded bg-black/30 px-1">20261210130000_agent_work.sql</code>
          and <code className="mx-1 rounded bg-black/30 px-1">20261217120000_workspace_widgets.sql</code>.
        </div>
      )}

      {ws.questions.length > 0 && (
        <aside aria-label="Waiting on you" className="mt-5 rounded-2xl border border-amber-400/30 bg-amber-400/[0.06] p-3.5">
          <p className="mb-2.5 text-xs font-bold text-amber-200">Waiting on you · {ws.questions.length}</p>
          <WaitingWidget ws={ws} compact />
        </aside>
      )}

      <section className="mt-5">
        {editing && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs text-muted-foreground">
            <span>Drag to reorder report cards and widgets, or use the arrows · resize or hide each card.</span>
            {hidden.length > 0 && (
              <span className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                {hidden.map((w) => (
                  <span key={w.id} className="inline-flex items-center gap-0.5">
                    <button onClick={() => void wd.applyLayout([showChange(w.id)])}
                      className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 font-semibold text-primary hover:bg-primary/25">
                      <Plus className="h-3 w-3" /> {w.title}
                    </button>
                    {w.created_by === "user" && (
                      <button onClick={() => void removeWidget(w)} aria-label={`Delete ${w.title}`} title="Delete"
                        className="grid h-6 w-6 place-items-center rounded-full text-muted-foreground hover:bg-red-500/20 hover:text-red-300">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))}
              </span>
            )}
          </div>
        )}

        {wd.loading ? (
          <WidgetSkeleton />
        ) : shown.length ? (
          <div data-free-grid className="grid grid-flow-row-dense grid-cols-1 gap-4 md:grid-cols-12 xl:gap-5">
            {shown.map((row) => (
              <WidgetCard key={row.id} row={row} editing={editing} dragId={dragId} setDragId={setDragId}
                onDropFrom={(from) => move(from, row.id)}
                onShift={(by) => void wd.applyLayout(shiftChanges(wd.widgets, row.id, by))}
                onResize={() => {
                  // The preset button moves size and width together; the height the owner set stays.
                  const next = nextSize(row.size);
                  void wd.applyLayout([{ id: row.id, size: next }]);
                  const h = widgetDim(row.geometry, row.size).h;
                  void wd.saveGeometry(row, h == null ? { cols: PRESET_COLS[next] } : { cols: PRESET_COLS[next], h });
                }}
                onGeometry={(g) => void wd.saveGeometry(row, g)}
                onHide={() => void wd.applyLayout([hideChange(row.id)])}
                >
                <WidgetBody w={row} ws={ws} compact={row.size === "small" || row.size === "medium"} />
              </WidgetCard>
            ))}
          </div>
        ) : hidden.length === 0 ? (
          <EmptyWorkspace onAsk={ask} />
        ) : (
          <div className="glass-card mx-auto max-w-md p-8 text-center">
            <p className="text-sm font-semibold">Every widget is hidden</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {editing ? "Bring one back from the bar above." : "Press Edit to bring widgets back."}
            </p>
          </div>
        )}
      </section>

      </>}
    </motion.div>
  );
}

/** Nothing made yet: a short line and four requests to the assistant that would make one. */
function EmptyWorkspace({ onAsk }: { onAsk: (text: string) => void }) {
  return (
    <div className="glass-card mx-auto max-w-xl p-6 text-center md:p-8">
      <Sparkles className="mx-auto h-6 w-6 text-primary" />
      <p className="mt-3 text-sm font-semibold">Your Workspace starts empty</p>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
        Ask the assistant for a widget: a list, a checklist, a counter, a table of your notes or your open tasks. Widgets can link out.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {EXAMPLE_REQUESTS.map((text) => (
          <button key={text} onClick={() => onAsk(text)}
            className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/10">
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function WidgetSkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden>
      {[0, 1, 2].map((i) => <div key={i} className="h-9 animate-pulse rounded-xl bg-white/5" />)}
    </div>
  );
}
