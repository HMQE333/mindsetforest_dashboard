import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export interface BlockReview {
  id: string;
  block_id: string;
  rating: number;
  reviewed_at: string;
}

const EMPTY: BlockReview[] = [];

/**
 * Every `block_reviews` row of the signed-in user, shared by the Digest and
 * the Strumień's "Z archiwum" (one query, key ["block-reviews", uid]).
 * Insert-only, as the table's RLS allows: 1 forgot, 2 vague or "later",
 * 3 remembered or "seen". `addReview` adds the saved row to the cache, so
 * both views see an answer at once. Quiet: a failure is returned, not toasted.
 */
export function useBlockReviews() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const key = useMemo(() => ["block-reviews", uid] as const, [uid]);

  const query = useQuery({
    queryKey: key,
    enabled: !!uid,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<BlockReview[]> => {
      const { data, error } = await supabase
        .from("block_reviews" as any)
        .select("id, block_id, rating, reviewed_at")
        .eq("user_id", uid as string)
        .order("reviewed_at", { ascending: false });
      if (error) throw error;
      return ((data as unknown as BlockReview[] | null) ?? []);
    },
  });
  const reviews = query.data ?? EMPTY;

  // Each note's answers, newest first.
  const reviewsByBlock = useMemo(() => {
    const map = new Map<string, BlockReview[]>();
    for (const r of reviews) {
      const list = map.get(r.block_id);
      if (list) list.push(r);
      else map.set(r.block_id, [r]);
    }
    for (const list of map.values()) list.sort((a, b) => Date.parse(b.reviewed_at) - Date.parse(a.reviewed_at));
    return map;
  }, [reviews]);

  const addReview = useCallback(async (blockId: string, rating: number): Promise<boolean> => {
    if (!uid) return false;
    const { data, error } = await supabase
      .from("block_reviews" as any)
      .insert({ user_id: uid, block_id: blockId, rating } as any)
      .select("id, block_id, rating, reviewed_at")
      .single();
    if (error || !data) return false;
    qc.setQueryData<BlockReview[]>(key, (prev) => [data as unknown as BlockReview, ...(prev ?? [])]);
    return true;
  }, [uid, qc, key]);

  return { reviews, reviewsByBlock, addReview, loading: !!uid && query.isLoading, ready: query.isSuccess };
}
