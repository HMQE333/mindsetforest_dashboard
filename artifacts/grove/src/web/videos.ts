import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cardOf } from "../core/card";
import type { Note, VideoState } from "../core/types";
import { backend } from "./client";

export interface Videos {
  states: Map<string, VideoState>;
  /** Waiting for their turn or being watched. */
  busy: Set<string>;
  watch(ids: string[]): void;
}

/** The queue of videos for AI: two at a time, while the board is open. What has started goes on without it. */
export function useVideos(notes: readonly Note[] | null, reload: () => void, say: (t: string) => void): Videos {
  const [states, setStates] = useState<Map<string, VideoState>>(new Map()), [line, setLine] = useState<string[]>([]), [starting, setStarting] = useState<string[]>([]);
  const told = useRef(new Set<string>());
  const look = useCallback(async () => { const l = await backend.store.videoStates().catch(() => null); if (l) setStates(new Map(l.map((s) => [s.id, s]))); }, []);
  const any = !!notes?.some((n) => cardOf(n).video);
  useEffect(() => { if (any) void look(); }, [any, look]);

  const working = useMemo(() => [...states.values()].filter((s) => s.state === "working").map((s) => s.id), [states]);
  useEffect(() => {
    if (!working.length) return;
    working.forEach((id) => told.current.add(id));
    const t = setInterval(() => void look(), 4000);
    return () => clearInterval(t);
  }, [working, look]);
  useEffect(() => {
    const done = [...states.values()].filter((s) => s.state !== "working" && told.current.delete(s.id));
    if (done.length) reload();
  }, [states, reload]);

  useEffect(() => {
    if (!line.length || starting.length + working.filter((id) => !starting.includes(id)).length >= 2) return;
    const id = line[0];
    setLine((l) => l.slice(1)); setStarting((s) => [...s, id]);
    backend.store.readVideo(id).then(look, (e: unknown) => {
      // Refused at the door (no key, the month's limit, no connection): the rest would fare the same.
      setLine([]); say(e instanceof Error ? e.message : "AI could not start on this video");
    }).finally(() => setStarting((s) => s.filter((x) => x !== id)));
  }, [line, starting, working, look, say]);

  const watch = useCallback((ids: string[]) => setLine((l) => [...new Set([...l, ...ids])]), []);
  return useMemo(() => ({ states, busy: new Set([...line, ...starting, ...working]), watch }), [states, line, starting, working, watch]);
}
