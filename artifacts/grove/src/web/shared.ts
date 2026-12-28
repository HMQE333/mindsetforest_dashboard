import { parseInlineTags, mergeTags } from "@app/archive-tags";
import { cardOf } from "../core/card";
import { CONFLICT } from "../core/cloud";
import { PICTURE_TYPES } from "../core/save";
import type { Note } from "../core/types";
import { parseVideo } from "../../../../supabase/functions/video-read/note.ts";
import { withBody, splitBody } from "./body";
import { backend, cloudStore, lookAt } from "./client";

export interface Shared { id: string; at: number; title: string; text: string; url: string; files: number }
const BOX = "grove-shared";

/** What was shared to Grove and is not in the database yet, oldest first. */
export async function waitingShares(): Promise<Shared[]> {
  if (!("caches" in window)) return [];
  const box = await caches.open(BOX), out: Shared[] = [];
  for (const k of await box.keys()) if (/^\/shared\/[\w-]+$/.test(new URL(k.url).pathname)) { const r = await box.match(k); if (r) out.push((await r.json()) as Shared); }
  return out.sort((a, b) => a.at - b.at);
}
export async function dropShare(id: string) {
  const box = await caches.open(BOX);
  for (const k of await box.keys()) { const p = new URL(k.url).pathname; if (p === `/shared/${id}` || p.startsWith(`/shared/${id}/`)) await box.delete(k); }
}

/** Phones put the link now in the text, now beside it, and repeat the title in both. */
export function shareText(s: Pick<Shared, "title" | "text" | "url">): { content: string; title: string } {
  const content = [s.text, s.text.includes(s.url) ? "" : s.url].filter(Boolean).join("\n") || s.title;
  // A video is named by AI after what is in it, unless its owner names it.
  return { content, title: content.includes(s.title) || parseVideo(content) ? "" : s.title };
}

/** Saved under the share's own id: sent twice, or from two windows, it is still one note. */
export async function saveShare(s: Shared): Promise<{ note: Note; after: Promise<unknown> }> {
  const { content, title } = shareText(s), box = await caches.open(BOX), lines: string[] = [];
  for (let i = 0; i < s.files; i++) {
    const f = await box.match(`/shared/${s.id}/${i}`).then((r) => r?.blob());
    if (!f) continue;
    if (!(f.type in PICTURE_TYPES)) throw new Error("Only PNG, JPG, WebP, GIF and AVIF pictures can be saved");
    lines.push(`[image] ${await backend.upload(f)}`);
  }
  const text = [...lines, content].filter(Boolean).join("\n\n");
  if (!text) throw new Error("There was nothing in what was shared");
  const note = await cloudStore().add({ content: text, title: title || (lines.length && !content ? "Picture" : "") }, s.id);
  await dropShare(s.id);
  const c = cardOf(note);
  const after = c.video && !c.video.read ? backend.store.readVideo(note.id) : Promise.all(c.pictures.map((u) => lookAt(note.id, u)));
  return { note, after: after.catch(() => undefined) };
}

/** Adds a few words and tags to a note just saved, over whatever AI has written into it meanwhile. */
export async function addWords(id: string, words: string, tags: string[]): Promise<void> {
  for (let i = 0; ; i++) {
    const [n] = await cloudStore().notesById([id]);
    if (!n) throw new Error("This note is no longer there");
    // Words that are nothing but #tags leave the text alone.
    const said = words.replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, " ").trim() ? words.trim() : "";
    const all = mergeTags(n.tags, [...parseInlineTags(words), ...tags]);
    try {
      await cloudStore().update(id, { tags: all, ...(said ? { content: withBody(n.content, [splitBody(n.content).body, said].filter(Boolean).join("\n\n")) } : {}) }, n);
      return;
    } catch (e) { if (i > 2 || !(e instanceof Error && e.message === CONFLICT)) throw e; }
  }
}
