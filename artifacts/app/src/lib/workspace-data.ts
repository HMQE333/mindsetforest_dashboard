/**
 * Workspace data: the rows agents write (supabase/migrations/20261210130000_agent_work.sql)
 * and the pure rules the widgets apply to them. Text in these rows comes from
 * agents and the web: it is shown as plain text, never as markup or instructions.
 */

export type TaskStatus = "queued" | "running" | "waiting" | "done" | "failed" | "cancelled";
export interface AgentTask {
  id: string; created_by: string; assignee: string; title: string; instruction: string;
  project: string | null; status: TaskStatus; progress: string; result: string | null;
  error: string | null; created_at: string; updated_at: string;
}

export type QuestionKind = "approve" | "choice" | "text" | "login";
export interface AgentQuestion {
  id: string; task_id: string | null; agent_name: string; kind: QuestionKind; question: string;
  detail: string | null; options: unknown; status: "open" | "answered" | "cancelled"; created_at: string;
  /** Embedded from agent_tasks through task_id. */
  task?: { title: string } | null;
}

export interface AgentSession {
  id: string; agent_name: string; project: string | null; title: string; summary: string;
  status: "active" | "idle" | "done"; pending: unknown; url: string | null; updated_at: string;
}

export type FeedKind = "video" | "podcast" | "article" | "course" | "concept" | "rediscover";
export interface FeedItem {
  id: string; agent_name: string; kind: FeedKind; title: string; url: string; source: string;
  minutes: number | null; category: string; reason: string; thumbnail_url: string | null;
  status: "new" | "saved" | "dismissed"; feedback: "more" | "less" | null; created_at: string;
}

export type NextActionSource = "github" | "conversation" | "notes" | "agent";
export interface NextAction {
  id: string; agent_name: string; project: string; text: string; why: string;
  source: NextActionSource; ref: string; status: "open" | "accepted" | "dismissed" | "done"; created_at: string;
}

export interface SmartNote { id: string; title: string; smart: unknown; updated_at: string }

// ---------------------------------------------------------------- questions

/** The choices of a `choice` question: strings only, trimmed, no blanks or repeats. */
export function questionOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const o of raw) {
    const s = typeof o === "string" ? o.trim() : typeof o === "number" ? String(o) : "";
    if (s && s.length <= 200 && !out.includes(s)) out.push(s);
  }
  return out.slice(0, 12);
}

/** What the user did with a question, as the widget sees it. */
export type QuestionReply =
  | { kind: "approve"; approve: boolean }
  | { kind: "choice"; option: string }
  | { kind: "text"; text: string }
  | { kind: "login" };

export type AnswerResult = { ok: true; answer: string } | { ok: false; error: string };

/** The stored answer for a reply: approve → 'yes' / 'no', choice → one of the options, text → the text, login → 'done'. */
export function answerFor(q: Pick<AgentQuestion, "kind" | "options">, reply: QuestionReply): AnswerResult {
  if (reply.kind !== q.kind) return { ok: false, error: "That answer does not fit this question" };
  switch (reply.kind) {
    case "approve":
      return { ok: true, answer: reply.approve ? "yes" : "no" };
    case "choice":
      return questionOptions(q.options).includes(reply.option)
        ? { ok: true, answer: reply.option }
        : { ok: false, error: "Pick one of the options" };
    case "text": {
      const t = reply.text.trim();
      if (!t) return { ok: false, error: "Write an answer first" };
      if (t.length > 5000) return { ok: false, error: "The answer is longer than 5000 characters" };
      return { ok: true, answer: t };
    }
    case "login":
      return { ok: true, answer: "done" };
  }
}

/** The update that settles a question. Only the signed-in user writes it, through the app. */
export function answerPatch(answer: string, now = new Date()) {
  return { status: "answered" as const, answer, answered_at: now.toISOString() };
}

// ---------------------------------------------------------------- tasks

