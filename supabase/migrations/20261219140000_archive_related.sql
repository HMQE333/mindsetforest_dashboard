-- Archive: "Podobne" - the notes nearest a note by meaning, for the signed-in user.
--
-- related_archive_blocks(p_block, p_k): the k notes of the caller (auth.uid()) whose embedding is
-- nearest p_block's, p_block itself left out. Only ids and similarity come back, never text: the
-- app maps the ids onto the notes it already holds (hooks/useRelatedNotes.ts). Unlike
-- similar_archive_blocks (20261019180000) it keeps untagged notes and trusts no user argument,
-- so the signed-in user may run it: a p_block that is not the caller's, or has no embedding yet,
-- gives no rows.
--
-- The index serves the Archive's own list (newest first per user).
-- No new tables or columns. Nothing here touches existing data.

CREATE INDEX IF NOT EXISTS archive_blocks_user_created_idx
  ON public.archive_blocks (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.related_archive_blocks(p_block uuid, p_k integer DEFAULT 6)
RETURNS TABLE (id uuid, similarity double precision)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH src AS (
    SELECT b.embedding
    FROM public.archive_blocks b
    WHERE b.id = p_block
      AND b.user_id = auth.uid()
      AND b.embedding IS NOT NULL
  )
  SELECT ab.id, (1 - (ab.embedding <=> src.embedding))::double precision AS similarity
  FROM public.archive_blocks ab
  CROSS JOIN src
  WHERE ab.user_id = auth.uid()
    AND ab.id <> p_block
    AND ab.embedding IS NOT NULL
  ORDER BY ab.embedding <=> src.embedding
  LIMIT LEAST(GREATEST(COALESCE(p_k, 6), 1), 20);
$$;

REVOKE EXECUTE ON FUNCTION public.related_archive_blocks(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.related_archive_blocks(uuid, integer) TO authenticated, service_role;
