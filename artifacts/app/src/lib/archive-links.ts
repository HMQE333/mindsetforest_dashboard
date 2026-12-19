import type { ArchiveBlock } from "@/lib/archive-data";
import type { WikiLink } from "@/lib/kos-vault";

/**
 * Links between Archive notes, read from the notes' own text: a link is
 * `[[Tytuł]]` (a unique title) or `[[#ab12cd34|Tytuł]]` (the first 8
 * characters of the note's id, for a title that is not unique, empty or only
 * a picture's). No links table: what links where, and the backlinks, are
 * worked out here from the notes the client already holds. Pure.
 */

export type LinkBlock = Pick<ArchiveBlock, "id" | "title" | "content" | "created_at">;

export interface ArchiveLinkIndex<T extends LinkBlock = LinkBlock> {
  /** The notes as given (newest first, as the cache holds them). */
  blocks: readonly T[];
  byId: Map<string, T>;
  /**
   * Normalised title -> the oldest note with it. A `[[Tytuł]]` is only written
   * while the title is unique (linkFor), so the oldest note is the one it meant:
   * a later note with the same title does not take the link over.
   */
  byTitle: Map<string, string>;
  /** Normalised title -> how many notes have it. */
  titleCount: Map<string, number>;
  /** The id's first 8 characters (lower case) -> the id. */
  byIdPrefix: Map<string, string>;
  /** Note id -> the notes its text links to, in the order written, each once. */
  outgoing: Map<string, string[]>;
  /** Note id -> the notes whose text links to it, newest first, each once. */
  backlinks: Map<string, string[]>;
}

