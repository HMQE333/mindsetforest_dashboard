-- Workspace widgets. A widget is a declarative spec (enumerated type, enumerated
-- source, plain fields, https links), never markup or code. The user adds them
-- through the in-app assistant; agents add them through the `mcp` edge function
-- (service role), which logs every write in agent_actions.
--
-- Validation: supabase/functions/mcp/widget-spec.ts and
-- artifacts/app/src/lib/workspace-widget-spec.ts. Same rules, parity-tested.
-- Idempotent: safe to run twice.

CREATE TABLE IF NOT EXISTS public.workspace_widgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- 'user' (the in-app assistant or the Workspace itself) or 'agent:<name>'.
  created_by text NOT NULL DEFAULT 'user'
    CHECK (created_by = 'user' OR (created_by LIKE 'agent:%' AND char_length(created_by) <= 120)),
  created_by_key uuid REFERENCES public.agent_keys(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  type text NOT NULL CHECK (type IN (
    'list', 'checklist', 'table', 'counter', 'progress', 'text', 'feed',
    'next_actions', 'tasks', 'sessions', 'reminders', 'smart_notes'
  )),
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object'),
  size text NOT NULL DEFAULT 'medium' CHECK (size IN ('small', 'medium', 'large', 'wide')),
  position integer NOT NULL DEFAULT 0,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workspace_widgets_user_idx ON public.workspace_widgets (user_id, position);

ALTER TABLE public.workspace_widgets ENABLE ROW LEVEL SECURITY;

-- The owner reads every widget. The app client writes only widgets it made itself
-- (created_by = 'user'). Agent-created widgets change only through the mcp function.
DROP POLICY IF EXISTS workspace_widgets_select ON public.workspace_widgets;
CREATE POLICY workspace_widgets_select ON public.workspace_widgets
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS workspace_widgets_insert ON public.workspace_widgets;
CREATE POLICY workspace_widgets_insert ON public.workspace_widgets
  FOR INSERT WITH CHECK (auth.uid() = user_id AND created_by = 'user');

DROP POLICY IF EXISTS workspace_widgets_update ON public.workspace_widgets;
CREATE POLICY workspace_widgets_update ON public.workspace_widgets
  FOR UPDATE USING (auth.uid() = user_id AND created_by = 'user')
  WITH CHECK (auth.uid() = user_id AND created_by = 'user');

DROP POLICY IF EXISTS workspace_widgets_delete ON public.workspace_widgets;
CREATE POLICY workspace_widgets_delete ON public.workspace_widgets
  FOR DELETE USING (auth.uid() = user_id AND created_by = 'user');

-- Live updates in Workspace.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'workspace_widgets') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_widgets';
  END IF;
END $$;

-- Agent scopes: 'widgets' is added to the list create_agent_key accepts.
-- (Same function as 20261210130000_agent_work.sql, with the one new scope.)
CREATE OR REPLACE FUNCTION public.create_agent_key(p_name text, p_scopes text[], p_kind text DEFAULT 'agent')
RETURNS TABLE (id uuid, key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_key text := 'mfa_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_id uuid;
  v_allowed text[] := ARRAY['read', 'notes', 'reminders', 'metrics', 'missions', 'feed', 'sessions', 'tasks', 'questions', 'suggestions', 'devices', 'widgets'];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF NOT (p_scopes <@ v_allowed) THEN RAISE EXCEPTION 'unknown scope'; END IF;
  IF p_kind NOT IN ('agent', 'device') THEN RAISE EXCEPTION 'unknown kind'; END IF;
  INSERT INTO public.agent_keys (user_id, name, kind, key_hash, key_prefix, scopes)
  VALUES (auth.uid(), p_name, p_kind, encode(extensions.digest(v_key, 'sha256'), 'hex'), left(v_key, 10), p_scopes)
  RETURNING agent_keys.id INTO v_id;
  RETURN QUERY SELECT v_id, v_key;
END $$;

REVOKE ALL ON FUNCTION public.create_agent_key(text, text[], text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_agent_key(text, text[], text) TO authenticated;
