import { useCallback, useSyncExternalStore } from "react";
import { fetchRelated } from "@/hooks/useRelatedNotes";
import { ALREADY_HAVE_MIN, type RelatedRow } from "@/lib/related-notes";

/** After a send, the embedding is written in the background: asked this long after, and once more as long after that. */
export const ALREADY_HAVE_DELAY_MS = 3000;

/**
 * "Masz już" for the notes sent in this session: note id -> its neighbours.
 * Session memory only (this module), never written anywhere: a reload starts
 * clean, switching the Archive's tabs does not.
 */
let found: ReadonlyMap<string, readonly RelatedRow[]> = new Map();
const listeners = new Set<() => void>();

function set(next: ReadonlyMap<string, readonly RelatedRow[]>) {
  found = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Kept running when the stream closes: the answer is there when it opens again. */
function later(ms: number, fn: () => void) {
  window.setTimeout(fn, ms);
}

/**
 * Ask for the note's neighbours 3 s after it was sent, again 3 s later if none came yet; kept only when one is close.
 * `skip`: the notes sent with it (a "---" split), which are near it by nature and are not "already had".
 */
function track(id: string, skip: readonly string[] = []) {
  const ask = async (again: boolean) => {
    const rows = (await fetchRelated(id)).filter((r) => !skip.includes(r.id));
    if (!rows.length) {
      if (again) later(ALREADY_HAVE_DELAY_MS, () => void ask(false));
      return;
    }
    if (rows[0].similarity < ALREADY_HAVE_MIN) return;
    const next = new Map(found);
    next.set(id, rows);
    set(next);
  };
  later(ALREADY_HAVE_DELAY_MS, () => void ask(true));
}

/** The "Masz już" rows of this session, `track` for a just-sent note, and `dismiss` to hide one line. */
export function useAlreadyHave() {
  const map = useSyncExternalStore(subscribe, () => found, () => found);
  const dismiss = useCallback((id: string) => {
    if (!found.has(id)) return;
    const next = new Map(found);
    next.delete(id);
    set(next);
  }, []);
  return { map, track, dismiss };
}
