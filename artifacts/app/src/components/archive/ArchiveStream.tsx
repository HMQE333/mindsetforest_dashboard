import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import type { ArchiveBlock } from "@/lib/archive-data";
import StreamMessage from "./StreamMessage";
import { WINDOW_STEP, dayKey, growAnchor, isNearBottom, streamRows, toAscending, windowStart } from "./stream-model";

/** Within this many pixels of the top, older notes are mounted. */
const GROW_AT_PX = 400;

export interface ArchiveStreamProps {
  /** The Archive's notes as the cache holds them (newest first), deleted-with-Undo ones left out. */
  blocks: readonly ArchiveBlock[];
  loading: boolean;
  selectedIds: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onOpen: (b: ArchiveBlock) => void;
  onEdit: (b: ArchiveBlock) => void;
  onStar: (b: ArchiveBlock) => void;
  onDelete: (b: ArchiveBlock) => void;
  /** Bumped by the composer on each own send: the stream goes to the bottom, whatever it was showing. */
  snap: number;
  /** Shown under the message with this id (the suggested tags for what was just sent). */
  afterId?: string | null;
  after?: ReactNode;
}

/** The local day, checked once a minute: "Dziś" turns into "Wczoraj" at midnight without a reload. */
function useToday(): Date {
  const [key, setKey] = useState(() => dayKey(new Date()));
  useEffect(() => {
    const t = window.setInterval(() => setKey(dayKey(new Date())), 60_000);
    return () => window.clearInterval(t);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => new Date(), [key]);
}

/**
 * The Strumień: every note oldest to newest, like a chat channel. It opens at
 * the bottom; scrolling to the top mounts 60 older notes at a time without
 * moving what is on screen. A note arriving from the poll (the tracker, the
 * phone) keeps the view at the bottom only when it was there; otherwise a
 * "↓ Nowe (n)" pill offers the way down. An own send always goes down.
 */
function ArchiveStream({ blocks, loading, selectedIds, onSelect, onOpen, onEdit, onStar, onDelete, snap, afterId = null, after }: ArchiveStreamProps) {
  const asc = useMemo(() => toAscending(blocks), [blocks]);
  // The created_at of the oldest mounted note: kept as a time, so a save or a delete does not shift the window.
  const [anchor, setAnchor] = useState<string | null>(null);
  const start = windowStart(asc, anchor);
  const shown = useMemo(() => asc.slice(start), [asc, start]);
  const today = useToday();
  const rows = useMemo(() => streamRows(shown, today), [shown, today]);

  // Fix the window's top once there are notes, so a newer one arriving does not push the oldest out.
  useEffect(() => {
    if (anchor === null && asc.length) setAnchor(asc[windowStart(asc, null)].created_at);
  }, [anchor, asc]);

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  /** At (or near) the bottom: new rows and growing pictures keep it there. */
  const pinned = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  /** The scroll metrics before older notes were mounted, to put the view back where it was. */
  const growing = useRef<{ height: number; top: number } | null>(null);
  const [unseen, setUnseen] = useState(0);
  const newestId = useRef<string | null>(null);
  const [actionsFor, setActionsFor] = useState<string | null>(null);

  const toBottom = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const grow = useCallback(() => {
    const el = scroller.current;
    if (!el || growing.current || start <= 0) return;
    const next = growAnchor(asc, start);
    if (next === null) return;
    growing.current = { height: el.scrollHeight, top: el.scrollTop };
    setAnchor(next);
  }, [asc, start]);

  // After each change of the rows: older notes keep the view still; at the bottom it stays there; else count what came.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const g = growing.current;
    if (g) {
      growing.current = null;
      el.scrollTop = g.top + (el.scrollHeight - g.height);
    } else if (pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
    const newest = asc.length ? asc[asc.length - 1].id : null;
    const before = newestId.current;
    newestId.current = newest;
    if (!pinned.current && before !== null && newest !== before) {
      const at = asc.findIndex((b) => b.id === before);
      // The newest one deleted (not found any more): nothing new came.
      const fresh = at < 0 ? 0 : asc.length - 1 - at;
      if (fresh > 0) setUnseen((n) => n + fresh);
    }
    // Still near the top with more to show (a short window): mount more.
    if (!pinned.current && el.scrollTop < GROW_AT_PX && start > 0) requestAnimationFrame(() => grow());
    else if (pinned.current && el.scrollHeight <= el.clientHeight + GROW_AT_PX && start > 0) requestAnimationFrame(() => grow());
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pictures loading, the composer growing: at the bottom, stay there.
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (pinned.current && !growing.current) toBottom(); });
    ro.observe(inner);
    ro.observe(el);
    return () => ro.disconnect();
  }, [toBottom]);

  // An own send: down to it, and the window back to the newest notes if it had grown large.
  const firstSnap = useRef(snap);
  useEffect(() => {
    if (snap === firstSnap.current) return;
    pinned.current = true;
    setAtBottom(true);
    setUnseen(0);
    if (asc.length - start > 2 * WINDOW_STEP) setAnchor(null);
    toBottom();
  }, [snap]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const near = isNearBottom(el);
    pinned.current = near;
    setAtBottom(near);
    if (near) setUnseen(0);
    if (el.scrollTop < GROW_AT_PX) grow();
  }, [grow]);

  const jumpDown = () => {
    pinned.current = true;
    setAtBottom(true);
    setUnseen(0);
    toBottom();
  };

  // A tap outside a message closes actions held open by a long press.
  useEffect(() => {
    if (!actionsFor) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.(`[data-stream-id="${actionsFor}"]`)) setActionsFor(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [actionsFor]);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        onScroll={onScroll}
        className="h-full overflow-y-auto overscroll-contain px-1 sm:px-2 [overflow-anchor:none]"
        role="log"
        aria-label="Strumień notatek"
        aria-busy={loading || undefined}
      >
        <div ref={content} className="flex min-h-full flex-col justify-end pb-3 pt-2">
          {loading && !asc.length ? (
            <p className="py-12 text-center text-sm text-muted-foreground">Wczytuję…</p>
          ) : !asc.length ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              <p className="text-base text-foreground/80">Tu pojawią się Twoje notatki.</p>
              <p className="mt-1">Napisz coś poniżej, wklej link albo obraz.</p>
            </div>
          ) : (
            <>
              {start === 0 && (
                <p className="pb-2 pt-6 text-center text-[11px] text-muted-foreground/60">Początek archiwum</p>
              )}
              {rows.map((row) =>
                row.kind === "day" ? (
                  <div key={row.key} data-stream-day={row.key.slice(4)} className="select-none">
                    {row.month && (
                      <p className="pb-1 pt-6 text-center text-[13px] font-semibold capitalize tracking-wide text-foreground/70">{row.month}</p>
                    )}
                    <div className="my-3 flex items-center gap-3 px-2" role="separator" aria-label={row.label}>
                      <span className="h-px flex-1 bg-white/10" />
                      <span className="text-[11px] font-semibold text-muted-foreground">{row.label}</span>
                      <span className="h-px flex-1 bg-white/10" />
                    </div>
                  </div>
                ) : (
                  <StreamMessage
                    key={row.key}
                    block={row.block}
                    head={row.head}
                    time={row.time}
                    selected={selectedIds.has(row.block.id)}
                    actionsOpen={actionsFor === row.block.id}
                    onActions={setActionsFor}
                    onOpen={onOpen}
                    onEdit={onEdit}
                    onStar={onStar}
                    onDelete={onDelete}
                    onSelect={onSelect}
                    after={row.block.id === afterId ? after : undefined}
                  />
                ),
              )}
            </>
          )}
        </div>
      </div>
      {(!atBottom || unseen > 0) && asc.length > 0 && (
        <button
          type="button"
          onClick={jumpDown}
          className="absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/10 bg-background/90 px-3 py-1.5 text-xs font-semibold text-foreground shadow-lg backdrop-blur hover:bg-background"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden />
          {unseen > 0 ? `Nowe (${unseen})` : "Na dół"}
        </button>
      )}
    </div>
  );
}

export default memo(ArchiveStream);
