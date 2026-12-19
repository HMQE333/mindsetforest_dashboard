import { autoTitle, type ArchiveBlock } from "@/lib/archive-data";

/**
 * The Strumień (the Archive's Inbox read as a channel): the notes oldest to
 * newest with Polish day separators, messages a few minutes apart grouped
 * into one burst, and only a window of the newest ones mounted. Pure: the
 * component (ArchiveStream.tsx) owns the scrolling.
 */

/** Messages closer than this (on the same day) read as one burst: only the first shows its time. */
export const BURST_MS = 5 * 60 * 1000;
/** Messages mounted at first, and how many more each scroll to the top adds. */
export const WINDOW_STEP = 60;
/** Within this many pixels of the bottom the stream stays pinned to the newest message. */
export const NEAR_BOTTOM_PX = 80;
/** A draft this long (or with a blank line in it) is a longer text: Enter adds a line, Ctrl+Enter sends. */
export const LONG_DRAFT_CHARS = 500;

const WEEKDAYS = ["niedz", "pon", "wt", "śr", "czw", "pt", "sob"];
const MONTHS_OF = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
const MONTHS = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
const MONTHS_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];

const pad = (n: number) => String(n).padStart(2, "0");

/** The local calendar day, "2026-12-19". */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** "Dziś", "Wczoraj", "pon, 14 grudnia", with the year when it is not this one ("pt, 3 maja 2024"). */
export function dayLabel(d: Date, now: Date): string {
  const today = dayKey(now);
  if (dayKey(d) === today) return "Dziś";
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(d) === dayKey(y)) return "Wczoraj";
  const base = `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS_OF[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "grudzień 2026": the landmark over the first day of a month. */
export function monthLabel(d: Date): string {
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "21:03" */
export function timeLabel(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The title of a note that is only a picture: "Obraz · 14 gru 21:03". */
export function imageTitle(d: Date): string {
  return `Obraz · ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${timeLabel(d)}`;
}

/** A note whose every line is an "[image] url" (at least one). */
export function isImageOnly(content: string): boolean {
  const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.length > 0 && lines.every((l) => /^\[image\]\s*https?:\/\/\S+$/i.test(l));
}

/** The title the composer gives a note: "Obraz · …" for a picture alone, else the start of the text. */
export function streamTitle(content: string, now = new Date()): string {
  return isImageOnly(content) ? imageTitle(now) : autoTitle(content);
}

// -- order and grouping --------------------------------------------------------------------

const timeOf = (b: Pick<ArchiveBlock, "created_at">) => {
  const t = Date.parse(b.created_at);
  return Number.isFinite(t) ? t : 0;
};

/**
 * The notes oldest first (the cache holds them newest first; a fresh save is put at its front).
 * Notes with the same created_at come from one insert (a "---" split saved as N notes: the
 * database gives the whole statement one time), and the cache holds them in the order written,
 * so a tie keeps the cache's order: part 1 above part 2.
 */
export function toAscending<T extends Pick<ArchiveBlock, "created_at">>(blocks: readonly T[]): T[] {
  return blocks
    .map((b, i) => ({ b, t: timeOf(b), i }))
    .sort((x, y) => x.t - y.t || x.i - y.i)
    .map((x) => x.b);
}

export interface DayGroup<T> {
  key: string;
  label: string;
  /** "grudzień 2026" over the first day of a month (none over this month's days at the very top). */
  month: string | null;
  items: T[];
}

/** Ascending notes split by local day, each day labelled in Polish. */
export function groupByDay<T extends Pick<ArchiveBlock, "created_at">>(items: readonly T[], now: Date): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  let prevMonth: string | null = null;
  for (const item of items) {
    const d = new Date(timeOf(item));
    const key = dayKey(d);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(item);
      continue;
    }
    const mk = monthKey(d);
    const first = groups.length === 0;
    const month = mk === prevMonth || (first && mk === monthKey(now)) ? null : monthLabel(d);
    prevMonth = mk;
    groups.push({ key, label: dayLabel(d, now), month, items: [item] });
  }
  return groups;
}

/** Ascending notes of one day split into bursts: each next one within `gapMs` of the one before. */
export function groupBursts<T extends Pick<ArchiveBlock, "created_at">>(items: readonly T[], gapMs = BURST_MS): T[][] {
  const bursts: T[][] = [];
  let prev = -Infinity;
  for (const item of items) {
    const t = timeOf(item);
    if (bursts.length && t - prev <= gapMs) bursts[bursts.length - 1].push(item);
    else bursts.push([item]);
    prev = t;
  }
  return bursts;
}

export type StreamRow<T> =
  | { kind: "day"; key: string; label: string; month: string | null }
  | { kind: "note"; key: string; block: T; head: boolean; time: string };

/** The rows the stream renders: a separator per day, then its notes, the first of each burst marked. */
export function streamRows<T extends Pick<ArchiveBlock, "id" | "created_at">>(items: readonly T[], now: Date, gapMs = BURST_MS): StreamRow<T>[] {
  const rows: StreamRow<T>[] = [];
  for (const day of groupByDay(items, now)) {
    rows.push({ kind: "day", key: `day:${day.key}`, label: day.label, month: day.month });
    for (const burst of groupBursts(day.items, gapMs)) {
      burst.forEach((block, i) => rows.push({ kind: "note", key: block.id, block, head: i === 0, time: timeLabel(new Date(timeOf(block))) }));
    }
  }
  return rows;
}

/**
 * Where the mounted window starts. `anchor` is the created_at of the oldest
 * mounted note (kept as a time, so a note saved or deleted meanwhile does not
 * shift the window); without one, the newest `size` notes.
 */
export function windowStart(items: readonly Pick<ArchiveBlock, "created_at">[], anchor: string | null, size = WINDOW_STEP): number {
  if (anchor === null) return Math.max(0, items.length - size);
  const at = Date.parse(anchor);
  const i = items.findIndex((b) => timeOf(b) >= at);
  return i < 0 ? Math.max(0, items.length - size) : i;
}

/** The anchor after scrolling to the top: `step` older notes are mounted too. Null once there are none. */
export function growAnchor(items: readonly Pick<ArchiveBlock, "created_at">[], start: number, step = WINDOW_STEP): string | null {
  if (start <= 0 || items.length === 0) return null;
  return items[Math.max(0, start - step)].created_at;
}

/** Whether the scroll position is close enough to the bottom to stay pinned there. */
export function isNearBottom(m: { scrollTop: number; scrollHeight: number; clientHeight: number }, px = NEAR_BOTTOM_PX): boolean {
  return m.scrollHeight - m.scrollTop - m.clientHeight <= px;
}

// -- the composer's Enter ------------------------------------------------------------------

export interface EnterKey {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
}

/** A draft long enough (or with a blank line) that Enter is a new line. */
export const isLongDraft = (draft: string) => draft.length > LONG_DRAFT_CHARS || /\n[ \t]*\n/.test(draft);

/**
 * What Enter does in the composer: Ctrl/Cmd+Enter always sends, Shift+Enter
 * is a new line, plain Enter sends a short draft (a new line in a long one,
 * and always on a touch screen, which has the send button). Null: not Enter.
 */
export function enterAction(e: EnterKey, draft: string, touch: boolean): "send" | "newline" | null {
  if (e.key !== "Enter" || e.isComposing) return null;
  if (e.ctrlKey || e.metaKey) return "send";
  if (e.altKey) return null;
  if (e.shiftKey || touch || isLongDraft(draft)) return "newline";
  return "send";
}

// -- one message's parts -------------------------------------------------------------------

export type MessagePart =
  | { t: "text"; text: string }
  | { t: "image"; url: string }
  | { t: "shot"; name: string }
  | { t: "file"; name: string; url: string };

const SOURCE = /\n\nSource: ([^\n]+)\s*$/;

/** The note without the "Source: …" line the desktop tracker adds at its end, and that source. */
export function splitSource(content: string): { body: string; source: string | null } {
  const m = SOURCE.exec(content);
  return m ? { body: content.slice(0, m.index), source: m[1].trim() } : { body: content, source: null };
}

/** A note's text cut into what the stream draws: text runs, pictures, private screenshots and files. */
export function messageParts(content: string): MessagePart[] {
  const parts: MessagePart[] = [];
  const text: string[] = [];
  const flush = () => {
    const t = text.join("\n").replace(/^\n+|\n+$/g, "");
    if (t.trim()) parts.push({ t: "text", text: t });
    text.length = 0;
  };
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const img = /^\s*\[image\]\s*(https?:\/\/\S+)\s*$/i.exec(line);
    if (img) { flush(); parts.push({ t: "image", url: img[1] }); continue; }
    const shot = /^\[private-screenshot\] (shot-\d{10,16}-[a-f0-9]{8}\.(?:png|webp))\s*$/.exec(line);
    if (shot) { flush(); parts.push({ t: "shot", name: shot[1] }); continue; }
    const file = /^📎 (.+)$/.exec(line);
    const next = lines[i + 1]?.trim() ?? "";
    if (file && /^https:\/\/\S+$/.test(next)) { flush(); parts.push({ t: "file", name: file[1].trim(), url: next }); i++; continue; }
    text.push(line);
  }
  flush();
  return parts;
}
