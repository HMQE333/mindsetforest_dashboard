/**
 * Workspace widget specs: the one validator for what a widget may contain, whether an
 * agent (MCP) or the in-app assistant asks for it. Declarative only: enumerated types
 * and sources, plain text, https links. Nothing here is markup, CSS or code.
 *
 * Identical in behaviour to supabase/functions/mcp/widget-spec.ts (the edge function
 * cannot be imported here, so the two files are kept in step by hand). The parity test
 * in workspace-widget-spec.test.ts runs one case table through both. Change them together.
 */

export const WIDGET_TYPES = [
  "list", "checklist", "table", "counter", "progress", "text", "feed",
  "next_actions", "tasks", "sessions", "reminders", "smart_notes",
] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

export const WIDGET_SIZES = ["small", "medium", "large", "wide"] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];

export const WIDGET_SOURCE_KINDS = [
  "static", "notes", "smart_notes", "tasks", "sessions", "reminders", "feed", "next_actions", "metric",
] as const;
export type WidgetSourceKind = (typeof WIDGET_SOURCE_KINDS)[number];

export const TASK_STATUSES = ["queued", "running", "waiting", "done", "failed", "cancelled"] as const;
export const FEED_STATUSES = ["new", "saved", "dismissed"] as const;

/** Which widget types can show which source. */
export const TYPES_BY_KIND: Record<WidgetSourceKind, readonly WidgetType[]> = {
  static: ["list", "checklist", "table", "text"],
  notes: ["list", "table"],
  smart_notes: ["list", "table"],
  tasks: ["list", "table", "counter"],
  sessions: ["list"],
  reminders: ["list", "table"],
  feed: ["list"],
  next_actions: ["list", "table"],
  metric: ["counter", "progress"],
};

export interface StaticItem {
  label: string;
  detail?: string;
  done?: boolean;
  link?: string;
  thumb?: string;
}

export type WidgetSource =
  | { kind: "static"; items: StaticItem[] }
  | { kind: "notes"; tags: string[]; limit: number }
  | { kind: "smart_notes"; limit: number }
  | { kind: "tasks"; status?: (typeof TASK_STATUSES)[number]; assignee?: string; limit: number }
  | { kind: "sessions"; limit: number }
  | { kind: "reminders"; limit: number }
  | { kind: "feed"; status?: (typeof FEED_STATUSES)[number]; limit: number }
  | { kind: "next_actions"; project?: string; limit: number }
  | { kind: "metric"; metric_id: string; goal?: number };

export interface WidgetSpec {
  title: string;
  type: WidgetType;
  size: WidgetSize;
  source: WidgetSource;
}

export type WidgetResult = { ok: true; value: WidgetSpec } | { ok: false; error: string };

class SpecError extends Error {}

function fail(message: string): never {
  throw new SpecError(message);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Unknown fields are refused, not ignored. Fields left undefined count as absent. */
function onlyKeys(o: Record<string, unknown>, where: string, allowed: readonly string[]) {
  for (const k of Object.keys(o)) {
    if (o[k] !== undefined && !allowed.includes(k)) fail(`${where} has an unknown field "${k}"`);
  }
}

/** Plain text: trimmed, counted in characters, no < or >. Optional empty text counts as absent. */
function text(v: unknown, where: string, max: number, required: boolean): string | undefined {
  if (v === undefined) {
    if (required) fail(`${where} is required`);
    return undefined;
  }
  if (typeof v !== "string") fail(`${where} must be text`);
  const s = v.trim();
  if (s === "") {
    if (required) fail(`${where} cannot be empty`);
    return undefined;
  }
  if ([...s].length > max) fail(`${where} is longer than ${max} characters`);
  if (/[<>]/.test(s)) fail(`${where} cannot contain < or >`);
  return s;
}

/** An https link only: no spaces, control characters, < > or quotes, no user name or password. */
function httpsLink(v: unknown, where: string): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string") fail(`${where} must be an https link`);
  const s = v.trim();
  if ([...s].length > 2000) fail(`${where} is longer than 2000 characters`);
  if (!/^https:\/\/[^\s<>"\x00-\x1f\x7f]+$/i.test(s)) fail(`${where} must be an https link without spaces, < or >`);
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    fail(`${where} is not a valid link`);
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || !url.hostname) {
    fail(`${where} must be a plain https link (no user name or password)`);
  }
  return s;
}

function whole(v: unknown, where: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    fail(`${where} must be a whole number from ${min} to ${max}`);
  }
  return v;
}

function oneOf<T extends string>(v: unknown, where: string, allowed: readonly T[]): T {
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) {
    fail(`${where} must be one of: ${allowed.join(", ")}`);
  }
  return v as T;
}

