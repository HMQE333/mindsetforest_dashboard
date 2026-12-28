import { mergeTags, parseInlineTags } from "@app/archive-tags";
import { splitBody, withBody } from "../web/body";
import { CONFLICT, type CloudStore } from "./cloud";

/** Adds a few words and tags to a note just saved, over whatever AI has written into it meanwhile. */
export async function addWords(store: CloudStore, id: string, words: string, tags: string[]): Promise<void> {
  for (let i = 0; ; i++) {
    const [n] = await store.notesById([id]);
    if (!n) throw new Error("This note is no longer there");
    // Words that are nothing but #tags leave the text alone.
    const said = words.replace(/(^|\s)#[\p{L}\p{N}_/-]+/gu, " ").trim() ? words.trim() : "";
    const all = mergeTags(n.tags, [...parseInlineTags(words), ...tags]);
    try {
      await store.update(id, { tags: all, ...(said ? { content: withBody(n.content, [splitBody(n.content).body, said].filter(Boolean).join("\n\n")) } : {}) }, n);
      return;
    } catch (e) { if (i > 2 || !(e instanceof Error && e.message === CONFLICT)) throw e; }
  }
}
