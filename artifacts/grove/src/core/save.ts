import { mergeTags, normaliseTag, parseInlineTags } from "@app/archive-tags";
import { autoTitle } from "./card";
import type { NewNote, Note } from "./types";

export const MAX_PICTURE = 10 * 1024 * 1024;
export const PICTURE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/** The row a new note becomes: the Archive's title rule, and the #hashtags written in the text joined with the given ones. */
export function rowFor(n: NewNote): { title: string; content: string; tags: string[]; source_url: string | null } {
  const content = n.content.replace(/\r\n?/g, "\n").trim();
  if (!content) throw new Error("There is nothing to save");
  const tags = mergeTags(parseInlineTags(content), (n.tags ?? []).map(normaliseTag).filter(Boolean));
  const source = n.source_url?.trim() || null;
  if (source && !/^https?:\/\//i.test(source)) throw new Error("The source must be an http(s) link");
  return { title: (n.title?.trim() || autoTitle(content) || "Untitled").slice(0, 200), content, tags, source_url: source };
}

/** A note word for word the same, saved in the last ten minutes: a double paste, not a new thought. */
export function justSaved(notes: readonly Note[], content: string, now = Date.now()): Note | null {
  const t = content.replace(/\r\n?/g, "\n").trim();
  return notes.find((n) => now - Date.parse(n.created_at) < 600_000 && n.content.trim() === t) ?? null;
}

/** What the bytes are, whatever the name or header says. */
export function sniffPicture(b: Uint8Array): string | null {
  const s = (o: number, t: string) => [...t].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (b[0] === 0x89 && s(1, "PNG")) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (s(0, "GIF8")) return "image/gif";
  if (s(0, "RIFF") && s(8, "WEBP")) return "image/webp";
  if (s(4, "ftypavif") || s(4, "ftypavis")) return "image/avif";
  return null;
}
