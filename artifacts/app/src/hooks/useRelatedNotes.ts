import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { cleanRows, isMissingRpc, type RelatedRow } from "@/lib/related-notes";

/** Asked once more than listed: a neighbour already linked, or not in the cache, is left out on the client. */
const ASK_K = 8;

/** Set once the RPC answers that it does not exist: no further calls this session. */
let rpcMissing = false;

/**
 * The note's nearest notes by meaning, as ids and similarity. Quiet by
 * design: a note with no embedding yet, the RPC not deployed, or a failed
 * call all give an empty list, never an error or a toast.
 */
export async function fetchRelated(blockId: string, k = ASK_K): Promise<RelatedRow[]> {
  if (rpcMissing || !blockId) return [];
  try {
    const { data, error } = await supabase.rpc("related_archive_blocks", { p_block: blockId, p_k: k });
    if (error) {
      if (isMissingRpc(error)) rpcMissing = true;
      return [];
    }
    return cleanRows(data);
  } catch {
    return [];
  }
}

/**
 * "Podobne" for one note (TanStack, kept 10 minutes). `enabled`: only while
 * the section is on screen, so a peek scrolled past it asks nothing.
 */
export function useRelatedNotes(blockId: string | null | undefined, enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["related-notes", uid, blockId],
    queryFn: () => fetchRelated(blockId as string),
    enabled: enabled && !!blockId && !!uid,
    staleTime: 10 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
