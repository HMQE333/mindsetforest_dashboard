import { useState, type ReactNode } from "react";
import { useReminders } from "@/hooks/useReminders";
import type { WorkspaceApi } from "@/hooks/useWorkspaceData";
import type { WidgetRow } from "@/hooks/useWorkspaceWidgets";
import { useFetchedSource } from "@/hooks/useWidgetSource";
import {
  feedViewRows, nextActionViewRows, reminderViewRows, sessionViewRows, showsCards, smartNoteViewRows, staticRows,
  taskMatches, taskRows, taskViewRows, type ViewRow,
} from "@/lib/workspace-data";
import { safeHttpsUrl, thumbHostOk } from "@/lib/workspace-widget-spec";
import FeedWidget from "./FeedWidget";
import NextActionsWidget from "./NextActionsWidget";
import AgentsWidget from "./AgentsWidget";
import SmartNotesWidget from "./SmartNotesWidget";

/**
 * One widget's body, by its type. The native types (feed, next_actions, tasks,
 * sessions, reminders, smart_notes) reuse the Workspace's own cards, fed the
 * rows the source asks for; the plain types render rows. Every value is shown
 * as text: no markup, and links only when they are https (checked here again).
 */
export default function WidgetBody({ w, ws, compact }: { w: WidgetRow; ws: WorkspaceApi; compact: boolean }) {
  const s = w.source;
  const fetched = useFetchedSource(w);

  // The feed card shows only new items; saved or dismissed ones are fetched and listed below.
  if (w.type === "feed" && s.kind === "feed" && (!s.status || s.status === "new")) {
    return <FeedWidget ws={{ ...ws, feed: ws.feed.slice(0, s.limit) }} compact={compact} />;
  }
  if (w.type === "next_actions" && s.kind === "next_actions") {
    const actions = ws.actions.filter((a) => !s.project || a.project === s.project).slice(0, s.limit);
    return <NextActionsWidget ws={{ ...ws, actions }} compact={compact} />;
  }
  if (w.type === "tasks" && s.kind === "tasks") {
    return <AgentsWidget ws={{ ...ws, tasks: taskRows(ws.tasks, s), sessions: [] }} compact={compact} />;
  }
  if (w.type === "sessions" && s.kind === "sessions") {
    return <AgentsWidget ws={{ ...ws, tasks: [], sessions: ws.sessions.slice(0, s.limit) }} compact={compact} />;
  }
  if (w.type === "smart_notes" && s.kind === "smart_notes") {
    return <SmartNotesWidget ws={{ ...ws, smart: ws.smart.slice(0, s.limit) }} compact={compact} />;
  }

  if (w.type === "counter" || w.type === "progress") {
    if (s.kind === "metric") return <MetricBody type={w.type} total={fetched.total} share={fetched.share} goal={s.goal} loading={fetched.loading} />;
    // A counter counts every match, not the rows the list would show.
    const tasks = s.kind === "tasks" ? taskMatches(ws.tasks, s).length : 0;
    return <CounterBody value={tasks} label="matching" />;
  }
  if (w.type === "text") {
    const item = s.kind === "static" ? s.items[0] : undefined;
    return <TextBody body={item?.detail ?? item?.label ?? ""} />;
  }

  if (s.kind === "reminders") return <ReminderRows type={w.type} limit={Math.min(s.limit, compact ? 8 : 30)} />;
  const rows = rowsFor(s, ws, fetched.rows, fetched.loading);
  if (rows === null) return <Loading />;
  if (s.kind === "static" && showsCards(w.type, s)) return <CardsBody rows={rows.slice(0, compact ? 8 : 30)} />;
  return <RowsBody type={w.type} rows={rows.slice(0, compact ? 8 : 30)} />;
}

function rowsFor(s: WidgetSourceLike, ws: WorkspaceApi, fetched: ViewRow[], loading: boolean): ViewRow[] | null {
  switch (s.kind) {
    case "static": return staticRows(s.items);
    case "notes": return loading ? null : fetched;
    case "smart_notes": return smartNoteViewRows(ws.smart, s.limit);
    case "tasks": return taskViewRows(taskRows(ws.tasks, s));
    case "sessions": return sessionViewRows(ws.sessions, s.limit);
    case "feed": return s.status && s.status !== "new" ? (loading ? null : fetched) : feedViewRows(ws.feed, s.limit);
    case "next_actions": return nextActionViewRows(ws.actions, s.project, s.limit);
    default: return [];
  }
}
type WidgetSourceLike = WidgetRow["source"];

function ReminderRows({ type, limit }: { type: WidgetRow["type"]; limit: number }) {
  const { due, upcoming } = useReminders();
  return <RowsBody type={type} rows={reminderViewRows([...due, ...upcoming], limit)} />;
}

// ---------------------------------------------------------------- plain types

function Empty() {
  return <p className="py-2 text-xs text-muted-foreground">Nothing here yet.</p>;
}
function Loading() {
  return <div className="h-9 animate-pulse rounded-xl bg-white/5" aria-hidden />;
}

function RowsBody({ type, rows }: { type: WidgetRow["type"]; rows: ViewRow[] }) {
  if (!rows.length) return <Empty />;
  if (type === "table") return <TableBody rows={rows} />;
  if (type === "checklist") return <ChecklistBody rows={rows} />;
  return <ListBody rows={rows} />;
}

/** The link wrapper: an anchor for an https link, a plain block otherwise. */
function Link({ href, className, children }: { href: string | undefined; className: string; children: ReactNode }) {
  const safe = safeHttpsUrl(href);
  if (!safe) return <div className={className}>{children}</div>;
  return <a href={safe} target="_blank" rel="noopener noreferrer" className={`${className} hover:bg-white/[0.04]`}>{children}</a>;
}

