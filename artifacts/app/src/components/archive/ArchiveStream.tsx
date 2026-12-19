import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import type { ArchiveBlock } from "@/lib/archive-data";
import StreamMessage from "./StreamMessage";
import StreamJumpBar from "./StreamJumpBar";
import { WINDOW_STEP, dayKey, growAnchor, isNearBottom, streamRows, toAscending, windowStart } from "./stream-model";
import type { EchoCount } from "@/lib/resurface";
import { anchorToShow, dayStartIndex, findHits, noteDays, noteParam, normalizeQuery, stepHit } from "./stream-find";

/** How long a note named by ?note= stays ringed. */
const RING_MS = 2200;
/** A jump puts a found note this far below the top of the stream at least. */
const JUMP_MARGIN_PX = 12;

type Jump = { id: string } | { day: string };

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
  /** "Odpowiedz": the composer answers this note. */
  onReply?: (b: ArchiveBlock) => void;
  /** Bumped by the composer on each own send: the stream goes to the bottom, whatever it was showing. */
  snap: number;
  /** Shown under the message with this id (the suggested tags for what was just sent). */
  afterId?: string | null;
  after?: ReactNode;
  /** Lines under other messages by id ("Masz już" for notes sent this session). */
  below?: ReadonlyMap<string, ReactNode>;
  /** "Szukaj znaczeniowo w Bibliotece": the find field's words handed to the Library. */
  onSearchLibrary?: (q: string) => void;
  /** The "Z archiwum" setting, offered in the bar's menu. */
  echoCount?: EchoCount;
  onEchoCount?: (n: EchoCount) => void;
}

