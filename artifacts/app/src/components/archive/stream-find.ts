import type { ArchiveBlock } from "@/lib/archive-data";
import { matchesQuery } from "./archive-index";
import { dayKey } from "./stream-model";

/**
 * Jumping and finding in the Strumień (StreamJumpBar.tsx): a day picked in
 * the calendar, a word found in a note, a note named by ?note=. Finding marks
 * the notes that match and steps through them; it never filters the stream.
 * Pure: ArchiveStream.tsx grows its window and scrolls.
 */

const timeOf = (b: Pick<ArchiveBlock, "created_at">) => {
  const t = Date.parse(b.created_at);
  return Number.isFinite(t) ? t : 0;
};

/** The query as matchesQuery takes it: trimmed, lower case. */
export const normalizeQuery = (q: string) => q.trim().toLowerCase();

/** Indices (into the ascending notes) of every note whose title, text or tags hold `q`. Empty for an empty query. */
export function findHits(items: readonly ArchiveBlock[], q: string): number[] {
  const query = normalizeQuery(q);
  if (!query) return [];
  const hits: number[] = [];
  items.forEach((b, i) => {
    if (matchesQuery(b, query, true)) hits.push(i);
  });
  return hits;
}

/**
 * The next position in a list of `count` hits, going older (-1, up) or newer
 * (+1, down), wrapping round at either end. From nowhere (-1) the first step
 * either way lands on the newest hit, the one nearest the bottom.
 */
export function stepHit(count: number, current: number, dir: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return count - 1;
  return (current + dir + count) % count;
}

/** Notes mounted above a jump's target, so it does not land at the very top and set off a grow at once. */
export const JUMP_CONTEXT = 20;

/**
 * The window anchor that mounts the note at `index` when it is above the
 * mounted window (which starts at `start`): `context` notes before it, so
 * there is something above it. Null when it is already mounted.
 */
export function anchorToShow(items: readonly Pick<ArchiveBlock, "created_at">[], index: number, start: number, context = JUMP_CONTEXT): string | null {
  if (index < 0 || index >= items.length || index >= start) return null;
  return items[Math.max(0, index - context)].created_at;
}

/** The first note on the local day `key` ("2024-12-19") or the nearest day after it with notes; -1 when there is none after. */
export function dayStartIndex(items: readonly Pick<ArchiveBlock, "created_at">[], key: string): number {
  return items.findIndex((b) => dayKey(new Date(timeOf(b))) >= key);
}

/** The local days that have notes, one Date (local midnight) each, oldest first: the calendar's dots. */
export function noteDays(items: readonly Pick<ArchiveBlock, "created_at">[]): Date[] {
  const seen = new Set<string>();
  const days: Date[] = [];
  for (const b of items) {
    const d = new Date(timeOf(b));
    const key = dayKey(d);
    if (seen.has(key)) continue;
    seen.add(key);
    days.push(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
  }
  return days;
}

/** The note named in the address (?note=<id>), or null. */
export function noteParam(search: string): string | null {
  const id = new URLSearchParams(search).get("note");
  return id && id.trim() ? id.trim() : null;
}

/** "3 z 12", "– z 12" while none of them is the current one, or "brak" when nothing matches. */
export function hitLabel(count: number, current: number): string {
  if (count === 0) return "brak";
  return `${current >= 0 && current < count ? current + 1 : "–"} z ${count}`;
}

/** `text` cut where it holds `q` (case blind), each piece flagged when it is the match: what the stream marks. */
export function splitMarks(text: string, q: string): { text: string; hit: boolean }[] {
  const query = normalizeQuery(q);
  if (!query || !text) return text ? [{ text, hit: false }] : [];
  const lower = text.toLowerCase();
  // Lower-casing can change a string's length (rare letters): then the text is left unmarked rather than cut wrongly.
  if (lower.length !== text.length) return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let from = 0;
  for (let i = lower.indexOf(query); i >= 0; i = lower.indexOf(query, i + query.length)) {
    if (i > from) out.push({ text: text.slice(from, i), hit: false });
    out.push({ text: text.slice(i, i + query.length), hit: true });
    from = i + query.length;
  }
  if (from < text.length) out.push({ text: text.slice(from), hit: false });
  return out;
}