/** The agent_tasks row "Ask Fleet" inserts: title is the first line, the instruction the whole text. */
export function fleetTask(text: string): { assignee: "fleet"; created_by: "user"; title: string; instruction: string } | null {
  const body = text.trim();
  if (!body) return null;
  const first = body.split("\n").map((l) => l.trim()).find(Boolean) ?? body;
  const title = first.length > 200 ? `${first.slice(0, 199).trimEnd()}…` : first;
  return { assignee: "fleet", created_by: "user", title, instruction: body.slice(0, 10000) };
}

export const canCancel = (status: TaskStatus) => status === "queued" || status === "running";

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  queued: "Queued", running: "Running", waiting: "Waiting on you", done: "Done", failed: "Failed", cancelled: "Cancelled",
};

/** One line of a long result, for the card. */
export function preview(text: string | null | undefined, max = 140): string {
  const s = (text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** Tasks in flight first (running, waiting, queued), then the rest; newest first within each. */
export function sortTasks(tasks: readonly AgentTask[]): AgentTask[] {
  const rank: Record<TaskStatus, number> = { running: 0, waiting: 1, queued: 2, failed: 3, done: 4, cancelled: 5 };
  return [...tasks].sort((a, b) => rank[a.status] - rank[b.status] || b.updated_at.localeCompare(a.updated_at));
}

// ---------------------------------------------------------------- sessions

/** What a session says waits on the user: strings only. */
export function sessionPending(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()).slice(0, 10);
}

export interface SessionGroup { agent: string; sessions: AgentSession[] }

/** Sessions by agent; within an agent active first, then idle, then done, newest first. Agents with something active lead. */
export function groupSessions(sessions: readonly AgentSession[]): SessionGroup[] {
  const rank = { active: 0, idle: 1, done: 2 } as const;
  const by = new Map<string, AgentSession[]>();
  for (const s of sessions) by.set(s.agent_name, [...(by.get(s.agent_name) ?? []), s]);
  const groups = [...by].map(([agent, list]) => ({
    agent,
    sessions: list.sort((a, b) => rank[a.status] - rank[b.status] || b.updated_at.localeCompare(a.updated_at)),
  }));
  return groups.sort((a, b) =>
    rank[a.sessions[0].status] - rank[b.sessions[0].status] || b.sessions[0].updated_at.localeCompare(a.sessions[0].updated_at),
  );
}

// ---------------------------------------------------------------- next actions

export interface ProjectGroup { project: string; actions: NextAction[] }

/** Open actions by project: the project with the most open actions first, then by name; oldest action first within one. */
export function groupNextActions(actions: readonly NextAction[]): ProjectGroup[] {
  const by = new Map<string, NextAction[]>();
  for (const a of actions) {
    if (a.status !== "open") continue;
    const key = a.project.trim() || "Other";
    by.set(key, [...(by.get(key) ?? []), a]);
  }
  return [...by]
    .map(([project, list]) => ({ project, actions: list.sort((a, b) => a.created_at.localeCompare(b.created_at)) }))
    .sort((a, b) => b.actions.length - a.actions.length || a.project.localeCompare(b.project));
}

/** A ref worth linking to: only http(s) URLs. Anything else shows as text. */
export function safeHref(ref: string | null | undefined): string | null {
  const s = (ref ?? "").trim();
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- feed

/** The Archive note "Save to Archive" makes from a feed card. */
export function feedNote(item: Pick<FeedItem, "title" | "url" | "reason">) {
  const reason = item.reason.trim();
  return {
    title: item.title.trim().slice(0, 300),
    content: reason ? `${reason}\n\n${item.url}` : item.url,
    tags: ["feed"],
    source_url: item.url,
  };
}

export const FEED_KIND_LABEL: Record<FeedKind, string> = {
  video: "Video", podcast: "Podcast", article: "Article", course: "Course", concept: "Concept", rediscover: "From your notes",
};

// ---------------------------------------------------------------- smart notes

/** The purpose line of a smart note (archive_blocks.smart), or "" when it has none. */
export function smartPurpose(smart: unknown): string {
  if (!smart || typeof smart !== "object") return "";
  const p = (smart as { purpose?: unknown }).purpose;
  return typeof p === "string" ? p.trim() : "";
}
