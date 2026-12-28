import { detectType, typeOf } from "@app/archive-tags";
import { parseVideo, type VideoNote } from "../../../../supabase/functions/video-read/note.ts";
import type { LinkPreview, Note, PictureMeta } from "./types";

/**
 * What a note is on the board, read from its text by the Archive's own conventions:
 * "[image] url", "[private-screenshot] name", "📎 name" + link, plain links, hex colours.
 */
export type CardKind = "picture" | "colour" | "palette" | "quote" | "video" | "link" | "file" | "note";

/** A private screenshot has no public address: it is named by this prefix and fetched with the session. */
export const PRIVATE = "private:";
const PRIVATE_SHOT = /^\[private-screenshot\] (shot-\d{10,16}-[a-f0-9]{8}\.(?:png|webp))(?=\r?\n|$)/gm;
const IMAGE_TAG = /\[image\]\s*(https?:\/\/[^\s]+)/g;
const BARE_IMAGE = /https?:\/\/[^\s<>"')\]]+\.(?:png|jpe?g|gif|webp|avif|bmp)(?=$|[\s<>"')\]?#])/gi;
const LINK = /https?:\/\/[^\s<>"{}|\\^`[\]]+/g;
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z_-])/gi;
const LONG_NOTE = 220;

export interface Card {
  kind: CardKind;
  pictures: string[];
  /** The note's own words, without picture tags, screenshots, and (for a link card) its link. */
  text: string;
  caption: string;
  link: string | null;
  host: string;
  thumb: string | null;
  colours: string[];
  /** Quoted words and who said them. */
  by: string;
  fileName: string;
  /** A saved video, taken apart: what AI saw in it, once it has watched. */
  video: VideoNote | null;
}

export const hostOf = (url: string): string => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
};

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^(www|m|music)\./, "");
    const id = h === "youtu.be" ? u.pathname.slice(1) : h === "youtube.com" ? u.searchParams.get("v") ?? /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] : null;
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch { return null; }
}

export function picturesOf(content: string): string[] {
  const out = new Set<string>();
  for (const m of content.matchAll(PRIVATE_SHOT)) out.add(PRIVATE + m[1]);
  for (const m of content.matchAll(IMAGE_TAG)) out.add(m[1]);
  for (const m of content.matchAll(BARE_IMAGE)) out.add(m[0]);
  return [...out];
}

const bare = (content: string) => content.replace(PRIVATE_SHOT, "").replace(IMAGE_TAG, "").replace(BARE_IMAGE, "").replace(/^Source: .*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
const clean = (title: string) => (/^\s*(?:\[image\]\s*)?https?:\/\/\S*$|^\[(?:image|private-screenshot)\]/i.test(title) ? "" : title.trim());
const full = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex).toLowerCase();

const cache = new WeakMap<Note, Card>();
export function cardOf(n: Note): Card {
  let c = cache.get(n);
  if (!c) cache.set(n, (c = read(n)));
  return c;
}

