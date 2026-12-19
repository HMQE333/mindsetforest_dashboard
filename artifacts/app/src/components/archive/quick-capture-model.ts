import { mergeTags, parseInlineTags } from "@/lib/archive-tags";
import { streamTitle } from "./stream-model";

/**
 * Quick Capture (the header "+" and the hotkey): what the box becomes when
 * saved. Pure: the modal (QuickCaptureModal.tsx) owns the uploads and the save.
 */

export interface QuickCaptureNote {
  title: string;
  content: string;
  tags: string[];
}

/** The start of the words, the picture lines left out; a picture alone is "Obraz · …". */
function titleFrom(content: string, now: Date): string {
  const words = content.split("\n").filter((l) => !/^\s*\[image\]\s*https?:\/\/\S+\s*$/i.test(l)).join("\n").trim();
  return streamTitle(words || content, now);
}

/**
 * The note from the box, or null when there is nothing to save. A picture
 * alone gets "Obraz · 14 gru 21:03", text without a title the start of the
 * text (without its picture lines), as in the Strumień.
 */
export function quickCaptureNote(title: string, content: string, now = new Date()): QuickCaptureNote | null {
  const t = title.trim();
  const c = content.trim();
  if (!t && !c) return null;
  return {
    title: t || titleFrom(c, now),
    content: c,
    // #tags written in the text become the note's tags too (they stay in the text); one type at most.
    tags: mergeTags(["quick-capture"], parseInlineTags(`${title}\n${content}`)),
  };
}

/** A note that is a picture and nothing else: what a picture sent straight from an empty box saves. */
export function quickCaptureImage(url: string, now = new Date()): QuickCaptureNote {
  const content = `[image] ${url}`;
  return { title: streamTitle(content, now), content, tags: ["quick-capture"] };
}

/**
 * One line put into the text at the caret, on a line of its own. Returns the
 * new text and where the caret goes (just after the line).
 */
export function insertLineAt(text: string, caret: number | null, line: string): { text: string; caret: number } {
  const at = caret == null ? text.length : Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, at);
  const after = text.slice(at);
  const prefix = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
  const suffix = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
  const next = before + prefix + line + suffix + after;
  return { text: next, caret: (before + prefix + line).length };
}

const IMAGE_LINE = /\[image\]\s*(https?:\/\/\S+)/g;

/** The pictures already in the text, in order, for the thumbnails over the box. */
export function imageUrlsIn(text: string): string[] {
  return Array.from(text.matchAll(IMAGE_LINE), (m) => m[1]);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The text without one picture (the thumbnail's remove button): its line goes
 * whole, a picture written inside a line of text leaves the rest of the line.
 */
export function removeImageFrom(text: string, url: string): string {
  const token = new RegExp(`\\[image\\]\\s*${escapeRe(url)}(?!\\S)`, "gi");
  return text
    .split("\n")
    .flatMap((line) => {
      if (!token.test(line)) return [line];
      token.lastIndex = 0;
      const rest = line.replace(token, "").replace(/[ \t]{2,}/g, " ").trim();
      return rest ? [rest] : [];
    })
    .join("\n");
}