/** The slot under a message: the suggested tags and the "Masz już" line, either or both. */
function withBelow(after: ReactNode, line: ReactNode): ReactNode {
  if (line === undefined || line === null) return after;
  if (after === undefined || after === null) return line;
  return <>{after}{line}</>;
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
function ArchiveStream({ blocks, loading, selectedIds, onSelect, onOpen, onEdit, onStar, onDelete, onReply, snap, afterId = null, after, below, onSearchLibrary, echoCount, onEchoCount }: ArchiveStreamProps) {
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
  // Whether the person has moved the view themselves (wheel, touch, keys, the scrollbar). Until
  // then a scroll event is the layout settling (pictures, the window growing, the tab opening)
  // and the stream stays at the bottom instead of reading it as "scrolled up".
  const userMoved = useRef(false);
  const markUserMoved = useCallback(() => { userMoved.current = true; }, []);
  const [atBottom, setAtBottom] = useState(true);
  /** The scroll metrics before older notes were mounted, to put the view back where it was. */
  const growing = useRef<{ height: number; top: number } | null>(null);
  const [unseen, setUnseen] = useState(0);
  const newestId = useRef<string | null>(null);
  const [actionsFor, setActionsFor] = useState<string | null>(null);

  // -- jump and find ---------------------------------------------------------------------
  const findRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  // The field shows each key at once; the marks follow when React has time.
  const findQuery = useDeferredValue(query);
  const find = normalizeQuery(findQuery);
  const hits = useMemo(() => findHits(asc, find), [asc, find]);
  const hitIds = useMemo(() => new Set(hits.map((i) => asc[i].id)), [hits, asc]);
  // The hit stepped to, kept as an id: a note arriving or deleted meanwhile does not move it.
  const [currentHit, setCurrentHit] = useState<string | null>(null);
  const hitPos = currentHit ? hits.findIndex((i) => asc[i].id === currentHit) : -1;
  const days = useMemo(() => noteDays(asc), [asc]);
  const [ring, setRing] = useState<string | null>(null);
  /** Where to scroll once the target is mounted (the window may have to grow first). */
  const jumpTo = useRef<Jump | null>(null);
  const [jumpTick, setJumpTick] = useState(0);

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
    if (!near && pinned.current && !userMoved.current) { el.scrollTop = el.scrollHeight; return; }
    pinned.current = near;
    setAtBottom(near);
    if (near) setUnseen(0);
    if (el.scrollTop < GROW_AT_PX) grow();
  }, [grow]);

  const jumpDown = useCallback(() => {
    pinned.current = true;
    setAtBottom(true);
    setUnseen(0);
    // Back from far up (a jump, a long scroll): the window shrinks to the newest notes again.
    if (asc.length - start > 2 * WINDOW_STEP) setAnchor(null);
    toBottom();
  }, [asc.length, start, toBottom]);

  /** Mount the note at `index` (growing the window when it is above it) and scroll to `target`. */
  const jump = useCallback((index: number, target: Jump) => {
    const a = anchorToShow(asc, index, start);
    pinned.current = false;
    setAtBottom(false);
    jumpTo.current = target;
    if (a !== null) setAnchor(a);
    setJumpTick((t) => t + 1);
  }, [asc, start]);

  // Once the target is mounted: bring it into view (a note near the middle, a day at the top).
  useLayoutEffect(() => {
    const target = jumpTo.current;
    const el = scroller.current;
    if (!target || !el) return;
    const sel = "id" in target
      ? `[data-stream-id="${target.id.replace(/["\\]/g, "\\$&")}"]`
      : `[data-stream-day="${target.day}"]`;
    const node = el.querySelector<HTMLElement>(sel);
    if (!node) return;
    jumpTo.current = null;
    const box = el.getBoundingClientRect();
    const r = node.getBoundingClientRect();
    const offset = "id" in target ? Math.max(JUMP_MARGIN_PX, (box.height - r.height) / 3) : JUMP_MARGIN_PX;
    el.scrollTop += r.top - box.top - offset;
    const near = isNearBottom(el);
    pinned.current = near;
    setAtBottom(near);
  }, [rows, jumpTick]);

  /** To the next hit up (-1) or down (+1); `fresh`: from nowhere, so the newest one. */
  const step = useCallback((dir: 1 | -1, fresh = false) => {
    if (!hits.length) return;
    const pos = stepHit(hits.length, fresh ? -1 : hitPos, dir);
    const id = asc[hits[pos]].id;
    setCurrentHit(id);
    jump(hits[pos], { id });
  }, [hits, hitPos, asc, jump]);

  // A new query: to its newest match (the one nearest the bottom). Notes arriving later do not move it.
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    setCurrentHit(null);
    if (find) stepRef.current(-1, true);
  }, [find]);

  const pickDay = useCallback((d: Date) => {
    const i = dayStartIndex(asc, dayKey(d));
    if (i < 0) { jumpDown(); return; }
    jump(i, { day: dayKey(new Date(asc[i].created_at)) });
  }, [asc, jump, jumpDown]);

  /** Esc: the find field cleared and the stream at its newest note. */
  const closeFind = useCallback(() => {
    setQuery("");
    setCurrentHit(null);
    jumpTo.current = null;
    jumpDown();
    // The focus stays in the stream, so Ctrl+F opens the find field again.
    if (document.activeElement === findRef.current) scroller.current?.focus({ preventScroll: true });
  }, [jumpDown]);

  const toLibrary = useMemo(
    () => (onSearchLibrary ? () => onSearchLibrary(query.trim()) : undefined),
    [onSearchLibrary, query],
  );

  // Ctrl+F / Ctrl+K while the stream has the focus: the find field. Esc: back to the newest note.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // React bubbles keys out of portals (the calendar's popover): Esc closing the calendar is not Esc in the stream.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "f" || e.key === "F" || e.key === "k" || e.key === "K")) {
      e.preventDefault();
      e.stopPropagation();
      findRef.current?.focus();
      findRef.current?.select();
      return;
    }
    if (e.key === "Escape" && (query || !pinned.current)) {
      e.preventDefault();
      e.stopPropagation();
      closeFind();
    }
  };

  // ?note=<id> while the stream is open: scroll to that note and ring it once.
  const [address, setAddress] = useState(0);
  useEffect(() => {
    const changed = () => setAddress((n) => n + 1);
    window.addEventListener("popstate", changed);
    return () => window.removeEventListener("popstate", changed);
  }, []);
  useEffect(() => {
    const id = noteParam(window.location.search);
    if (!id || loading) return;
    const i = asc.findIndex((b) => b.id === id);
    if (i < 0) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("note");
    window.history.replaceState(window.history.state, "", url);
    jump(i, { id });
    setRing(id);
  }, [address, loading, asc, jump]);
  /** A reply's header or a [[link]] in a message: to that note, ringed once. */
  // Stable, so a poll or a send does not re-render every (memoised) message for a new callback.
  const jumpLive = useRef({ asc, jump });
  jumpLive.current = { asc, jump };
  const jumpToNote = useCallback((id: string) => {
    const { asc: list, jump: go } = jumpLive.current;
    const i = list.findIndex((b) => b.id === id);
    if (i < 0) return;
    go(i, { id });
    setRing(id);
  }, []);
  useEffect(() => {
    if (!ring) return;
    const t = window.setTimeout(() => setRing(null), RING_MS);
    return () => window.clearTimeout(t);
  }, [ring]);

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
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <StreamJumpBar
        ref={findRef}
        days={days}
        onPickDay={pickDay}
        query={query}
        onQuery={setQuery}
        count={hits.length}
        current={hitPos}
        onStep={step}
        onClose={closeFind}
        onLibrary={toLibrary}
        echoCount={echoCount}
        onEchoCount={onEchoCount}
      />
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        onScroll={onScroll}
        onWheel={markUserMoved}
        onTouchStart={markUserMoved}
        onKeyDown={markUserMoved}
        onPointerDown={markUserMoved}
        tabIndex={-1}
        className="h-full overflow-y-auto overscroll-contain px-1 focus:outline-none sm:px-2 [overflow-anchor:none]"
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
                    onReply={onReply}
                    onJump={jumpToNote}
                    after={withBelow(row.block.id === afterId ? after : undefined, below?.get(row.block.id))}
                    mark={row.block.id === ring ? "ring" : row.block.id === currentHit && hitIds.has(currentHit) ? "current" : hitIds.has(row.block.id) ? "hit" : undefined}
                    find={hitIds.has(row.block.id) ? find : undefined}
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
    </div>
  );
}

export default memo(ArchiveStream);