function read(n: Note): Card {
  const pictures = picturesOf(n.content);
  const text = bare(n.content);
  const links = [...new Set(text.match(LINK) ?? [])].map((l) => l.replace(/[).,;!?]+$/, ""));
  const link = links[0] ?? n.source_url;
  const title = clean(n.title);
  const words = text.replace(LINK, " ").replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, " ").replace(/\s+/g, " ").trim();
  const base: Card = { kind: "note", pictures, text, caption: title, link, host: link ? hostOf(link) : "", thumb: null, colours: [], by: "", fileName: "", video: null };

  const video = parseVideo(n.content);
  if (video && (video.read || !pictures.length)) {
    const yt = youtubeId(video.url);
    return { ...base, kind: "video", video, link: video.url, host: hostOf(video.url), text: [video.comment, video.points.join("\n"), video.shown].filter(Boolean).join("\n\n"), thumb: pictures[0] ?? (yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : null) };
  }

  const hexes = [...new Set((text.match(HEX) ?? []).map(full))];
  if (hexes.length && hexes.length <= 12 && !text.replace(HEX, "").replace(/[\s,;|/·-]+/g, "")) {
    return { ...base, kind: hexes.length === 1 ? "colour" : "palette", colours: hexes, caption: title && !/^#[0-9a-f]{3,6}\b/i.test(title) ? title : hexes.length === 1 ? hexes[0].toUpperCase() : "Colour palette" };
  }
  if (pictures.length && words.length < LONG_NOTE) return { ...base, kind: "picture", text: words };
  const file = /^📎 (.+)$/m.exec(text)?.[1]?.trim();
  if (file && words.length < LONG_NOTE) return { ...base, kind: "file", fileName: file.replace(LINK, "").trim(), caption: title.replace(/^📎\s*/, "") };
  // A link the words were only taken from (source_url) does not make them a link card.
  if (link && links.length === 1 && words.length < 25) {
    const yt = youtubeId(link);
    return { ...base, kind: yt ? "video" : "link", text: words, thumb: yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : null };
  }
  if ((typeOf(n.tags) ?? detectType(n.content)) === "quote" && text.length < 600) {
    const m = /^([\s\S]*?)\s*(?:\n\s*|["”»’]\s*)(?:--|[-–—―~])\s*([^\n]{2,80})$/u.exec(text);
    const said = (m ? m[1] : text).replace(/^\s*>\s?/gm, "").replace(/^["“„«‘]+|["”»’]+$/gu, "").trim();
    return { ...base, kind: "quote", text: said, by: m?.[2].trim() ?? "", caption: m ? `Quote by ${m[2].trim()}` : title.startsWith(said.slice(0, 20)) ? "Quote" : title };
  }
  // The title the Archive gives by itself is the note's first words: repeating them under the card says nothing.
  return { ...base, caption: text.replace(/\s+/g, " ").startsWith(title.replace(/…$/, "").replace(/\s+/g, " ")) ? "" : title };
}

/** The line under a card, with what is known of its link or picture when the note has no title of its own. */
export function captionOf(card: Card, preview?: LinkPreview | null, meta?: PictureMeta): string {
  if (card.video?.read && card.caption) return card.caption;
  if (card.kind === "link" || card.kind === "video") return preview?.title || card.caption || card.host;
  if (card.kind === "picture" && (!card.caption || /^(image|img|screenshot|screen ?shot|pasted|clipboard|photo|zrzut)[\s\w.:-]*$/i.test(card.caption))) {
    const d = meta?.description?.split(/(?<=[.!?])\s/)[0] ?? "";
    return d ? (d.length > 70 ? `${d.slice(0, 69).trimEnd()}…` : d) : card.caption;
  }
  return card.caption;
}

/** The title the Archive gives a note that has none: its first 60 characters, on one line. */
export const autoTitle = (content: string) => content.replace(/^\[image\]\s*/, "").slice(0, 60).replace(/\n/g, " ").trim();

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", middot: "·", bull: "•", ndash: "–", mdash: "—" };
/** "&#xa0;" and the like, which some sites leave in their titles, as the characters they stand for. */
const readable = (s: string | null) => s && s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (all, hex: string, dec: string, name: string) => {
  const code = hex ? parseInt(hex, 16) : Number(dec);
  return name ? NAMED[name.toLowerCase()] ?? all : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
}).replace(/\s+/g, " ").trim();
export const readablePreview = (p: LinkPreview | null): LinkPreview | null => p && { ...p, title: readable(p.title), description: readable(p.description), site: readable(p.site) };
/** A post there may hold no video at all, so its card gets no play sign until AI has looked. */
export const maybeVideo = (v: VideoNote) => !v.duration && !v.transcript && /\/\/(?:\w+\.)?(?:x|twitter)\.com\/|instagram\.com\/(?:[\w.]+\/)?p\//i.test(v.url);
