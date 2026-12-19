/**
 * "Z archiwum": one old note brought back quietly, just above the Strumień's
 * composer. Pure and deterministic: the pick hangs on the local day and the
 * note ids through a hash, so a reload shows the same note all day and the
 * next day shows another, with nothing stored. Answers are `block_reviews`
 * rows (insert-only): 3 means seen or done, 2 means later.
 *
 *  - reviewed today (any answer, the Digest included): hidden until tomorrow,
 *    and today's pick is not refilled by another note;
 *  - a 3 (or a Digest "Zapomniałem", 1) in the last 60 days: left out, so
 *    "Nie wracaj" keeps a note away for at least two months;
 *  - an older "Później" (2) does not keep it out.
 *
 * Priority: (a) "on this day", the same day and month one or more years ago,
 * or exactly 1, 3 or 6 months ago; (b) "zapomniane", older than 21 days,
 * starred first. Links, reels and pictures are included: unlike the Digest
 * this asks nothing, it only shows.
 */

export interface ResurfaceBlock {
  id: string;
  title?: string | null;
  content?: string | null;
  created_at: string;
  is_starred?: boolean | null;
}

export interface ResurfaceReview {
  rating: number;
  reviewed_at: string;
}

export interface Echo<T extends ResurfaceBlock = ResurfaceBlock> {
  block: T;
  kind: "day" | "forgotten";
  /** "rok temu", "3 mies. temu", "zapisane 5 tyg. temu". */
  reason: string;
  /** Answered today: its slot stays, shown empty, so nothing moves up to fill it. */
  done: boolean;
}

const DAY_MS = 86_400_000;
/** A 1 or 3 this recent keeps a note out of "Z archiwum". */
export const ECHO_QUIET_DAYS = 60;
/** "Nie wracaj": a block_reviews rating of its own, so the Digest keeps it away too (180 days). */
export const RATING_DISMISS = 0;
export const DISMISS_QUIET_DAYS = 180;
/** "Zapomniane" are older than this. */
export const FORGOTTEN_AFTER_DAYS = 21;
/** Months back that count as "on this day". */
const MONTHS_BACK = [1, 3, 6] as const;

/** Digest: a never-rated note older than this joins the rotating backlog. */
export const BACKLOG_AFTER_DAYS = 91.5;
/** Digest: the backlog comes round once in this many days. */
export const BACKLOG_CYCLE = 30;
/** Digest: at most this many backlog notes a day. */
export const BACKLOG_PER_DAY = 3;

/** How many "Z archiwum" notes the stream shows: 0 (off), 1 or 3. */
export type EchoCount = 0 | 1 | 3;
export const ECHO_COUNTS: readonly EchoCount[] = [0, 1, 3];

/** The stored setting; anything unknown (nothing stored yet) is 1. */
export function parseEchoCount(raw: string | null | undefined): EchoCount {
  if (raw === null || raw === undefined || raw === "") return 1;
  const n = Number(raw);
  return n === 0 || n === 3 ? n : 1;
}

/** FNV-1a, 32 bits: a stable number for a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The local calendar day, "2026-12-19". */
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whole local days since 1970-01-01: the same number all day, one more tomorrow. */
export function dayIndex(d: Date): number {
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

/** The same local day `months` months before `d`, or null when it does not exist (31 March - 1 month). */
function monthsBefore(d: Date, months: number): string | null {
  const back = new Date(d.getFullYear(), d.getMonth() - months, d.getDate());
  return back.getDate() === d.getDate() ? localDay(back) : null;
}

/** Polish plural: 1 rok, 2-4 lata, 5+ lat (12-14 lat, 22-24 lata). */
export function yearsWord(n: number): string {
  if (n === 1) return "rok";
  const tens = n % 100;
  return n % 10 >= 2 && n % 10 <= 4 && (tens < 10 || tens >= 20) ? "lata" : "lat";
}

const yearsAgo = (n: number) => (n === 1 ? "rok temu" : `${n} ${yearsWord(n)} temu`);

/** How long ago a note was saved, roughly: "5 tyg. temu", "3 mies. temu", "2 lata temu". */
export function agoLabel(created: Date, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - created.getTime()) / DAY_MS));
  if (days < 60) return `${Math.max(1, Math.floor(days / 7))} tyg. temu`;
  const months = (now.getFullYear() - created.getFullYear()) * 12 + now.getMonth() - created.getMonth() - (now.getDate() < created.getDate() ? 1 : 0);
  if (months < 12) return `${Math.max(2, months)} mies. temu`;
  return yearsAgo(Math.floor(months / 12));
}

