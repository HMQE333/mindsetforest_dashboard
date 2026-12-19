import { useState, useCallback, useMemo, useRef } from "react";
import type { ArchiveBlock } from "@/lib/archive-data";
import { worthReviewing } from "@/lib/digest-worth";
import { backlogToday, localDay } from "@/lib/resurface";
import { useBlockReviews, type BlockReview } from "@/hooks/useBlockReviews";

// Interval multipliers based on rating
const RATING_INTERVALS: Record<number, number> = {
  0: 180, // "Nie wracaj" in the Strumień's "Z archiwum" → half a year
  1: 1,   // forgot → 1 day
  2: 3,   // vague → 3 days
  3: 0,   // got it → double previous interval (handled in logic)
};

const DEFAULT_INTERVALS = [1, 3, 7, 14, 30, 60, 90];
const DAY_MS = 86400000;

function getNextReviewDate(reviews: BlockReview[]): Date | null {
  if (reviews.length === 0) return null;
  const sorted = [...reviews].sort(
    (a, b) => new Date(b.reviewed_at).getTime() - new Date(a.reviewed_at).getTime()
  );
  const last = sorted[0];
  const lastDate = new Date(last.reviewed_at);
  
  let intervalDays: number;
  if (last.rating === 3) {
    // Double the gap since previous review (min 7d, max 90d)
    if (sorted.length >= 2) {
      const prevDate = new Date(sorted[1].reviewed_at);
      const gap = (lastDate.getTime() - prevDate.getTime()) / DAY_MS;
      intervalDays = Math.min(90, Math.max(7, Math.round(gap * 2)));
    } else {
      intervalDays = 7;
    }
  } else {
    intervalDays = RATING_INTERVALS[last.rating] || 3;
  }
  
  return new Date(lastDate.getTime() + intervalDays * DAY_MS);
}

function isDueToday(nextReview: Date): boolean {
  return nextReview.getTime() <= Date.now() + DAY_MS * 0.5; // due if within half a day
}

export interface DigestBlock extends ArchiveBlock {
  reviewCount: number;
  lastRating: number | null;
  intervalLabel: string;
}

export function useDigestState(blocks: ArchiveBlock[]) {
  const { reviewsByBlock, addReview, loading } = useBlockReviews();
  const [sessionRatings, setSessionRatings] = useState<Record<string, number>>({});
  const today = localDay(new Date());

  // Never-rated notes past the ladder's last rung come round in turns, at most
  // three a day: once three months had passed, a note without a rating never
  // came back. Counted from what was rated before today, so rating one does
  // not pull in a fourth.
  const backlog = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const fresh = blocks.filter((b) =>
      worthReviewing(b.title, b.content)
      && !(reviewsByBlock.get(b.id) ?? []).some((r) => Date.parse(r.reviewed_at) < start.getTime()));
    return new Set(backlogToday(fresh, new Date()).map((b) => b.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, reviewsByBlock, today]);

  // A random place in the queue per note, drawn once: the list refreshes in
  // the background (another device, a save), and reshuffling then swapped the
  // card on screen for another one.
  const ranks = useRef(new Map<string, number>());
  const rank = (id: string) => {
    let r = ranks.current.get(id);
    if (r === undefined) {
      r = Math.random();
      ranks.current.set(id, r);
    }
    return r;
  };

  // Compute due blocks
  const dueBlocks = useMemo((): DigestBlock[] => {
    const now = Date.now();
    const result: DigestBlock[] = [];

    for (const block of blocks) {
      // Skip blocks already rated this session
      if (sessionRatings[block.id]) continue;
      // A bare link or picture has nothing to remember: not a card.
      if (!worthReviewing(block.title, block.content)) continue;
      const sorted = reviewsByBlock.get(block.id) ?? [];

      let isDue = false;
      const reviewCount = sorted.length;
      let lastRating: number | null = null;
      let intervalLabel = "";

      if (sorted.length === 0) {
        // Never reviewed: use creation-date intervals
        const ageDays = (now - new Date(block.created_at).getTime()) / DAY_MS;
        const matchedInterval = DEFAULT_INTERVALS.find(
          (d) => Math.abs(ageDays - d) <= 1.5
        );
        if (matchedInterval) {
          isDue = true;
          intervalLabel = `Nowa · ${matchedInterval} dni temu`;
        } else if (backlog.has(block.id)) {
          isDue = true;
          intervalLabel = `Nowa · ${Math.floor(ageDays)} dni temu`;
        }
      } else {
        lastRating = sorted[0].rating;
        const nextReview = getNextReviewDate(sorted);
        if (nextReview && isDueToday(nextReview)) {
          isDue = true;
          const daysSinceLast = Math.round(
            (now - new Date(sorted[0].reviewed_at).getTime()) / DAY_MS
          );
          intervalLabel = `Powtórka ${reviewCount + 1} · ${daysSinceLast} dni od ostatniej`;
        }
      }

      if (isDue) {
        result.push({ ...block, reviewCount, lastRating, intervalLabel });
      }
    }

    return result.sort((a, b) => rank(a.id) - rank(b.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, reviewsByBlock, sessionRatings, backlog]);

  const saveRating = useCallback(async (blockId: string, rating: number) => {
    setSessionRatings((prev) => ({ ...prev, [blockId]: rating }));
    await addReview(blockId, rating);
  }, [addReview]);

  const sessionStats = useMemo(() => {
    const ratings = Object.values(sessionRatings);
    return {
      total: ratings.length,
      remembered: ratings.filter((r) => r === 3).length,
      vague: ratings.filter((r) => r === 2).length,
      forgot: ratings.filter((r) => r === 1).length,
    };
  }, [sessionRatings]);

  const resetSession = useCallback(() => setSessionRatings({}), []);

  return { dueBlocks, loading, saveRating, sessionStats, resetSession, totalDueCount: dueBlocks.length + Object.keys(sessionRatings).length };
}
