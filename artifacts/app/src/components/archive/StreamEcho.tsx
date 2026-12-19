import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronUp, Leaf } from "lucide-react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { localDay, parseEchoCount, pickResurface, type EchoCount, RATING_DISMISS } from "@/lib/resurface";
import { useBlockReviews } from "@/hooks/useBlockReviews";
import { cardView } from "./archive-index";

const ECHO_KEY = "stream.echo";
/** "Więcej z archiwum" shows at most this many more. */
const MORE = 3;

/** The "Z archiwum: 0 / 1 / 3" setting, in localStorage when it can be (private mode: this tab only). */
export function useEchoCount(): [EchoCount, (n: EchoCount) => void] {
  const [count, setCount] = useState<EchoCount>(() => {
    try { return parseEchoCount(localStorage.getItem(ECHO_KEY)); } catch { return 1; }
  });
  const set = useCallback((n: EchoCount) => {
    setCount(n);
    try { localStorage.setItem(ECHO_KEY, String(n)); } catch { /* private mode */ }
  }, []);
  return [count, set];
}

/** The local day, checked once a minute: tomorrow's pick comes without a reload. */
function useDayKey(): string {
  const [key, setKey] = useState(() => localDay(new Date()));
  useEffect(() => {
    const t = window.setInterval(() => setKey(localDay(new Date())), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return key;
}

interface Props {
  /** The Archive's notes (newest first), deleted-with-Undo ones left out. */
  blocks: readonly ArchiveBlock[];
  count: EchoCount;
  onOpen: (b: ArchiveBlock) => void;
  onReply: (b: ArchiveBlock) => void;
  onDelete: (b: ArchiveBlock) => void;
}

const act = "rounded px-1.5 py-0.5 text-[11px] text-muted-foreground/80 transition-colors hover:bg-white/[0.06] hover:text-foreground";

/**
 * "Z archiwum": an old note shown just above the composer, dimmed, with why
 * it came back ("rok temu", "zapisane 3 mies. temu"). The pick is
 * lib/resurface.ts's, the same all day. Answers are block_reviews rows:
 * Otwórz and Odpowiedz count as seen (3), Później (2) hides it until
 * tomorrow, Nie wracaj (3) keeps it away for two months or more. Ignoring it
 * records nothing. No badge, count or toast; nothing renders when nothing
 * qualifies.
 */
function StreamEcho({ blocks, count, onOpen, onReply, onDelete }: Props) {
  const { reviewsByBlock, addReview, ready } = useBlockReviews();
  const day = useDayKey();
  const [more, setMore] = useState(false);
  // Answered this session: hidden at once, whether or not the row was saved.
  // Not "Do kosza": the trash's pending set hides that note, and its Undo brings it back.
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => { setMore(false); }, [day]);

  const picks = useMemo(
    () => (ready && count > 0 ? pickResurface(blocks, reviewsByBlock, new Date(), count + MORE) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, count, blocks, reviewsByBlock, day],
  );
  // Slots, not a queue: an answered note leaves its place empty until tomorrow.
  const live = (e: (typeof picks)[number]) => !e.done && !gone.has(e.block.id);
  const shown = picks.slice(0, more ? picks.length : count).filter(live);
  // "Więcej" only next to a note still showing: once today's slots are
  // answered the section goes quiet, not down to a lone button.
  const hidden = more || !shown.length ? 0 : picks.slice(count).filter(live).length;
  if (!shown.length) return null;

  const answer = (b: ArchiveBlock, rating: 0 | 2 | 3) => {
    setGone((s) => new Set(s).add(b.id));
    void addReview(b.id, rating);
  };

  return (
    <section lang="pl" aria-label="Z archiwum" className="max-h-56 shrink-0 space-y-1 overflow-y-auto border-t border-white/5 px-2 py-1.5 sm:px-3" data-stream-echo>
      {hidden > 0 && (
        <button type="button" onClick={() => setMore(true)} className={`${act} inline-flex items-center gap-1`}>
          <ChevronUp className="h-3 w-3" aria-hidden /> Więcej z archiwum
        </button>
      )}
      {shown.map(({ block: b, reason }) => {
        const card = cardView(b);
        // cardView's English stand-ins ("Image block", "Untitled") read in Polish here.
        const title = card.title === "Image block" ? "Obraz" : card.title === "Untitled" ? "Bez tytułu" : card.title;
        const raw = card.preview === "Image block" ? "" : card.preview;
        // The title is often the text's first line: the preview then says nothing new.
        const head = title.toLowerCase().replace(/[.…\s]+$/, "");
        const preview = head && raw.toLowerCase().startsWith(head) ? "" : raw;
        return (
          <article key={b.id} className="flex items-start gap-2 rounded-lg px-1.5 py-1 opacity-75 transition-opacity hover:opacity-100 focus-within:opacity-100">
            <Leaf className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/70" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-muted-foreground/70">Z archiwum · {reason}</p>
              <button type="button" onClick={() => { onOpen(b); answer(b, 3); }} className="block w-full min-w-0 text-left">
                <span className="block truncate text-[13px] font-medium text-foreground/85">{title}</span>
                {preview && <span className="block truncate text-[12px] text-muted-foreground">{preview}</span>}
              </button>
              <div className="-ml-1.5 mt-0.5 flex flex-wrap items-center">
                <button type="button" className={act} onClick={() => { onOpen(b); answer(b, 3); }}>Otwórz</button>
                <button type="button" className={act} onClick={() => { onReply(b); answer(b, 3); }}>↪ Odpowiedz</button>
                <button type="button" className={act} onClick={() => answer(b, 2)} title="Schowaj do jutra">Później</button>
                <button type="button" className={act} onClick={() => answer(b, RATING_DISMISS)} title="Nie pokazuj tej notatki przez pół roku">Nie wracaj</button>
                <button type="button" className={`${act} hover:text-destructive`} onClick={() => onDelete(b)}>Do kosza</button>
              </div>
            </div>
            {card.images[0] && (
              <img src={card.images[0]} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-md object-cover opacity-80" />
            )}
          </article>
        );
      })}
    </section>
  );
}

export default memo(StreamEcho);
