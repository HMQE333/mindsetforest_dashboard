import { useState } from "react";
import { motion } from "framer-motion";
import { Check, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useWorkspaceData, type WorkspaceApi } from "@/hooks/useWorkspaceData";
import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import { WIDGETS, hiddenWidgets, visibleWidgets, type WidgetId, type WidgetSlot } from "@/lib/workspace-layout";
import WorkspaceChat from "./WorkspaceChat";
import WidgetCard from "./WidgetCard";
import WaitingWidget from "./WaitingWidget";
import AgentsWidget from "./AgentsWidget";
import NextActionsWidget from "./NextActionsWidget";
import FeedWidget from "./FeedWidget";
import RememberWidget from "./RememberWidget";
import SmartNotesWidget from "./SmartNotesWidget";
import { openAgentSettings } from "./shared";

function renderWidget(slot: WidgetSlot, ws: WorkspaceApi) {
  const compact = slot.size === "medium";
  switch (slot.id) {
    case "waiting": return <WaitingWidget ws={ws} compact={compact} />;
    case "agents": return <AgentsWidget ws={ws} compact={compact} />;
    case "next": return <NextActionsWidget ws={ws} compact={compact} />;
    case "feed": return <FeedWidget ws={ws} compact={compact} />;
    case "remember": return <RememberWidget compact={compact} />;
    case "smart": return <SmartNotesWidget ws={ws} compact={compact} />;
  }
}

/**
 * Workspace: where the user meets his agents. A chat bar on top, then a calm
 * grid of widgets with live data; Edit wobbles them so they can be
 * reordered, resized, hidden or reset. Home stays as it is.
 */
export default function WorkspaceView() {
  const ws = useWorkspaceData();
  // Not editable before the settings have loaded: a save then would start from the defaults.
  const { layout, editing, loading: settingsLoading, startEditing, cancel, done, dispatch } = useWorkspaceLayout();
  const [dragId, setDragId] = useState<WidgetId | null>(null);
  const shown = visibleWidgets(layout);
  const hidden = hiddenWidgets(layout);
  const date = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const badges: Partial<Record<WidgetId, number>> = { waiting: ws.questions.length, feed: ws.feed.length };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full pb-24">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="text-left">
          <h2 className="text-xl font-bold tracking-tight">Workspace</h2>
          <p className="text-xs text-muted-foreground">{date}</p>
        </div>
        {editing ? (
          <div className="flex items-center gap-1.5">
            <button onClick={() => dispatch({ type: "reset" })} title="Restore the default layout"
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
              <RotateCcw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Default</span>
            </button>
            <button onClick={cancel} className="rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground">Cancel</button>
            <button onClick={() => void done()} className="inline-flex items-center gap-1.5 rounded-xl gradient-purple px-3.5 py-2 text-xs font-bold text-primary-foreground glow-sm">
              <Check className="h-3.5 w-3.5" /> Done
            </button>
          </div>
        ) : (
          <button onClick={startEditing} title="Edit Workspace" disabled={settingsLoading}
            className="inline-flex items-center gap-1.5 rounded-xl glass-card px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50">
            <SlidersHorizontal className="h-3.5 w-3.5" /> Edit
          </button>
        )}
      </div>

      <section className="mx-auto w-full max-w-[720px]">
        <WorkspaceChat ws={ws} />
      </section>

      {ws.missing && (
        <div className="mx-auto mt-6 max-w-[720px] rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
          Agent tables are not set up in this database yet. Apply the migration
          <code className="mx-1 rounded bg-black/30 px-1">20261210130000_agent_work.sql</code>
          and the widgets fill in live.
        </div>
      )}

      <section className="mt-10">
        {editing && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs text-muted-foreground">
            <span>Drag to reorder, or use the arrows · resize or remove from each card.</span>
            {hidden.length > 0 && (
              <span className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                {hidden.map((w) => (
                  <button key={w.id} onClick={() => dispatch({ type: "show", id: w.id })}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 font-semibold text-primary hover:bg-primary/25">
                    <Plus className="h-3 w-3" /> {WIDGETS[w.id].title}
                  </button>
                ))}
              </span>
            )}
          </div>
        )}

        {shown.length ? (
          <div className="grid grid-flow-row-dense grid-cols-1 gap-4 md:grid-cols-6 xl:grid-cols-12 xl:gap-5">
            {shown.map((slot) => (
              <WidgetCard key={slot.id} slot={slot} editing={editing} dragId={dragId} setDragId={setDragId} dispatch={dispatch} badge={editing ? undefined : badges[slot.id]}>
                {ws.loading ? <WidgetSkeleton /> : renderWidget(slot, ws)}
              </WidgetCard>
            ))}
          </div>
        ) : (
          <div className="glass-card mx-auto max-w-md p-8 text-center">
            <p className="text-sm font-semibold">Every widget is hidden</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {editing ? "Bring one back from the bar above, or restore the default layout." : "Press Edit to bring widgets back."}
            </p>
          </div>
        )}
      </section>

      {!ws.loading && !ws.missing && !ws.tasks.length && !ws.sessions.length && !ws.questions.length && (
        <p className="mt-8 text-center text-xs text-muted-foreground">
          Agents reach MindsetForest through one MCP server.{" "}
          <button onClick={openAgentSettings} className="font-semibold text-primary hover:underline">Create a key in Settings → Agents (MCP)</button>
        </p>
      )}
    </motion.div>
  );
}

function WidgetSkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden>
      {[0, 1, 2].map((i) => <div key={i} className="h-9 animate-pulse rounded-xl bg-white/5" />)}
    </div>
  );
}