/** How a title is compared: case, spacing and Unicode form do not matter. */
export function normTitle(s: string): string {
  return s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

export const idPrefix = (id: string) => id.slice(0, 8).toLowerCase();

/** `[[#ab12cd34]]` or `[[#ab12cd34|Tytuł]]`: a link to a note by its id. */
const ID_LINK = /^!?\[\[#([0-9a-f]{8})(?:\|([^\]\n]*))?\]\]$/i;

/**
 * The id form of a link as a WikiLink (the vault's parser needs a name before
 * the "#", so it does not read these): no target, the id as its anchor.
 */
export function idWikiLink(raw: string): WikiLink | null {
  const m = ID_LINK.exec(raw);
  if (!m) return null;
  return { target: "", name: "", anchor: m[1].toLowerCase(), alias: m[2]?.trim() || null };
}

/** Every `[[…]]` in a note's text, as written: an id (the 8 characters) or a title. */
const ANY_LINK = /\[\[(?:#([0-9a-f]{8})|([^\]|#\n]+)(?:#[^\]|\n]*)?)(?:\|([^\]\n]*))?\]\]/gi;

/** Text with every [[link]] as the words it shows (its alias, else its title): for a title made from a note's start. */
export function plainLinks(text: string): string {
  if (!text.includes("[[")) return text;
  return text.replace(ANY_LINK, (_, id8: string | undefined, title: string | undefined, alias: string | undefined) => alias?.trim() || title?.trim() || `#${id8}`);
}

export type LinkRef = { id8: string } | { title: string };

export function linkRefs(text: string): LinkRef[] {
  if (!text.includes("[[")) return [];
  const out: LinkRef[] = [];
  for (const m of text.matchAll(ANY_LINK)) {
    if (m[1]) out.push({ id8: m[1].toLowerCase() });
    else if (m[2]?.trim()) out.push({ title: m[2].trim().replace(/\.md$/i, "") });
  }
  return out;
}

function resolveRef(index: Pick<ArchiveLinkIndex, "byIdPrefix" | "byTitle">, ref: LinkRef): string | null {
  if ("id8" in ref) return index.byIdPrefix.get(ref.id8) ?? null;
  const t = normTitle(ref.title);
  const hit = index.byTitle.get(t);
  if (hit) return hit;
  // "Folder/Name" from an Obsidian import: the name alone.
  const slash = ref.title.lastIndexOf("/");
  return slash >= 0 ? index.byTitle.get(normTitle(ref.title.slice(slash + 1))) ?? null : null;
}

export function indexArchive<T extends LinkBlock>(blocks: readonly T[]): ArchiveLinkIndex<T> {
  const byId = new Map<string, T>();
  const byTitle = new Map<string, string>();
  const titleCount = new Map<string, number>();
  const byIdPrefix = new Map<string, string>();
  const titleAt = new Map<string, number>();
  for (const b of blocks) {
    byId.set(b.id, b);
    const p = idPrefix(b.id);
    if (!byIdPrefix.has(p)) byIdPrefix.set(p, b.id);
    const t = normTitle(b.title || "");
    if (!t) continue;
    titleCount.set(t, (titleCount.get(t) ?? 0) + 1);
    // The oldest keeps the title (by its time, whatever order the notes come in; ties: the first seen).
    const at = Date.parse(b.created_at);
    const when = Number.isNaN(at) ? Infinity : at;
    if (!byTitle.has(t) || when < (titleAt.get(t) ?? Infinity)) {
      byTitle.set(t, b.id);
      titleAt.set(t, when);
    }
  }
  const outgoing = new Map<string, string[]>();
  const backlinks = new Map<string, string[]>();
  for (const b of blocks) {
    const refs = linkRefs(b.content);
    if (!refs.length) continue;
    const out: string[] = [];
    for (const r of refs) {
      const to = resolveRef({ byIdPrefix, byTitle }, r);
      if (!to || to === b.id || out.includes(to)) continue;
      out.push(to);
      const arr = backlinks.get(to) ?? [];
      arr.push(b.id);
      backlinks.set(to, arr);
    }
    if (out.length) outgoing.set(b.id, out);
  }
  return { blocks, byId, byTitle, titleCount, byIdPrefix, outgoing, backlinks };
}

/** The note a [[link]] in a note's text points at, or null. */
export function resolveWikiLink(index: Pick<ArchiveLinkIndex, "byIdPrefix" | "byTitle">, l: WikiLink): string | null {
  if (!l.target) return l.anchor && /^[0-9a-f]{8}$/i.test(l.anchor) ? index.byIdPrefix.get(l.anchor.toLowerCase()) ?? null : null;
  return resolveRef(index, { title: l.target });
}

/** A title that is only a picture's ("Obraz · 14 gru 21:03", an "[image] url" title, "Image block"). */
const PICTURE_TITLE = /^(obraz · |\[image\]\s|image block$)/i;

/** The words a link shows for a note. */
export function linkLabel(b: Pick<LinkBlock, "title">): string {
  const t = plainLinks(b.title || "").replace(/\s+/g, " ").trim();
  return t || "Bez tytułu";
}

/**
 * The link to write for a note: `[[Tytuł]]` when its title names it alone
 * (unique, not empty, not a picture's, and nothing in it the link syntax
 * reads, such as a "/" or a ".md" ending), otherwise `[[#ab12cd34|Tytuł]]`.
 */
export function linkFor(index: Pick<ArchiveLinkIndex, "titleCount">, b: LinkBlock): string {
  const title = (b.title || "").replace(/\s+/g, " ").trim();
  const t = normTitle(title);
  // A "/" or a ".md" ending would be read as a folder path or a file name, and show only part of the title.
  const plain = !!t && !PICTURE_TITLE.test(title) && !/[[\]|#/]/.test(title) && !/\.md$/i.test(title) && !/^\^/.test(title) && (index.titleCount.get(t) ?? 0) === 1;
  if (plain) return `[[${title}]]`;
  const alias = linkLabel(b).replace(/[[\]|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim() || "notatka";
  return `[[#${idPrefix(b.id)}|${alias}]]`;
}

// -- replies ---------------------------------------------------------------------------------

/** "↪ [[…]]": one line per note answered, at the top of a reply. */
const REPLY_LINE = /^↪\s*(\[\[[^\]\n]+\]\])\s*$/;

/** A note's text with the reply lines in front, one per note answered. */
export function withReplies(content: string, links: readonly string[]): string {
  if (!links.length) return content;
  return `${links.map((l) => `↪ ${l}`).join("\n")}\n${content}`;
}

/** The reply lines at the top of a note (the links, as written) and the text after them. */
export function splitReplies(content: string): { replies: string[]; body: string } {
  if (!content.startsWith("↪")) return { replies: [], body: content };
  const lines = content.split("\n");
  const replies: string[] = [];
  let i = 0;
  for (; i < lines.length; i++) {
    const m = REPLY_LINE.exec(lines[i]);
    if (!m) break;
    replies.push(m[1]);
  }
  return { replies, body: lines.slice(i).join("\n") };
}

// -- writing a link: [[ autocomplete -----------------------------------------------------------

/** An unfinished `[[` before the caret, on the same line: where it starts and what is typed after it. */
export function wikiQueryAt(text: string, caret: number): { start: number; query: string } | null {
  if (caret < 2) return null;
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  const start = text.lastIndexOf("[[", caret - 2);
  if (start < lineStart || start < 0) return null;
  const query = text.slice(start + 2, caret);
  if (/[\]|[]/.test(query) || query.length > 80) return null;
  return { start, query };
}

/** The text with `[[query` (and a "]]" right after the caret) replaced by `link`, and the caret after it. */
export function applyLinkCompletion(text: string, start: number, caret: number, link: string): { text: string; caret: number } {
  let after = text.slice(caret);
  if (after.startsWith("]]")) after = after.slice(2);
  return { text: text.slice(0, start) + link + after, caret: start + link.length };
}

/** Up to `limit` notes whose title holds the query, newest first; with no query, the newest notes. */
export function linkCandidates<T extends LinkBlock>(index: Pick<ArchiveLinkIndex<T>, "blocks">, query: string, limit = 6, excludeId?: string | null): T[] {
  const q = normTitle(query);
  const out: T[] = [];
  for (const b of index.blocks) {
    if (b.id === excludeId) continue;
    if (q && !normTitle(b.title || "").includes(q)) continue;
    out.push(b);
    if (out.length >= limit) break;
  }
  return out;
}
