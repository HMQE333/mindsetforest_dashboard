/**
 * The declarative widget spec a Workspace widget is made from. Agents (through
 * the mcp edge function) and the assistant both send one of these: only
 * enumerated types, sources and plain fields, never markup, CSS or code.
 *
 * supabase/functions/mcp/widget-spec.ts is the same validator for the server.
 * The two must behave the same; keep them in step (both are tested on the same cases).
 */

export const WIDGET_TYPES = [
  "list", "checklist", "table", "counter", "progress", "text",
  "feed", "next_actions", "tasks", "sessions", "reminders", "smart_notes",
] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

export const WIDGET_SIZES = ["small", "medium", "large", "wide"] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];

export const SOURCE_KINDS = [
  "static", "notes", "smart_notes", "tasks", "sessions", "reminders", "feed", "next_actions", "metric",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** How a static source is drawn: rows (the default list) or cards (a grid, for type list only). */
export const STATIC_LAYOUTS = ["rows", "cards"] as const;
export type StaticLayout = (typeof STATIC_LAYOUTS)[number];

/**
 * Hosts an item thumbnail may load from. Reason: a thumbnail URL loads by itself when the page opens,
 * so it could carry data to a server in its query string. Only known image hosts are allowed here.
 * Links are not limited this way; they load only when the user clicks them.
 */
export const THUMB_HOSTS: readonly string[] = [
  "hmqe.org", "www.hmqe.org", "ozmephoezqjlblamwrnk.supabase.co", "i.ytimg.com", "img.youtube.com", "img-c.udemycdn.com",
];

export const TASK_STATUSES = ["queued", "running", "waiting", "done", "failed", "cancelled"] as const;
export const FEED_STATUSES = ["new", "saved", "dismissed"] as const;

/** Which plain types each source can be shown as. The native types (feed, tasks, ...) pair only with their own source. */
export const KIND_TYPES: Record<SourceKind, readonly WidgetType[]> = {
  static: ["list", "checklist", "table", "text"],
  notes: ["list", "table"],
  smart_notes: ["list", "table", "smart_notes"],
  tasks: ["list", "table", "counter", "tasks"],
  sessions: ["list", "sessions"],
  reminders: ["list", "table", "reminders"],
  feed: ["list", "feed"],
  next_actions: ["list", "table", "next_actions"],
  metric: ["counter", "progress"],
};

export const MAX_STATIC_ITEMS = 30;
const MAX_TITLE = 60;
const MAX_LABEL = 200;
const MAX_DETAIL = 500;
const MAX_URL = 2000;

export interface StaticItem { label: string; detail?: string; done?: boolean; link?: string; thumb?: string }

export type WidgetSource =
  | { kind: "static"; items: StaticItem[]; layout?: StaticLayout }
  | { kind: "notes"; tags: string[]; limit: number }
  | { kind: "smart_notes"; limit: number }
  | { kind: "tasks"; status?: (typeof TASK_STATUSES)[number]; assignee?: string; limit: number }
  | { kind: "sessions"; limit: number }
  | { kind: "reminders"; limit: number }
  | { kind: "feed"; status?: (typeof FEED_STATUSES)[number]; limit: number }
  | { kind: "next_actions"; project?: string; limit: number }
  | { kind: "metric"; metric_id: string; goal?: number };

export interface WidgetSpec { title: string; type: WidgetType; source: WidgetSource; size: WidgetSize }

export type SpecResult = { ok: true; value: WidgetSpec } | { ok: false; error: string };
type R<T> = { ok: true; value: T } | { ok: false; error: string };

const bad = (error: string) => ({ ok: false as const, error });
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function keysOnly(o: Record<string, unknown>, allowed: readonly string[], where: string): string | null {
  // Fields left undefined count as absent (same as the server copy).
  for (const k of Object.keys(o)) if (o[k] !== undefined && !allowed.includes(k)) return `${where} has an unknown field "${k}"`;
  return null;
}

/** A plain text field: a string, trimmed, within the limit, with no angle brackets. */
function plainText(v: unknown, where: string, max: number, required: boolean): R<string | undefined> {
  // Only an absent field (undefined) is skipped; null is not text (same as the server copy).
  if (v === undefined) return required ? bad(`${where} is required`) : { ok: true, value: undefined };
  if (typeof v !== "string") return bad(`${where} must be text`);
  const t = v.trim();
  if (required && !t) return bad(`${where} cannot be empty`);
  if ([...t].length > max) return bad(`${where} is longer than ${max} characters`);
  if (/[<>]/.test(t)) return bad(`${where} cannot contain < or >`);
  return { ok: true, value: t };
}

/**
 * An https link: no other scheme, no spaces, control characters, < > or quotes,
 * no user:pass@ credentials, at most 2000 characters. Same rule as the server copy.
 */
export function safeHttpsUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || [...s].length > MAX_URL || !/^https:\/\/[^\s<>"\x00-\x1f\x7f]+$/i.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password || !u.hostname) return null;
    return s;
  } catch {
    return null;
  }
}

