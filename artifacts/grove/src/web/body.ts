import { joinVideo, parseVideo } from "../../../../supabase/functions/video-read/note.ts";

/** The lines that hold a picture or a file, at the start of a note: kept letter for letter, only the words after them are edited. */
const FIXED = /^(\[image\]\s*https?:\/\/\S+|\[private-screenshot\] \S+|📎 .*|https?:\/\/\S+\.(?:png|jpe?g|gif|webp|avif|bmp)(?:[?#]\S*)?)$/i;

export interface Split { head: string; body: string }
export function splitBody(content: string): Split {
  // Of a video only the owner's words are edited; the link and what AI wrote stay as they are.
  const v = parseVideo(content);
  if (v) return { head: [...v.fixed, v.tail].filter(Boolean).join("\n\n"), body: v.comment };
  const lines = content.split("\n");
  let end = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    // A file's address stands on the line after its name.
    const file = i > 0 && lines[i - 1].trim().startsWith("📎") && /^https?:\/\/\S+$/.test(l);
    if (!FIXED.test(l) && !file) break;
    end = i + 1;
  }
  return { head: lines.slice(0, end).join("\n"), body: end ? lines.slice(end).join("\n").trim() : content };
}
export const joinBody = (head: string, body: string) => (!head ? body : body.trim() ? `${head}\n\n${body.trim()}` : head);
/** The note with other words in it. */
export const withBody = (content: string, body: string) => { const v = parseVideo(content); return v ? joinVideo(v, body) : joinBody(splitBody(content).head, body); };
