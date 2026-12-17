-- Free size for Workspace cards. Additive: no existing row changes; null means "use the old preset".
-- Both tables already let the owner update their own rows (RLS), so no policy changes are needed.
-- h is optional: a card whose height was never dragged stores no h, so its content decides.
ALTER TABLE public.workspace_widgets ADD COLUMN IF NOT EXISTS geometry jsonb;
ALTER TABLE public.agent_sessions ADD COLUMN IF NOT EXISTS geometry jsonb;

ALTER TABLE public.workspace_widgets DROP CONSTRAINT IF EXISTS workspace_widgets_geometry_check;
ALTER TABLE public.workspace_widgets ADD CONSTRAINT workspace_widgets_geometry_check CHECK (
  geometry IS NULL OR (jsonb_typeof(geometry) = 'object'
    AND (geometry ? 'cols') AND jsonb_typeof(geometry->'cols') = 'number'
    AND (geometry->>'cols') ~ '^[0-9]+$' AND (geometry->>'cols')::int BETWEEN 1 AND 12
    AND (NOT (geometry ? 'h') OR (jsonb_typeof(geometry->'h') = 'number'
      AND (geometry->>'h') ~ '^[0-9]+$' AND (geometry->>'h')::int BETWEEN 120 AND 1600))));

ALTER TABLE public.agent_sessions DROP CONSTRAINT IF EXISTS agent_sessions_geometry_check;
ALTER TABLE public.agent_sessions ADD CONSTRAINT agent_sessions_geometry_check CHECK (
  geometry IS NULL OR (jsonb_typeof(geometry) = 'object'
    AND (geometry ? 'cols') AND jsonb_typeof(geometry->'cols') = 'number'
    AND (geometry->>'cols') ~ '^[0-9]+$' AND (geometry->>'cols')::int BETWEEN 1 AND 12
    AND (NOT (geometry ? 'h') OR (jsonb_typeof(geometry->'h') = 'number'
      AND (geometry->>'h') ~ '^[0-9]+$' AND (geometry->>'h')::int BETWEEN 120 AND 1600))));