/**
 * A thumbnail, only when it passes the host allowlist (thumbHostOk). A thumb that fails is not
 * rendered at all; the caller then shows its placeholder.
 */
function ThumbImg({ src, className, size }: { src: string | undefined; className: string; size?: number }) {
  const safe = src && thumbHostOk(src) ? safeHttpsUrl(src) : null;
  if (!safe) return null;
  return (
    <img
      src={safe}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={(e) => { e.currentTarget.style.display = "none"; }}
      className={className}
    />
  );
}

/** List and checklist thumbnail: a small square on the left. */
function Thumb({ src }: { src: string | undefined }) {
  return <ThumbImg src={src} size={56} className="h-14 w-14 shrink-0 rounded-xl bg-white/5 object-cover" />;
}

/** Card grid: a 2-column grid on phones, 3 columns from md up. Each card is one link when it has one. */
function CardsBody({ rows }: { rows: ViewRow[] }) {
  if (!rows.length) return <Empty />;
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {rows.map((r) => <li key={r.key} className="min-w-0"><CardItem r={r} /></li>)}
    </ul>
  );
}

function CardItem({ r }: { r: ViewRow }) {
  // The 16:9 block is always there: a neutral placeholder when there is no usable thumb.
  const body = (
    <>
      <div className="aspect-video w-full overflow-hidden rounded-xl bg-white/5">
        <ThumbImg src={r.thumb} className="h-full w-full object-cover" />
      </div>
      <span className="mt-2 line-clamp-2 block break-words text-sm font-bold leading-snug">{r.label}</span>
      {r.detail && <span className="mt-0.5 line-clamp-2 block break-words text-[11px] text-muted-foreground">{r.detail}</span>}
    </>
  );
  const safe = safeHttpsUrl(r.link);
  if (!safe) return <div className="block rounded-xl p-1.5">{body}</div>;
  return <a href={safe} target="_blank" rel="noopener noreferrer" className="block rounded-xl p-1.5 hover:bg-white/[0.04]">{body}</a>;
}

/** List: a thumbnail on the left when there is one, the text on the right. */
function ListBody({ rows }: { rows: ViewRow[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((r) => (
        <li key={r.key}>
          <Link href={r.link} className="flex items-center gap-3 rounded-xl px-1.5 py-1.5">
            <Thumb src={r.thumb} />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-words text-sm font-medium leading-snug">{r.label}</span>
              {r.detail && <span className="mt-0.5 line-clamp-2 block break-words text-[11px] text-muted-foreground">{r.detail}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Checklist: a done box (local to this view, nothing is written back), then as a list. */
function ChecklistBody({ rows }: { rows: ViewRow[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((r) => <ChecklistRow key={r.key} r={r} />)}
    </ul>
  );
}

function ChecklistRow({ r }: { r: ViewRow }) {
  const [done, setDone] = useState(!!r.done);
  return (
    <li className="flex items-center gap-3 rounded-xl px-1.5 py-1.5">
      <input
        type="checkbox"
        checked={done}
        onChange={(e) => setDone(e.currentTarget.checked)}
        aria-label={`Done: ${r.label}`}
        className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
      />
      <Thumb src={r.thumb} />
      <Link href={r.link} className="min-w-0 flex-1 rounded-lg">
        <span className={`line-clamp-2 block break-words text-sm font-medium leading-snug ${done ? "text-muted-foreground line-through" : ""}`}>{r.label}</span>
        {r.detail && <span className="mt-0.5 line-clamp-2 block break-words text-[11px] text-muted-foreground">{r.detail}</span>}
      </Link>
    </li>
  );
}

/** Table: the link sits on the label cell only. */
function TableBody({ rows }: { rows: ViewRow[] }) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[200px] border-collapse text-left text-sm">
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-white/5 last:border-0">
              <td className="py-2 pr-3 align-top font-medium">
                {safeHttpsUrl(r.link)
                  ? <a href={safeHttpsUrl(r.link)!} target="_blank" rel="noopener noreferrer" className="break-words underline decoration-white/20 underline-offset-2 hover:decoration-foreground">{r.label}</a>
                  : <span className="break-words">{r.label}</span>}
              </td>
              <td className="py-2 align-top text-xs text-muted-foreground break-words">{r.detail ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CounterBody({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex items-baseline gap-2 py-2">
      <span className="text-4xl font-bold tabular-nums">{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

function MetricBody({ type, total, share, goal, loading }: { type: "counter" | "progress"; total: number; share: number | null; goal?: number; loading: boolean }) {
  if (loading) return <Loading />;
  const pct = share === null ? null : Math.round(share * 100);
  if (type === "counter") {
    return (
      <div className="flex items-baseline gap-2 py-2">
        <span className="text-4xl font-bold tabular-nums">{total}</span>
        <span className="text-xs text-muted-foreground">{goal ? `of ${goal} today` : "today"}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="flex items-baseline justify-between text-xs text-muted-foreground">
        <span className="tabular-nums">{total}{goal ? ` / ${goal}` : ""} today</span>
        {pct !== null && <span className="tabular-nums">{pct}%</span>}
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}>
        <div className="h-full rounded-full gradient-purple transition-[width] duration-500" style={{ width: `${pct ?? 0}%` }} />
      </div>
    </div>
  );
}

function TextBody({ body }: { body: string }) {
  return <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">{body}</p>;
}
