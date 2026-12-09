import { useMemo, useState } from "react";
import { Bot, ExternalLink, MessagesSquare, X } from "lucide-react";
import { toast } from "sonner";
import { agoText } from "@/lib/archive-data";
import {
  TASK_STATUS_LABEL, canCancel, groupSessions, preview, safeHref, sessionPending, sortTasks,
  type AgentTask, type TaskStatus,
} from "@/lib/workspace-data";
import type { WorkspaceApi } from "@/hooks/useWorkspaceData";
import { AgentBadge, ConnectAgentButton, EmptyState, IconButton } from "./shared";

const PILL: Record<TaskStatus, string> = {
  queued: "bg-white/10 text-muted-foreground",
  running: "bg-cyan-500/15 text-cyan-300",
  waiting: "bg-amber-500/15 text-amber-300",
  done: "bg-emerald-500/15 text-emerald-300",
  failed: "bg-red-500/15 text-red-300",
  cancelled: "bg-white/5 text-muted-foreground line-through",
};

/** What the agents are doing: tasks (the queue) and AI conversations reporting on a project. */
export default function AgentsWidget({ ws, compact }: { ws: WorkspaceApi; compact: boolean }) {
  const tasks = useMemo(() => sortTasks(ws.tasks), [ws.tasks]);
  const groups = useMemo(() => groupSessions(ws.sessions), [ws.sessions]);
  if (!tasks.length && !groups.length) {
    return (
      <EmptyState icon="🤖" title="No agents at work yet" action={<ConnectAgentButton />}>
        Give Grokbot, Claude or Fleet a key and they report here: tasks they run and conversations they hold for you.
        You can also type a task above and choose <b>Ask Fleet</b>.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {tasks.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Tasks</h4>
          <ul className="flex flex-col divide-y divide-white/5">
            {tasks.slice(0, compact ? 3 : 6).map((t) => <TaskRow key={t.id} t={t} ws={ws} />)}
          </ul>
        </section>
      )}
      {groups.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Conversations</h4>
          <div className="flex flex-col gap-3">
            {groups.slice(0, compact ? 2 : 5).map((g) => (
              <div key={g.agent}>
                <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold capitalize"><MessagesSquare className="h-3.5 w-3.5 text-primary" /> {g.agent}</div>
                <ul className="flex flex-col gap-1.5">
                  {g.sessions.slice(0, compact ? 2 : 4).map((s) => {
                    const pending = sessionPending(s.pending);
                    const href = safeHref(s.url);
                    return (
                      <li key={s.id} className="rounded-xl bg-white/[0.03] px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.status === "active" ? "animate-pulse bg-cyan-400" : s.status === "idle" ? "bg-amber-400" : "bg-white/30"}`} title={s.status} />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.title}</span>
                          {s.project && <span className="shrink-0 text-[11px] text-muted-foreground">{s.project}</span>}
                          {href && (
                            <a href={href} target="_blank" rel="noreferrer noopener" className="shrink-0 text-muted-foreground hover:text-foreground" aria-label="Open the conversation">
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                        {s.summary && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{s.summary}</p>}
                        {pending.length > 0 && (
                          <ul className="mt-1 flex flex-col gap-0.5">
                            {pending.map((p, i) => <li key={i} className="text-xs text-amber-300/90">• {p}</li>)}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function TaskRow({ t, ws }: { t: AgentTask; ws: WorkspaceApi }) {
  const [expanded, setExpanded] = useState(false);
  const line = t.status === "failed" ? t.error : t.result || t.progress;
  const cancel = async () => {
    const res = await ws.cancelTask(t);
    if (!res.ok) toast.error(res.error);
  };
  return (
    <li className="flex items-start gap-2.5 py-2">
      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/5"><Bot className="h-3.5 w-3.5 text-primary" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.title}</span>
          <span className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${PILL[t.status]}`}>
            {t.status === "running" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />}
            {TASK_STATUS_LABEL[t.status]}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <AgentBadge name={t.assignee} />
          <span>{agoText(t.updated_at)}</span>
        </div>
        {line && (
          <button onClick={() => setExpanded((e) => !e)} className="mt-1 block w-full text-left" aria-expanded={expanded}>
            {expanded
              ? <p className="max-h-60 overflow-auto whitespace-pre-wrap break-words text-xs text-foreground/80">{line}</p>
              : <p className={`truncate text-xs ${t.status === "failed" ? "text-red-300/90" : "text-muted-foreground"}`}>{preview(line)}</p>}
          </button>
        )}
      </div>
      {canCancel(t.status) && (
        <IconButton label="Cancel task" onClick={() => void cancel()}><X className="h-3.5 w-3.5" /></IconButton>
      )}
    </li>
  );
}
