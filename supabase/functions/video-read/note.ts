/**
 * How a watched video is written in a note: the Archive's own form (social-transcript's noteContent)
 * plus "In the video". No imports: the Grove board uses this same file, so both read it alike.
 */
const VIDEO = /https?:\/\/(?:www\.|m\.|web\.)?(?:instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/[\w-]+|(?:vm\.|vt\.)?tiktok\.com\/\S+|(?:x|twitter)\.com\/\w+\/status\/\d+|facebook\.com\/(?:share\/[vr]\/[\w-]+|\S*(?:reel|videos|watch)\S*)|fb\.watch\/\S+|(?:music\.)?youtube\.com\/(?:watch\?|shorts\/|live\/)\S+|youtu\.be\/\S+)\S*/i;
const SECTION = /(?:^|\n+)\*\*(?:Key points|In the video|Transcript|Caption|Workshop)\*\*\n/;
const LINK = /https?:\/\/\S+/g;

export interface VideoNote {
  url: string;
  /** Lines kept letter for letter: the link with its author and length, the cover, a "Source:" line. */
  fixed: string[];
  /** The owner's own words. */
  comment: string;
  /** From the first section on, letter for letter. */
  tail: string;
  points: string[]; shown: string; transcript: string; caption: string;
  duration: string;
  read: boolean;
}

export function youtubeId(url: string): string | null {
  const m = /(?:youtu\.be\/|youtube\.com\/(?:shorts\/|live\/|embed\/|watch\?(?:\S*&)?v=))([\w-]{11})(?![\w-])/i.exec(url);
  return m ? m[1] : null;
}
const tidy = (u: string) => u.replace(/[)\].,;!?'"]+$/, "");

/** A note that is one saved video, taken apart; null for any other note (also one that only mentions a video). */
export function parseVideo(content: string): VideoNote | null {
  const at = content.search(SECTION), top = at < 0 ? content : content.slice(0, at), tail = at < 0 ? "" : content.slice(at).replace(/^\n+/, "");
  const found = VIDEO.exec(top);
  if (!found) return null;
  const url = tidy(found[0]);
  if (/youtu/i.test(url) && !youtubeId(url)) return null;
  const fixed: string[] = [], own: string[] = [];
  let line = "";
  for (const l of top.split("\n")) {
    const t = l.trim(), rest = t.startsWith(url) ? t.slice(url.length) : null;
    if (rest !== null && !line && /^(?: \([^)]*\))?(?: · \d+:\d{2}(?::\d{2})?)?$/.test(rest)) fixed.push((line = t));
    else if (/^\[image\]\s*https?:\/\/\S+$/.test(t) || (/^Source: /.test(t) && t.includes(url))) fixed.push(t);
    else own.push(l);
  }
  const comment = own.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // Other links or many words of his own: a note about something, not a saved video.
  if (!tail && ((comment.match(LINK) ?? []).some((u) => tidy(u) !== url) || comment.replace(LINK, " ").split(/\s+/).filter(Boolean).length >= 40)) return null;
  const part = (name: string) => { const m = new RegExp(`(?:^|\\n)\\*\\*${name}\\*\\*\\n([\\s\\S]*?)(?=\\n+\\*\\*(?:Key points|In the video|Transcript|Caption|Workshop)\\*\\*\\n|$)`).exec(tail); return m ? m[1].trim() : ""; };
  return {
    url, fixed, comment, tail, read: !!tail,
    points: part("Key points").split("\n").map((p) => p.replace(/^\s*[-*]\s+/, "").trim()).filter(Boolean),
    shown: part("In the video"), transcript: part("Transcript"), caption: part("Caption"),
    duration: / · (\d+:\d{2}(?::\d{2})?)$/.exec(line)?.[1] ?? "",
  };
}
export const joinVideo = (v: Pick<VideoNote, "fixed" | "tail">, comment: string) => [comment.trim(), ...v.fixed, v.tail].filter(Boolean).join("\n\n");

/** 42 -> "0:42", 125 -> "2:05". */
const clock = (s: number) => { const r = Math.round(s); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`; };

export function noteText(n: { url: string; old: string; author: string; duration: number | null; cover: string | null; title: string; points: string[]; shown: string; transcript: string; caption: string }): string {
  // What was there and is not ours to replace: his words, a picture he added, the source line, a workshop.
  const was = parseVideo(n.old), comment = (was?.comment ?? n.old).trim();
  const keep = (was?.fixed ?? []).filter((l) => l.startsWith("Source: ") || (l.startsWith("[image]") && (!n.cover || !/\/reel-[\w-]+\.\w+$/.test(l))));
  const workshop = /(?:^|\n)(\*\*Workshop\*\*\n[\s\S]*)$/.exec(was?.tail ?? "")?.[1] ?? "";
  const inside = comment.includes(n.url); // the link stands in his own sentence
  const author = n.author.replace(/[()\n]/g, " ").trim();
  // A section's name inside the text would end the section early.
  const safe = (t: string) => t.replace(/^\*\*(Key points|In the video|Transcript|Caption|Workshop)\*\*$/gm, "$1").trim();
  const parts = [comment, inside ? "" : n.url + (author ? ` (${author})` : "") + (n.duration ? ` · ${clock(n.duration)}` : ""), n.cover ? `[image] ${n.cover}` : "", ...keep];
  if (n.points.length) parts.push(`**Key points**\n${n.points.map((p) => `- ${safe(p)}`).join("\n")}`);
  if (n.shown) parts.push(`**In the video**\n${safe(n.shown)}`);
  if (n.transcript) parts.push(`**Transcript**\n${safe(n.transcript)}`);
  if (n.caption && n.caption !== n.title) parts.push(`**Caption**\n${safe(n.caption)}`);
  // Nothing was said or shown: still marked as read, so it is not paid for again.
  if (!n.points.length && !n.shown && !n.transcript && !(n.caption && n.caption !== n.title)) parts.push(`**Caption**\n${safe(n.caption || n.title)}`);
  parts.push(workshop);
  return parts.filter(Boolean).join("\n\n");
}

/** The model's answer, by its headings. */
export function readAnswer(text: string): { title: string; points: string[]; shown: string; transcript: string } {
  const t = text.replace(/^```\w*\n|\n```$/g, "");
  const part = (name: string) => new RegExp(`^#{1,4} *${name}\\b.*\\n([\\s\\S]*?)(?=^#{1,4} *(?:POINTS|SHOWN|TRANSCRIPT)\\b|(?![\\s\\S]))`, "im").exec(t)?.[1].trim() ?? "";
  const none = (s: string) => (/^\W*none\W*$/i.test(s) ? "" : s);
  return {
    title: (/^\W*TITLE:\W*(.+)$/im.exec(t)?.[1] ?? "").replace(/[*"”]+$/g, "").trim().slice(0, 120),
    points: none(part("POINTS")).split("\n").map((p) => p.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean).slice(0, 10),
    shown: none(part("SHOWN")), transcript: none(part("TRANSCRIPT")).slice(0, 60_000),
  };
}

/** The title the Archive gives by itself: the note's first 60 characters, on one line. */
export const autoTitle = (content: string) => content.replace(/^\[image\]\s*/, "").slice(0, 60).replace(/\n/g, " ").trim();
