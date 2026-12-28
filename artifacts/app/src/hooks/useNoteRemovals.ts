import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import type { ArchiveBlock } from "@/lib/archive-data";

type Rest = Pick<ArchiveBlock, "content" | "source_url" | "title">;
/** A note as it was before a removal, and its content after (null: the note was deleted). */
export type NoteChange = { before: ArchiveBlock; after: string | null };

interface Options {
  blocks: ArchiveBlock[];
  updateBlock: (id: string, updates: Partial<ArchiveBlock>) => Promise<unknown>;
  deleteBlock: (id: string) => Promise<unknown>;
  addBlock?: (block: Partial<ArchiveBlock>) => Promise<unknown>;
}

/**
 * Taking links or pictures out of notes, for the Links and Images views. Removals run one at a time
 * on the newest copy of each note, so two quick clicks in one note never write back what the first
 * one took out. Each note is written once, and the whole removal can be undone from its toast.
 */
export function useNoteRemovals({ blocks, updateBlock, deleteBlock, addBlock }: Options) {
  const blocksRef = useRef(blocks);
  const written = useRef(new Map<string, ArchiveBlock>());
  useEffect(() => { blocksRef.current = blocks; written.current.clear(); }, [blocks]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const current = (id: string) => written.current.get(id) ?? blocksRef.current.find((b) => b.id === id);

  const undo = useCallback(async (changes: NoteChange[]) => {
    let restored = 0;
    let moved = 0;
    for (const { before, after } of changes) {
      if (after === null) {
        if (await addBlock?.(before)) restored++;
        continue;
      }
      const now = current(before.id);
      if (!now || now.content !== after) { moved++; continue; }
      const back = { content: before.content, title: before.title, source_url: before.source_url };
      if ((await updateBlock(before.id, back)) === false) continue;
      written.current.set(before.id, { ...now, ...back });
      restored++;
    }
    if (moved === 0) toast.success(changes.length === 1 ? "Restored" : `Restored ${restored} notes`);
    else toast.error(`Restored ${restored}. ${moved} ${moved === 1 ? "note has" : "notes have"} changed since and ${moved === 1 ? "was" : "were"} left as ${moved === 1 ? "it is" : "they are"}.`);
  }, [updateBlock, addBlock]);

  /** `rest` says what is left of a note: new text, null to delete it. Resolves once written. */
  return useCallback((ids: string[], rest: (b: ArchiveBlock) => Rest | null, message: (changes: NoteChange[]) => string, duration = 6000) => {
    queue.current = queue.current.then(async () => {
      const changes: NoteChange[] = [];
      for (const id of ids) {
        const block = current(id);
        if (!block) continue;
        const next = rest(block);
        if (next && next.content === block.content && next.source_url === block.source_url) continue;
        if (!next) {
          if ((await deleteBlock(id)) === false) break;
          changes.push({ before: block, after: null });
          continue;
        }
        if ((await updateBlock(id, next)) === false) break;
        written.current.set(id, { ...block, ...next });
        changes.push({ before: block, after: next.content });
      }
      if (changes.length === 0) return;
      toast.success(message(changes), { duration, action: { label: "Undo", onClick: () => void undo(changes) } });
    }).catch(() => { /* the failure was toasted by the write */ });
    return queue.current;
  }, [updateBlock, deleteBlock, undo]);
}