function httpsField(v: unknown, where: string): R<string | undefined> {
  if (v === undefined) return { ok: true, value: undefined };
  const u = safeHttpsUrl(v);
  return u ? { ok: true, value: u } : bad(`${where} must be an https link (max ${MAX_URL} characters, no credentials)`);
}

/** True when a thumbnail is an https link on one of THUMB_HOSTS (hostname compared exactly, lowercase). */
export function thumbHostOk(url: string): boolean {
  const s = safeHttpsUrl(url);
  if (!s) return false;
  return THUMB_HOSTS.includes(new URL(s).hostname);
}

function thumbField(v: unknown, where: string): R<string | undefined> {
  if (v === undefined) return { ok: true, value: undefined };
  const u = safeHttpsUrl(v);
  if (!u) return bad(`${where} must be an https link (max ${MAX_URL} characters, no credentials)`);
  if (!thumbHostOk(u)) return bad(`${where} must be an image from one of these hosts: ${THUMB_HOSTS.join(", ")}`);
  return { ok: true, value: u };
}

function intIn(v: unknown, where: string, min: number, max: number): R<number> {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return bad(`${where} must be a whole number from ${min} to ${max}`);
  return { ok: true, value: v };
}

function limitField(v: unknown): R<number> {
  return intIn(v, "limit", 1, 50);
}

function oneOf<T extends string>(v: unknown, list: readonly T[], where: string, required: boolean): R<T | undefined> {
  if (v === undefined) return required ? bad(`${where} is required`) : { ok: true, value: undefined };
  return (list as readonly string[]).includes(v as string) ? { ok: true, value: v as T } : bad(`${where} must be one of: ${list.join(", ")}`);
}

function staticItems(raw: unknown): R<StaticItem[]> {
  if (!Array.isArray(raw)) return bad("items must be a list");
  if (raw.length === 0) return bad("items cannot be empty");
  if (raw.length > MAX_STATIC_ITEMS) return bad(`items can hold at most ${MAX_STATIC_ITEMS}`);
  const out: StaticItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const where = `item ${i + 1}`;
    const it = raw[i];
    if (!isObj(it)) return bad(`${where} must be an object`);
    const extra = keysOnly(it, ["label", "detail", "done", "link", "thumb"], where);
    if (extra) return bad(extra);
    const label = plainText(it.label, `${where} label`, MAX_LABEL, true);
    if (!label.ok) return label;
    const detail = plainText(it.detail, `${where} detail`, MAX_DETAIL, false);
    if (!detail.ok) return detail;
    if (it.done !== undefined && typeof it.done !== "boolean") return bad(`${where} done must be true or false`);
    const link = httpsField(it.link, `${where} link`);
    if (!link.ok) return link;
    const thumb = thumbField(it.thumb, `${where} thumb`);
    if (!thumb.ok) return thumb;
    const item: StaticItem = { label: label.value! };
    if (detail.value) item.detail = detail.value;
    if (it.done !== undefined) item.done = it.done as boolean;
    if (link.value) item.link = link.value;
    if (thumb.value) item.thumb = thumb.value;
    out.push(item);
  }
  return { ok: true, value: out };
}