function staticItem(it: unknown, where: string): StaticItem {
  if (!isObject(it)) fail(`${where} must be an object`);
  onlyKeys(it, where, ["label", "detail", "done", "link", "thumb"]);
  const out: StaticItem = { label: text(it.label, `${where}.label`, 200, true) as string };
  const detail = text(it.detail, `${where}.detail`, 500, false);
  if (detail !== undefined) out.detail = detail;
  if (it.done !== undefined) {
    if (typeof it.done !== "boolean") fail(`${where}.done must be true or false`);
    out.done = it.done;
  }
  const link = httpsLink(it.link, `${where}.link`);
  if (link !== undefined) out.link = link;
  const thumb = httpsLink(it.thumb, `${where}.thumb`);
  if (thumb !== undefined) out.thumb = thumb;
  return out;
}

function source(s: Record<string, unknown>): WidgetSource {
  const kind = oneOf(s.kind, "source.kind", WIDGET_SOURCE_KINDS);
  const limit = () => whole(s.limit, "source.limit", 1, 50);
  switch (kind) {
    case "static": {
      onlyKeys(s, "source", ["kind", "items"]);
      const items = s.items;
      if (!Array.isArray(items)) fail("source.items must be a list");
      if (items.length > 30) fail("source.items can have at most 30 items");
      return { kind, items: items.map((it, i) => staticItem(it, `source.items[${i}]`)) };
    }
    case "notes": {
      onlyKeys(s, "source", ["kind", "tags", "limit"]);
      const tagsIn = s.tags;
      if (!Array.isArray(tagsIn) || tagsIn.length < 1 || tagsIn.length > 10) fail("source.tags must be a list of 1 to 10 tags");
      const tags = [...new Set(tagsIn.map((t, i) => {
        const v = (text(t, `source.tags[${i}]`, 60, true) as string).replace(/^#+/, "").trim().toLowerCase();
        if (v === "") fail(`source.tags[${i}] cannot be empty`);
        return v;
      }))];
      return { kind, tags, limit: limit() };
    }
    case "smart_notes": {
      onlyKeys(s, "source", ["kind", "limit"]);
      return { kind, limit: limit() };
    }
    case "tasks": {
      onlyKeys(s, "source", ["kind", "status", "assignee", "limit"]);
      const status = s.status === undefined ? undefined : oneOf(s.status, "source.status", TASK_STATUSES);
      const assignee = text(s.assignee, "source.assignee", 60, false)?.toLowerCase();
      return { kind, ...(status !== undefined ? { status } : {}), ...(assignee !== undefined ? { assignee } : {}), limit: limit() };
    }
    case "sessions": {
      onlyKeys(s, "source", ["kind", "limit"]);
      return { kind, limit: limit() };
    }
    case "reminders": {
      onlyKeys(s, "source", ["kind", "limit"]);
      return { kind, limit: limit() };
    }
    case "feed": {
      onlyKeys(s, "source", ["kind", "status", "limit"]);
      const status = s.status === undefined ? undefined : oneOf(s.status, "source.status", FEED_STATUSES);
      return { kind, ...(status !== undefined ? { status } : {}), limit: limit() };
    }
    case "next_actions": {
      onlyKeys(s, "source", ["kind", "project", "limit"]);
      const project = text(s.project, "source.project", 100, false);
      return { kind, ...(project !== undefined ? { project } : {}), limit: limit() };
    }
    case "metric": {
      onlyKeys(s, "source", ["kind", "metric_id", "goal"]);
      const id = s.metric_id;
      if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        fail("source.metric_id must be the id of one of your metrics");
      }
      if (s.goal !== undefined && (typeof s.goal !== "number" || !Number.isFinite(s.goal) || s.goal <= 0 || s.goal > 1e9)) {
        fail("source.goal must be a number above 0");
      }
      return { kind, metric_id: id.toLowerCase(), ...(s.goal !== undefined ? { goal: s.goal as number } : {}) };
    }
  }
}

/**
 * Check a whole widget (title, type, source, size). Returns the normalized spec or
 * the first problem in plain words. Used on create, and on update with the merged result.
 */
export function validateWidgetSpec(input: unknown): WidgetResult {
  try {
    if (!isObject(input)) fail("The widget must be an object");
    onlyKeys(input, "widget", ["title", "type", "source", "size"]);
    const title = text(input.title, "title", 60, true) as string;
    const type = oneOf(input.type, "type", WIDGET_TYPES);
    const size: WidgetSize = input.size === undefined ? "medium" : oneOf(input.size, "size", WIDGET_SIZES);
    if (!isObject(input.source)) fail("source must be an object with a kind");
    const src = source(input.source);
    if (!TYPES_BY_KIND[src.kind].includes(type)) {
      fail(`type "${type}" cannot show a ${src.kind} source (allowed types: ${TYPES_BY_KIND[src.kind].join(", ")})`);
    }
    if (type === "text" && (src.kind !== "static" || src.items.length !== 1)) {
      fail('type "text" needs a static source with exactly one item (its detail is the body)');
    }
    return { ok: true, value: { title, type, size, source: src } };
  } catch (e) {
    if (e instanceof SpecError) return { ok: false, error: e.message };
    throw e;
  }
}
