-- Workspace report cards (publish_widget rows in agent_sessions) keep a stable
-- order. Until now the board listed them by updated_at, so a daily republish
-- jumped the refreshed card to the front and the owner could not rearrange them.
-- position is the owner's order: lower comes first. Republishing a card leaves
-- it unchanged. A new card is placed at the end by the MCP function.
-- Idempotent: safe to run twice. Existing widget rows keep today's on-screen
-- order (updated_at descending) the first time this runs.

ALTER TABLE public.agent_sessions ADD COLUMN IF NOT EXISTS position integer;

COMMENT ON COLUMN public.agent_sessions.position IS
  'Workspace report-card order (publish_widget). Lower comes first. Null on ordinary sessions. Republish must not overwrite a value the owner set.';

-- First run only: freeze the current board order so cards do not jump when the
-- frontend starts sorting by position. Later runs leave rows that already have
-- a position alone.
WITH ranked AS (
  SELECT id,
         (ROW_NUMBER() OVER (
            PARTITION BY user_id
            ORDER BY updated_at DESC, created_at DESC, id
          ) - 1)::integer AS pos
    FROM public.agent_sessions
   WHERE external_id LIKE 'widget:%'
     AND position IS NULL
)
UPDATE public.agent_sessions AS s
   SET position = ranked.pos
  FROM ranked
 WHERE s.id = ranked.id;

CREATE INDEX IF NOT EXISTS agent_sessions_widget_position_idx
  ON public.agent_sessions (user_id, position)
  WHERE external_id LIKE 'widget:%';