/** "On this day": the label when the note was saved on today's date some years or 1/3/6 months ago, else null. */
export function onThisDay(created: Date, now: Date): string | null {
  const years = now.getFullYear() - created.getFullYear();
  if (years >= 1 && created.getMonth() === now.getMonth() && created.getDate() === now.getDate()) return yearsAgo(years);
  const day = localDay(created);
  for (const m of MONTHS_BACK) {
    if (monthsBefore(now, m) === day) return m === 1 ? "miesiąc temu" : m === 6 ? "pół roku temu" : `${m} mies. temu`;
  }
  return null;
}

/** Whether a note is kept out of today's "Z archiwum" by its answers. */
export function echoQuiet(reviews: readonly ResurfaceReview[] | undefined, now: Date): boolean {
  if (!reviews?.length) return false;
  const today = localDay(now);
  for (const r of reviews) {
    const at = new Date(r.reviewed_at);
    if (Number.isNaN(at.getTime())) continue;
    if (localDay(at) === today) return true;
    const quietDays = r.rating === RATING_DISMISS ? DISMISS_QUIET_DAYS : ECHO_QUIET_DAYS;
    if (r.rating !== 2 && now.getTime() - at.getTime() < quietDays * DAY_MS) return true;
  }
  return false;
}

const hasBody = (b: ResurfaceBlock) => !!(b.title?.trim() || b.content?.trim());

/**
 * Today's "Z archiwum" slots, best first (`n` at most). `reviewsByBlock`
 * holds every answer; the pick is made from the answers given before today,
 * and one answered today only marks its slot `done` (the caller hides it):
 * nothing comes in to replace it, so the list shrinks through the day and
 * never turns into a feed.
 */
export function pickResurface<T extends ResurfaceBlock>(
  blocks: readonly T[],
  reviewsByBlock: ReadonlyMap<string, readonly ResurfaceReview[]>,
  now: Date,
  n: number,
): Echo<T>[] {
  if (n <= 0) return [];
  const today = localDay(now);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day: { echo: Echo<T>; rank: number; years: boolean }[] = [];
  const forgotten: { echo: Echo<T>; rank: number; starred: boolean }[] = [];
  for (const b of blocks) {
    const created = new Date(b.created_at);
    if (Number.isNaN(created.getTime()) || !hasBody(b)) continue;
    const all = reviewsByBlock.get(b.id);
    // The day's pick is made from what was known when the day began.
    const before = all?.filter((r) => new Date(r.reviewed_at) < startOfToday);
    if (echoQuiet(before, now)) continue;
    const rank = hashString(today + b.id);
    const label = onThisDay(created, now);
    if (label) {
      day.push({ echo: { block: b, kind: "day", reason: label, done: false }, rank, years: created.getMonth() === now.getMonth() && created.getDate() === now.getDate() });
    } else if (now.getTime() - created.getTime() > FORGOTTEN_AFTER_DAYS * DAY_MS) {
      forgotten.push({ echo: { block: b, kind: "forgotten", reason: `zapisane ${agoLabel(created, now)}`, done: false }, rank, starred: !!b.is_starred });
    }
  }
  // Years back before months back.
  day.sort((a, b) => Number(b.years) - Number(a.years) || a.rank - b.rank);
  forgotten.sort((a, b) => Number(b.starred) - Number(a.starred) || a.rank - b.rank);
  return [...day, ...forgotten].slice(0, n).map(({ echo }) => ({ ...echo, done: echoQuiet(reviewsByBlock.get(echo.block.id), now) }));
}

/** Digest: whether a never-rated note older than the ladder's last rung is in today's backlog turn. */
export function backlogTurn(id: string, created: Date, now: Date): boolean {
  if ((now.getTime() - created.getTime()) / DAY_MS <= BACKLOG_AFTER_DAYS) return false;
  return hashString(id) % BACKLOG_CYCLE === dayIndex(now) % BACKLOG_CYCLE;
}

/** Digest: today's backlog notes, at most `cap`, the same ones all day. */
export function backlogToday<T extends { id: string; created_at: string }>(blocks: readonly T[], now: Date, cap = BACKLOG_PER_DAY): T[] {
  const today = localDay(now);
  return blocks
    .filter((b) => backlogTurn(b.id, new Date(b.created_at), now))
    .sort((a, b) => hashString(today + a.id) - hashString(today + b.id))
    .slice(0, cap);
}
