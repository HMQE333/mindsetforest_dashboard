import { GitBranch, MessagesSquare, StickyNote } from "lucide-react";
import type { NextActionSuggestion, SuggestionSource } from "@/core/types";
import { ArrowUpRight, Bot, Check, ChevronRight, Clock, MoreHorizontal, Play, Sparkles, ThumbsDown, ThumbsUp, Archive, X } from "lucide-react";
import type { ActivityCategory, Widget } from "@/core/types";
import { store, useStore } from "@/data/store";
import { useNav } from "@/ui/nav";
import { accentBg, accentSoft, accentText, accentThumb } from "@/ui/accent";
import { fmtAgo, fmtDue, fmtMinutes } from "@/ui/format";

type P = { widget: Widget; compact: boolean };

// ---------- Learn ----------
export function LearnWidget({ compact }: P) {
  const courses = useStore((s) => s.courses);
  const { open } = useNav();
  const list = [...courses].sort((a, b) => b.progress - a.progress).slice(0, compact ? 2 : 3);
  return (
    <div className="flex flex-col gap-2.5">
      {list.map((c) => (
        <button key={c.id} onClick={() => open({ kind: "course", id: c.id })} className="group flex items-center gap-3 rounded-2xl p-1.5 -m-1.5 text-left hover:bg-raised/60 transition-colors">
          <div className={`relative h-12 w-[72px] shrink-0 overflow-hidden rounded-xl bg-gradient-to-br ${accentThumb[c.thumb]} grid place-items-center text-lg`}>
            <span className="drop-shadow">{c.glyph}</span>
            <span className="absolute inset-0 grid place-items-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity"><Play className="h-4 w-4 fill-white text-white" /></span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-faint">{c.provider}</div>
            <div className="truncate text-[13.5px] font-medium leading-tight">{c.title}</div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1 flex-1 rounded-full bg-raised"><div className="h-1 rounded-full accent-grad" style={{ width: `${c.progress}%` }} /></div>
              <span className="text-[11px] tabular-nums text-faint">{c.lessonMinutes}m</span>
            </div>
          </div>
        </button>
      ))}
      <a href="#learnharness" onClick={(e) => e.preventDefault()} className="mt-1 flex items-center justify-between rounded-xl bg-raised/70 px-3 py-2 text-[13px] text-dim hover:text-ink transition-colors">
        <span className="flex items-center gap-2"><Sparkles className="h-3.5 w-3.5 text-violet" /> Open LearnHarness</span>
        <ArrowUpRight className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

// ---------- Projects ----------
export function ProjectsWidget({ compact }: P) {
  const projects = useStore((s) => s.projects);
  const { open } = useNav();
  return (
    <div className="flex flex-col">
      {projects.slice(0, compact ? 3 : 5).map((p) => (
        <button key={p.id} onClick={() => open({ kind: "project", id: p.id })} className="group flex items-center gap-3 rounded-xl px-1.5 py-2 -mx-1.5 text-left hover:bg-raised/60 transition-colors">
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-[15px] ${accentSoft[p.accent]}`}>{p.icon}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[13.5px] font-medium">{p.name}</span>
              <span className="text-[12px] tabular-nums text-dim">{p.progress}%</span>
            </div>
            <div className="mt-1 h-[3px] rounded-full bg-raised"><div className={`h-[3px] rounded-full ${accentBg[p.accent]}`} style={{ width: `${p.progress}%` }} /></div>
          </div>
        </button>
      ))}
    </div>
  );
}

// ---------- Remember ----------
export function RememberWidget({ compact }: P) {
  const reminders = useStore((s) => s.reminders);
  const open = reminders
    .filter((r) => r.status === "open")
    .sort((a, b) => (a.due ? new Date(a.due).getTime() : Infinity) - (b.due ? new Date(b.due).getTime() : Infinity))
    .slice(0, compact ? 3 : 5);
  const done = (id: string) => store.update("user", "complete_reminder", id, (s) => ({ ...s, reminders: s.reminders.map((r) => (r.id === id ? { ...r, status: "done" } : r)) }));
  if (!open.length) return <p className="text-sm text-faint py-4">Nothing to remember. Enjoy it.</p>;
  return (
    <ul className="flex flex-col gap-0.5">
      {open.map((r) => {
        const soon = r.due && new Date(r.due).getTime() - Date.now() < 2 * 86_400_000;
        return (
          <li key={r.id} className="group flex items-start gap-2.5 py-1.5">
            <button onClick={() => done(r.id)} aria-label="Complete" className="mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border border-line hover:border-mint hover:bg-mint/15 transition-colors">
              <Check className="h-3 w-3 text-mint opacity-0 group-hover:opacity-100" />
            </button>
            <div className="min-w-0">
              <div className="text-[13.5px] leading-snug">{r.title}</div>
              <div className={`text-[11.5px] ${soon ? "text-amber" : "text-faint"}`}>{fmtDue(r.due)}{r.priority === "high" ? " · Important" : ""}</div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Feed ----------
export function FeedWidget({ compact }: P) {
  const feed = useStore((s) => s.feed);
  const items = feed.filter((f) => !f.dismissed);
  const act = (id: string, patch: Record<string, unknown>, action: string) =>
    store.update("user", action, id, (s) => ({ ...s, feed: s.feed.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  return (
    <div>
      <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 no-scrollbar">
        {items.slice(0, compact ? 4 : 8).map((f) => (
          <article key={f.id} className="group w-[240px] shrink-0 snap-start">
            <a href={f.url} target="_blank" rel="noreferrer" className={`relative block aspect-video overflow-hidden rounded-2xl bg-gradient-to-br ${accentThumb[f.accent]}`}>
              <span className="absolute left-2.5 top-2.5 rounded-full bg-black/35 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm capitalize">{f.kind === "rediscover" ? "From your notes" : f.kind}</span>
              {f.minutes ? <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[10.5px] tabular-nums text-white">{fmtMinutes(f.minutes)}</span> : null}
              {f.saved && <span className="absolute right-2.5 top-2.5 rounded-full bg-mint/90 p-1"><Check className="h-3 w-3 text-black" /></span>}
            </a>
            <h4 className="mt-2 line-clamp-2 text-[13.5px] font-medium leading-snug">{f.title}</h4>
            <p className="mt-0.5 text-[11.5px] text-faint">{f.source} · {f.category}</p>
            <p className="mt-1 line-clamp-2 text-[11.5px] text-dim"><span className="text-violet">Why · </span>{f.reason}</p>
            <div className="mt-1.5 flex items-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
              <IconBtn label="Save to Archive" onClick={() => act(f.id, { saved: true }, "save_feed_item")}><Archive className="h-3.5 w-3.5" /></IconBtn>
              <IconBtn label="More like this" active={f.feedback === "more"} onClick={() => act(f.id, { feedback: "more" }, "feed_more")}><ThumbsUp className="h-3.5 w-3.5" /></IconBtn>
              <IconBtn label="Less like this" active={f.feedback === "less"} onClick={() => act(f.id, { feedback: "less" }, "feed_less")}><ThumbsDown className="h-3.5 w-3.5" /></IconBtn>
              <IconBtn label="Dismiss" onClick={() => act(f.id, { dismissed: true }, "dismiss_feed_item")}><X className="h-3.5 w-3.5" /></IconBtn>
            </div>
          </article>
        ))}
      </div>
      {items.some((f) => f.sample) && <p className="mt-2 text-[11px] text-faint">Sample recommendations. An agent such as Grokbot fills this through MCP.</p>}
    </div>
  );
}

function IconBtn({ children, label, onClick, active }: { children: React.ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button title={label} aria-label={label} onClick={onClick} className={`grid h-7 w-7 place-items-center rounded-full transition-colors ${active ? "bg-violet/20 text-violet" : "text-faint hover:bg-raised hover:text-ink"}`}>
      {children}
    </button>
  );
}

// ---------- Today ----------
export const CATEGORY: Record<ActivityCategory, { label: string; cls: string }> = {
  work: { label: "Work", cls: "bg-violet" },
  learning: { label: "Learning", cls: "bg-indigo" },
  creation: { label: "Creation", cls: "bg-magenta" },
  exercise: { label: "Exercise", cls: "bg-coral" },
  entertainment: { label: "Entertainment", cls: "bg-dim" },
  delegating: { label: "Delegating to AI", cls: "bg-cyan" },
};

export function TodayWidget({ compact }: P) {
  const activity = useStore((s) => s.activity);
  const { open } = useNav();
  const today = new Date().toDateString();
  const rows = activity.filter((a) => new Date(a.start).toDateString() === today);
  const total = rows.reduce((n, a) => n + a.minutes, 0);
  const by = (Object.keys(CATEGORY) as ActivityCategory[]).map((k) => ({ k, m: rows.filter((a) => a.category === k).reduce((n, a) => n + a.minutes, 0) }));
  return (
    <button onClick={() => open({ kind: "today" })} className="block w-full text-left">
      <div className="flex items-baseline gap-2">
        <span className="text-[34px] font-semibold tracking-tight tabular-nums">{fmtMinutes(total)}</span>
        <span className="text-sm text-faint">active today</span>
      </div>
      <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-raised">
        {by.filter((b) => b.m).map((b) => <div key={b.k} className={CATEGORY[b.k].cls} style={{ width: `${(b.m / Math.max(total, 1)) * 100}%` }} />)}
      </div>
      <div className={`mt-4 grid gap-x-6 gap-y-2.5 ${compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`}>
        {by.map((b) => (
          <div key={b.k} className="flex items-center gap-2 text-[12.5px]">
            <span className={`h-2 w-2 rounded-full ${CATEGORY[b.k].cls}`} />
            <span className="text-dim truncate">{CATEGORY[b.k].label}</span>
            <span className="ml-auto tabular-nums">{b.m ? fmtMinutes(b.m) : "–"}</span>
          </div>
        ))}
      </div>
    </button>
  );
}

// ---------- Agents ----------
const STATUS: Record<string, string> = { queued: "text-faint", running: "text-cyan", done: "text-mint", failed: "text-coral" };
export function AgentsWidget({ compact }: P) {
  const agents = useStore((s) => s.agents);
  return (
    <ul className="flex flex-col gap-1">
      {agents.slice(0, compact ? 3 : 5).map((a) => (
        <li key={a.id} className="flex items-center gap-3 py-1.5">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-raised"><Bot className="h-4 w-4 text-indigo" /></span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px]">{a.title}</div>
            <div className="text-[11.5px] text-faint">{a.agent} · {a.result ?? fmtAgo(a.updatedAt)}</div>
          </div>
          <span className={`flex items-center gap-1.5 text-[11.5px] capitalize ${STATUS[a.status]}`}>
            {a.status === "running" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan" />}
            {a.status}
          </span>
        </li>
      ))}
    </ul>
  );
}

// ---------- Metric widgets ----------
function useMetricToday(metric: string) {
  const metrics = useStore((s) => s.metrics);
  const today = new Date().toDateString();
  const rows = metrics.filter((m) => m.metric === metric && new Date(m.at).toDateString() === today);
  return { total: rows.reduce((n, m) => n + m.value, 0), unit: rows[0]?.unit ?? "", count: rows.length };
}

export function CounterWidget({ widget }: P) {
  const metric = widget.source.type === "metric" ? widget.source.metric : "";
  const { total } = useMetricToday(metric);
  const add = (n: number) => store.update("user", "log_metric", metric, (s) => ({ ...s, metrics: [{ id: crypto.randomUUID(), metric, value: n, unit: "reps", at: new Date().toISOString(), origin: "user" }, ...s.metrics] }));
  return (
    <div className="flex h-full flex-col justify-between">
      <div className={`text-[40px] font-semibold leading-none tracking-tight tabular-nums ${accentText[widget.appearance.accent]}`}>{total}</div>
      <div className="mt-3 flex items-center gap-1.5">
        {[5, 10].map((n) => <button key={n} onClick={() => add(n)} className="btn-soft !h-7 !px-2.5 text-[12px]">+{n}</button>)}
        <span className="ml-auto text-[11px] text-faint">today</span>
      </div>
    </div>
  );
}

export function ProgressWidget({ widget }: P) {
  const metric = widget.source.type === "metric" ? widget.source.metric : "";
  const { total } = useMetricToday(metric);
  const goal = 30;
  const pct = Math.min(1, total / goal);
  const r = 30, c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 72 72" className="h-[72px] w-[72px] -rotate-90">
        <circle cx="36" cy="36" r={r} className="stroke-raised" strokeWidth="7" fill="none" />
        <circle cx="36" cy="36" r={r} className={`${accentText[widget.appearance.accent]} transition-all duration-700`} stroke="currentColor" strokeWidth="7" strokeLinecap="round" fill="none" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <div>
        <div className="text-[26px] font-semibold leading-none tabular-nums">{total}<span className="text-sm font-normal text-faint">/{goal}</span></div>
        <div className="mt-1 text-[11.5px] text-faint">{metric} today</div>
      </div>
    </div>
  );
}

// ---------- Generic: tag list ----------
export function ListWidget({ widget, compact }: P) {
  const notes = useStore((s) => s.notes);
  const { open } = useNav();
  if (widget.source.type !== "tag_query") return null;
  const { tags, limit } = widget.source;
  const rows = notes.filter((n) => n.tags.some((t) => tags.includes(t))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, compact ? Math.min(limit, 4) : limit);
  return (
    <div>
      <ul className="flex flex-col">
        {rows.map((n) => (
          <li key={n.id}>
            <button onClick={() => open({ kind: "note", id: n.id })} className="group flex w-full items-start gap-2.5 rounded-lg py-1.5 text-left">
              <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${accentBg[widget.appearance.accent]}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] group-hover:text-ink text-ink/90">{n.title}</span>
                {!compact && n.body && <span className="block truncate text-[11.5px] text-faint">{n.body}</span>}
              </span>
              {n.origin === "ai" && <span className="chip !text-[10px]">AI</span>}
            </button>
          </li>
        ))}
        {!rows.length && <li className="py-3 text-sm text-faint">No notes tagged {tags.map((t) => `#${t}`).join(", ")} yet.</li>}
      </ul>
      <button onClick={() => open({ kind: "notes", tag: tags[0] })} className="mt-1 flex items-center gap-1 text-[12px] text-faint hover:text-ink">
        All #{tags[0]} <ChevronRight className="h-3 w-3" />
      </button>
    </div>
  );
}

// ---------- Single note ----------
export function NoteWidget({ widget }: P) {
  const notes = useStore((s) => s.notes);
  const { open } = useNav();
  const n = widget.source.type === "note" ? notes.find((x) => x.id === (widget.source as { noteId: string }).noteId) : undefined;
  if (!n) return <p className="text-sm text-faint">Note not found.</p>;
  return (
    <button onClick={() => open({ kind: "note", id: n.id })} className="block text-left">
      <p className="text-[14px] leading-relaxed text-ink/90 line-clamp-5">{n.body}</p>
    </button>
  );
}

// ---------- Quick actions ----------
export function QuickActionsWidget() {
  const { open } = useNav();
  const actions = [
    { label: "Note", icon: "✎", on: () => open({ kind: "notes" }) },
    { label: "Remember", icon: "◷", on: () => open({ kind: "remember" }) },
    { label: "Context", icon: "◎", on: () => open({ kind: "context" }) },
    { label: "Tags", icon: "#", on: () => open({ kind: "tags" }) },
  ];
  return (
    <div className="grid grid-cols-2 gap-2">
      {actions.map((a) => (
        <button key={a.label} onClick={a.on} className="flex flex-col items-start gap-2 rounded-2xl bg-raised/70 p-2.5 text-left hover:bg-raised transition-colors">
          <span className="text-[15px] text-dim">{a.icon}</span>
          <span className="text-[12.5px] font-medium">{a.label}</span>
        </button>
      ))}
    </div>
  );
}

// ---------- Insights (deliberately plain: observations, not scores) ----------
export function InsightsWidget() {
  const context = useStore((s) => s.context);
  const rows = context.filter((c) => c.enabled && (c.kind === "observation" || c.kind === "hypothesis")).slice(0, 3);
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((c) => (
        <li key={c.id} className="text-[13.5px] leading-snug">
          {c.text}
          <span className="ml-1.5 chip !text-[10px]">{c.certainty === "hypothesis" ? "Unverified" : "Observed"}</span>
        </li>
      ))}
    </ul>
  );
}

export const Icons = { Clock, MoreHorizontal };

// ---------- Next actions (suggested from GitHub, AI conversations, notes) ----------

export const SOURCE: Record<SuggestionSource, { label: string; Icon: typeof GitBranch; cls: string }> = {
  github: { label: "GitHub", Icon: GitBranch, cls: "text-ink bg-raised" },
  conversation: { label: "AI conversation", Icon: MessagesSquare, cls: "text-cyan bg-cyan/15" },
  notes: { label: "Notes", Icon: StickyNote, cls: "text-violet bg-violet/15" },
};

export function setSuggestion(projectId: string, id: string, status: NextActionSuggestion["status"]) {
  store.update("user", `${status}_suggestion`, id, (s) => ({
    ...s,
    projects: s.projects.map((p) => {
      if (p.id !== projectId) return p;
      const sg = p.suggestions?.find((x) => x.id === id);
      return {
        ...p,
        nextAction: status === "accepted" && sg ? sg.text : p.nextAction,
        suggestions: p.suggestions?.map((x) => (x.id === id ? { ...x, status } : x)),
      };
    }),
  }));
}

export function SuggestionRow({ projectId, s, project }: { projectId: string; s: NextActionSuggestion; project?: { name: string; icon: string } }) {
  const src = SOURCE[s.source];
  return (
    <div className="group flex items-start gap-3 py-2.5">
      <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg ${src.cls}`}><src.Icon className="h-3.5 w-3.5" /></span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] leading-snug">{s.text}</div>
        <div className="mt-0.5 text-[11.5px] text-faint">
          {project && <span className="text-dim">{project.icon} {project.name} · </span>}
          {s.why} <span className="text-faint/80">({src.label} · {s.ref})</span>
        </div>
      </div>
      <div className="flex shrink-0 gap-1 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
        <button onClick={() => setSuggestion(projectId, s.id, "accepted")} title="Make it the next action" className="grid h-7 w-7 place-items-center rounded-full text-faint hover:bg-mint/15 hover:text-mint"><Check className="h-3.5 w-3.5" /></button>
        <button onClick={() => setSuggestion(projectId, s.id, "dismissed")} title="Dismiss" className="grid h-7 w-7 place-items-center rounded-full text-faint hover:bg-raised hover:text-ink"><X className="h-3.5 w-3.5" /></button>
      </div>
    </div>
  );
}

export function NextActionsWidget({ compact }: P) {
  const projects = useStore((s) => s.projects);
  const rows = projects.flatMap((p) => (p.suggestions ?? []).filter((x) => x.status === "open").slice(0, compact ? 1 : 2).map((s) => ({ p, s })));
  if (!rows.length) return <p className="py-3 text-sm text-faint">No open suggestions. New ones appear when a repo or a conversation moves.</p>;
  return (
    <div>
      <div className={`grid gap-x-8 ${compact ? "" : "md:grid-cols-2"} divide-line/60`}>
        {rows.slice(0, compact ? 3 : 6).map(({ p, s }) => <SuggestionRow key={s.id} projectId={p.id} s={s} project={p} />)}
      </div>
      <p className="mt-1 text-[11px] text-faint">Sample suggestions. Later they are drafted from each project's GitHub repo and the AI conversations working on it.</p>
    </div>
  );
}