const SOURCE_FIELDS: Record<SourceKind, readonly string[]> = {
  static: ["kind", "items", "layout"],
  notes: ["kind", "tags", "limit"],
  smart_notes: ["kind", "limit"],
  tasks: ["kind", "status", "assignee", "limit"],
  sessions: ["kind", "limit"],
  reminders: ["kind", "limit"],
  feed: ["kind", "status", "limit"],
  next_actions: ["kind", "project", "limit"],
  metric: ["kind", "metric_id", "goal"],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The source, checked and cleaned. */
export function validateSource(raw: unknown): R<WidgetSource> {
  if (!isObj(raw)) return bad("source must be an object");
  const kind = oneOf(raw.kind, SOURCE_KINDS, "source kind", true);
  if (!kind.ok) return kind;
  const k = kind.value!;
  const extra = keysOnly(raw, SOURCE_FIELDS[k], `source ${k}`);
  if (extra) return bad(extra);

  switch (k) {
    case "static": {
      const items = staticItems(raw.items);
      if (!items.ok) return items;
      const layout = oneOf(raw.layout, STATIC_LAYOUTS, "layout", false);
      if (!layout.ok) return layout;
      const value: WidgetSource = { kind: "static", items: items.value };
      if (layout.value) value.layout = layout.value;
      return { ok: true, value };
    }
    case "notes": {
      if (!Array.isArray(raw.tags) || raw.tags.length < 1 || raw.tags.length > 10) return bad("tags must be a list of 1 to 10 tags");
      const tags: string[] = [];
      for (let i = 0; i < raw.tags.length; i++) {
        const c = plainText(raw.tags[i], `tag ${i + 1}`, 60, true);
        if (!c.ok) return c;
        // Archive tags are stored normalised: no leading #, lowercase.
        const v = c.value!.replace(/^#+/, "").trim().toLowerCase();
        if (!v) return bad(`tag ${i + 1} cannot be empty`);
        if (!tags.includes(v)) tags.push(v);
      }
      const limit = limitField(raw.limit);
      return limit.ok ? { ok: true, value: { kind: "notes", tags, limit: limit.value } } : limit;
    }
    case "smart_notes": {
      const limit = limitField(raw.limit);
      return limit.ok ? { ok: true, value: { kind: "smart_notes", limit: limit.value } } : limit;
    }
    case "tasks": {
      const status = oneOf(raw.status, TASK_STATUSES, "status", false);
      if (!status.ok) return status;
      const assignee = plainText(raw.assignee, "assignee", 60, false);
      if (!assignee.ok) return assignee;
      if (assignee.value) assignee.value = assignee.value.toLowerCase();
      const limit = limitField(raw.limit);
      if (!limit.ok) return limit;
      const value: WidgetSource = { kind: "tasks", limit: limit.value };
      if (status.value) value.status = status.value;
      if (assignee.value) value.assignee = assignee.value;
      return { ok: true, value };
    }
    case "sessions":
    case "reminders": {
      const limit = limitField(raw.limit);
      return limit.ok ? { ok: true, value: { kind: k, limit: limit.value } } : limit;
    }
    case "feed": {
      const status = oneOf(raw.status, FEED_STATUSES, "status", false);
      if (!status.ok) return status;
      const limit = limitField(raw.limit);
      if (!limit.ok) return limit;
      const value: WidgetSource = { kind: "feed", limit: limit.value };
      if (status.value) value.status = status.value;
      return { ok: true, value };
    }
    case "next_actions": {
      const project = plainText(raw.project, "project", 100, false);
      if (!project.ok) return project;
      const limit = limitField(raw.limit);
      if (!limit.ok) return limit;
      const value: WidgetSource = { kind: "next_actions", limit: limit.value };
      if (project.value) value.project = project.value;
      return { ok: true, value };
    }
    case "metric": {
      if (typeof raw.metric_id !== "string" || !UUID.test(raw.metric_id)) return bad("metric_id must be a metric id (uuid)");
      if (raw.goal !== undefined && (typeof raw.goal !== "number" || !Number.isFinite(raw.goal) || raw.goal <= 0 || raw.goal > 1e9)) {
        return bad("goal must be a number above 0 and at most 1000000000");
      }
      const value: WidgetSource = { kind: "metric", metric_id: raw.metric_id.toLowerCase() };
      if (raw.goal !== undefined) value.goal = raw.goal as number;
      return { ok: true, value };
    }
  }
}

/** A whole widget spec: { title, type, source, size? }. Unknown fields are refused. */
export function validateWidgetSpec(input: unknown): SpecResult {
  if (!isObj(input)) return bad("The widget must be an object");
  const extra = keysOnly(input, ["title", "type", "source", "size"], "The widget");
  if (extra) return bad(extra);
  const title = plainText(input.title, "title", MAX_TITLE, true);
  if (!title.ok) return title;
  const type = oneOf(input.type, WIDGET_TYPES, "type", true);
  if (!type.ok) return type;
  const size = oneOf(input.size === undefined ? "medium" : input.size, WIDGET_SIZES, "size", false);
  if (!size.ok) return size;
  const source = validateSource(input.source);
  if (!source.ok) return source;

  const kind = source.value.kind;
  const native = (["feed", "next_actions", "tasks", "sessions", "reminders", "smart_notes"] as const).includes(type.value as never);
  const allowed = KIND_TYPES[kind];
  if (!allowed.includes(type.value!)) {
    return bad(native
      ? `type ${type.value} shows a ${type.value} source, not ${kind}`
      : `a ${kind} source cannot be shown as ${type.value} (use ${allowed.join(", ")})`);
  }
  if (source.value.kind === "static" && source.value.layout === "cards" && type.value !== "list") {
    return bad("layout cards can only be used with type list");
  }
  if (type.value === "text") {
    if (source.value.kind !== "static" || source.value.items.length !== 1) return bad("text needs a static source with exactly one item");
  }
  return {
    ok: true,
    value: { title: title.value!, type: type.value!, source: source.value, size: (size.value as WidgetSize | undefined) ?? "medium" },
  };
}

/** The label for a size, for the edit bar. */
export const SIZE_LABEL_OF: Record<WidgetSize, string> = { small: "Small", medium: "Medium", large: "Large", wide: "Wide" };
