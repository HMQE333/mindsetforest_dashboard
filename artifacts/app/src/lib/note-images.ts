import { autoTitle, dropMarked, type ArchiveBlock } from "./archive-data";

/**
 * The pictures of a note's text: "[image] url" tags, and bare links to a picture file. Removing one
 * reads the text with the same pattern that shows it, so what disappears is exactly that picture's link.
 */
const FILE = String.raw`https?:\/\/[^\s]+\.(?:png|jpg|jpeg|gif|webp|svg|bmp)`;
const TAG = /\[image\]\s*(https?:\/\/[^\s]+)/g;
const BARE = new RegExp(FILE, "gi");
const QUERY = String.raw`(?:[?#][^\s<>"')\]]*)?`;
// The address after a tag; in "![name](…)"; or bare. The last two with the "?w=200" after them.
const ANY = new RegExp(String.raw`\[image\]\s*(https?:\/\/[^\s]+)|!?\[[^\]\n]*\]\((${FILE})${QUERY}\)|(${FILE})${QUERY}`, "gi");
const MARK = "\u0000";

/** Tagged pictures first, then bare picture links, each once. */
export function imagesIn(content: string): string[] {
  const urls = new Set<string>();
  const rest = content.replace(TAG, (_, url: string) => { urls.add(url); return " "; });
  for (const m of rest.matchAll(BARE)) urls.add(m[0]);
  return [...urls];
}

/** The text without one picture: every place it stands in, and the line it leaves empty. */
export function removeImage(content: string, url: string): string {
  let hit = false;
  const marked = content.replace(ANY, (match: string, tagged?: string, wrapped?: string, bare?: string) => {
    if ((tagged ?? wrapped ?? bare) !== url) return match;
    hit = true;
    return MARK;
  });
  return hit ? dropMarked(marked, MARK) : content;
}

/** Where a picture's address stands in the text, to select it; null when it is not there. */
export function findImage(content: string, url: string): [number, number] | null {
  for (const m of content.matchAll(ANY)) {
    if ((m[1] ?? m[2] ?? m[3]) !== url) continue;
    const from = m.index! + m[0].indexOf(url);
    return [from, from + url.length];
  }
  return null;
}

/** "example.com/…/chair.png": enough to tell pictures of one note apart. */
export function shortAddress(url: string): string {
  try {
    const u = new URL(url), parts = u.pathname.split("/").filter(Boolean);
    let name = parts[parts.length - 1] ?? "";
    try { name = decodeURIComponent(name); } catch { /* shown as it is written */ }
    return `${u.hostname.replace(/^www\./, "")}${parts.length > 1 ? "/…" : ""}${name ? `/${name}` : ""}`;
  } catch { return url; }
}

/** What removing a picture makes of its note: new text, or null when nothing but the picture was in it. */
export function noteWithoutImage(b: ArchiveBlock, url: string): Pick<ArchiveBlock, "content" | "source_url" | "title"> | null {
  const content = removeImage(b.content, url), source_url = b.source_url === url ? null : b.source_url;
  if (!content && !source_url) return null;
  return { content, source_url, title: b.title === autoTitle(b.content) ? autoTitle(content) || b.title : b.title };
}
