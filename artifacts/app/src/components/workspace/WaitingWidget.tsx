import { useState } from "react";
import { Check, ChevronDown, LogIn, Send, X } from "lucide-react";
import { toast } from "sonner";
import { agoText } from "@/lib/archive-data";
import { questionOptions, type AgentQuestion, type QuestionReply } from "@/lib/workspace-data";
import type { WorkspaceApi } from "@/hooks/useWorkspaceData";
import { AgentBadge, EmptyState } from "./shared";

/**
 * Questions agents ask the user: approve, choose, answer, log in. Only the
 * user answers them, here; an agent can ask but never answer for him.
 */
export default function WaitingWidget({ ws, compact }: { ws: WorkspaceApi; compact: boolean }) {
  const list = ws.questions;
  if (!list.length) {
    return (
      <EmptyState icon="🌤️" title="Nothing waits on you">
        When an agent needs a yes, a choice or a login, it asks here, and it waits until you answer.
      </EmptyState>
    );
  }
  return (
    <ul className="flex flex-col gap-2.5">
      {list.slice(0, compact ? 3 : 8).map((q) => <QuestionCard key={q.id} q={q} ws={ws} />)}
      {list.length > (compact ? 3 : 8) && (
        <li className="text-center text-xs text-muted-foreground">+{list.length - (compact ? 3 : 8)} more · make this widget larger to see them</li>
      )}
    </ul>
  );
}

function QuestionCard({ q, ws }: { q: AgentQuestion; ws: WorkspaceApi }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (reply: QuestionReply) => {
    setBusy(true);
    const res = await ws.answer(q, reply);
    setBusy(false);
    if (!res.ok) toast.error(res.error);
  };

  const options = q.kind === "choice" ? questionOptions(q.options) : [];

  return (
    <li className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <AgentBadge name={q.agent_name} />
        {q.task?.title && <span className="truncate">for “{q.task.title}”</span>}
        <span className="ml-auto shrink-0">{agoText(q.created_at)}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm font-medium leading-snug">{q.question}</p>

      {q.detail && (
        <div className="mt-1.5">
          <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" aria-expanded={open}>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
            {open ? "Hide details" : "Show details"}
          </button>
          {open && (
            <pre className="mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-black/20 p-3 font-sans text-xs leading-relaxed text-foreground/80">
              {q.detail}
            </pre>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {q.kind === "approve" && (
          <>
            <button disabled={busy} onClick={() => void send({ kind: "approve", approve: true })}
              className="inline-flex items-center gap-1.5 rounded-xl gradient-purple px-3.5 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50">
              <Check className="h-3.5 w-3.5" /> Approve
            </button>
            <button disabled={busy} onClick={() => void send({ kind: "approve", approve: false })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50">
              <X className="h-3.5 w-3.5" /> Deny
            </button>
          </>
        )}
        {q.kind === "choice" && (options.length ? options.map((o) => (
          <button key={o} disabled={busy} onClick={() => void send({ kind: "choice", option: o })}
            className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold hover:border-primary/50 hover:bg-primary/15 disabled:opacity-50">
            {o}
          </button>
        )) : <span className="text-xs text-muted-foreground">The agent sent no options to choose from.</span>)}
        {q.kind === "text" && (
          <form className="flex w-full items-center gap-2" onSubmit={(e) => { e.preventDefault(); void send({ kind: "text", text }); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} placeholder="Your answer"
              className="h-9 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/20 px-3 text-sm outline-none focus:border-primary/50" />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send answer"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl gradient-purple text-primary-foreground disabled:opacity-40">
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}
        {q.kind === "login" && (
          <>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><LogIn className="h-3.5 w-3.5" /> Log in on the device the agent uses, then:</span>
            <button disabled={busy} onClick={() => void send({ kind: "login" })}
              className="inline-flex items-center gap-1.5 rounded-xl gradient-purple px-3.5 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50">
              <Check className="h-3.5 w-3.5" /> Done
            </button>
          </>
        )}
      </div>
    </li>
  );
}
