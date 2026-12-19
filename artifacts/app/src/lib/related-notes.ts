/**
 * "Podobne": the notes nearest a note by meaning. The database gives ids and
 * a similarity only (related_archive_blocks, 20261219140000_archive_related.sql);
 * everything shown is the client's own copy of those notes. Pure.
 */

export interface RelatedRow {
  id: string;
  similarity: number;
}

/** Below this a neighbour is noise and is not listed. */
export const RELATED_MIN = 0.35;
/** "Masz już" under a just-sent note shows only when its nearest neighbour is at least this close. */
export const ALREADY_HAVE_MIN = 0.45;
/** Listed under "Podobne". */
export const RELATED_LIMIT = 5;
/** Named on the "Masz już" line. */
export const ALREADY_HAVE_LIMIT = 3;

/**
 * The RPC is not there (the migration not applied yet): PostgREST answers
 * 404 with PGRST202. Then "Podobne" simply shows nothing.
 */
export function isMissingRpc(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; status?: unknown; message?: unknown };
  if (e.code === "PGRST202" || e.code === "42883") return true;
  if (e.status === 404) return true;
  return typeof e.message === "string" && /could not find the function/i.test(e.message);
}

/** Rows as they came, made safe: an id and a finite similarity each, nearest first. */
export function cleanRows(data: unknown): RelatedRow[] {
  if (!Array.isArray(data)) return [];
  const out: RelatedRow[] = [];
  for (const r of data) {
    const id = (r as { id?: unknown })?.id;
    const raw = (r as { similarity?: unknown })?.similarity;
    const s = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    if (typeof id === "string" && id && Number.isFinite(s)) out.push({ id, similarity: s });
  }
  return out.sort((a, b) => b.similarity - a.similarity);
}

export interface Related<T> {
  block: T;
  similarity: number;
}

/**
 * The neighbours to list: held in the cache (a note deleted meanwhile, or one
 * not loaded, is left out), at least `min` close, not the note itself and not
 * one already linked either way, nearest first.
 */
export function relatedNotes<T>(
  rows: readonly RelatedRow[],
  byId: ReadonlyMap<string, T>,
  { self, exclude = [], min = RELATED_MIN, limit = RELATED_LIMIT }: { self?: string; exclude?: Iterable<string>; min?: number; limit?: number } = {},
): Related<T>[] {
  const skip = new Set(exclude);
  if (self) skip.add(self);
  const out: Related<T>[] = [];
  for (const r of [...rows].sort((a, b) => b.similarity - a.similarity)) {
    if (r.similarity < min || skip.has(r.id)) continue;
    const block = byId.get(r.id);
    if (block === undefined) continue;
    skip.add(r.id);
    out.push({ block, similarity: r.similarity });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * "Masz już: A · B · C" under a just-sent note: nothing unless the nearest
 * neighbour is at least ALREADY_HAVE_MIN close; then up to three that pass
 * the ordinary floor.
 */
export function alreadyHave<T>(rows: readonly RelatedRow[], byId: ReadonlyMap<string, T>, self?: string): Related<T>[] {
  const list = relatedNotes(rows, byId, { self, limit: ALREADY_HAVE_LIMIT });
  return list.length && list[0].similarity >= ALREADY_HAVE_MIN ? list : [];
}

/** A similarity as a whole percent, 0-100. */
export function percent(similarity: number): number {
  return Math.max(0, Math.min(100, Math.round(similarity * 100)));
}

/**
 * "Połącz": the note's text with `link` added under it as "Powiązane: [[X]]".
 * A last line that already starts "Powiązane:" takes the link after a comma;
 * a link already in the text leaves it as it is.
 */
export function withRelatedLink(content: string, link: string): string {
  if (content.includes(link)) return content;
  const base = content.replace(/\s+$/, "");
  if (!base) return `Powiązane: ${link}`;
  const lines = base.split("\n");
  const last = lines[lines.length - 1];
  if (/^Powiązane:\s*\S/.test(last)) {
    lines[lines.length - 1] = `${last}, ${link}`;
    return lines.join("\n");
  }
  return `${base}\n\nPowiązane: ${link}`;
}
