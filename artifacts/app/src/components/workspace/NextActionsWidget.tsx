import { useMemo } from "react";
import { Bot, Check, GitBranch, MessagesSquare, StickyNote, X } from "lucide-react";
import { toast } from "sonner";
import { groupNextActions, safeHref, type NextAction, type NextActionSource } from "@/lib/workspace-data";
import type { WorkspaceApi } from "@/hooks/useWorkspaceData";
import { ConnectAgentButton, EmptyState, IconButton } from "./shared";

const SOURCE: Record<NextActionSource, { icon: typeof Bot; label: string }> = {
  github: { icon: GitBranch, label: "From GitHub" },
  conversation: { icon: MessagesSquare, label: "From an AI conversation" },
  notes: { icon: StickyNote, label: "From your notes" },
  agent: { icon: Bot, label: "From an agent" },
};

/** Suggested next steps per project, each saying where it came from and why. */
export default function NextActionsWidget({ ws, compact }: { ws: WorkspaceApi; compact: boolean }) {
  const groups = useMemo(() => groupNextActions(ws.actions), [ws.actions]);
  if (!groups.length) {
    return (
      <EmptyState icon="🧭" title="No suggested next steps" action={<ConnectAgentButton label="Let an agent suggest" />}>
        An agent with the <b>suggestions</b> permission reads your repos, AI conversations and notes, and proposes the next
        step for each project here. You accept or dismiss; nothing happens on its own.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-3.5">
      {groups.slice(0, compact ? 2 : 6).map((g) => (
        <section key={g.project}>
          <h4 className="mb-1 flex items-center justify-between text-xs font-bold">
            <span className="truncate">{g.project}</span>
            <span className="text-[11px] font-normal text-muted-foreground">{g.actions.length}</span>
          </h4>
          <ul className="flex flex-col gap-1">
            {g.actions.slice(0, compact ? 2 : 4).map((a) => <ActionRow key={a.id} a={a} ws={ws} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ActionRow({ a, ws }: { a: NextAction; ws: WorkspaceApi }) {
  const src = SOURCE[a.source] ?? SOURCE.agent;
  const Icon = src.icon;
  const href = safeHref(a.ref);
  const set = async (status: "accepted" | "dismissed") => {
    const res = await ws.setActionStatus(a, status);
    if (!res.ok) toast.error(res.error);
    else if (status === "accepted") toast.success("Accepted");
  };
  return (
    <li className="group flex items-start gap-2.5 rounded-xl px-1.5 py-1.5 hover:bg-white/[0.03]">
      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10" title={src.label}>
        <Icon className="h-3.5 w-3.5 text-primary" aria-label={src.label} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">{a.text}</p>
        {(a.why || a.ref) && (
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
            {a.why}
            {a.why && a.ref && " · "}
            {a.ref && (href
              ? <a href={href} target="_blank" rel="noreferrer noopener" className="underline decoration-dotted hover:text-foreground">{a.ref.replace(/^https?:\/\//, "")}</a>
              : <span>{a.ref}</span>)}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
        <IconButton label="Accept" onClick={() => void set("accepted")}><Check className="h-3.5 w-3.5" /></IconButton>
        <IconButton label="Dismiss" onClick={() => void set("dismissed")}><X className="h-3.5 w-3.5" /></IconButton>
      </div>
    </li>
  );
}
