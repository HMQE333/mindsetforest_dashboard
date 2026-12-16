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
-- (created_by = 'user', no agent key). Agent-created widgets change only through the
-- mcp function, and the owner undoes those changes through undo_widget_action below.
DROP POLICY IF EXISTS workspace_widgets_select ON public.workspace_widgets;
CREATE POLICY workspace_widgets_select ON public.workspace_widgets
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS workspace_widgets_insert ON public.workspace_widgets;
CREATE POLICY workspace_widgets_insert ON public.workspace_widgets
  FOR INSERT WITH CHECK (auth.uid() = user_id AND created_by = 'user' AND created_by_key IS NULL);

DROP POLICY IF EXISTS workspace_widgets_update ON public.workspace_widgets;
-- The owner may change or remove any widget on their own Workspace, including ones an agent made
-- (edit mode and undo from the app need it). Agents never reach these policies: they write only
-- through the mcp edge function, which checks scope, ownership and the spec.
CREATE POLICY workspace_widgets_update ON public.workspace_widgets
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS workspace_widgets_delete ON public.workspace_widgets;
CREATE POLICY workspace_widgets_delete ON public.workspace_widgets
  FOR DELETE USING (auth.uid() = user_id);

-- Live updates in Workspace.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'workspace_widgets') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_widgets';
  END IF;
END $$;

-- Undo of a widget change from the Agents tab. Runs as the owner (auth.uid()) and
-- checks the action belongs to them, so the owner can reverse an agent's widget
-- change without the RLS policies above being widened. Same rules as undo() in
-- supabase/functions/mcp/index.ts:
--   creation  -> delete, only while updated_at still equals the stamp logged at creation;
--   change    -> write back only the fields the action changed, only if they still hold
--                the logged after-value.
-- Marks the action 'undone' in the same transaction, so a failed undo never changes the record.
CREATE OR REPLACE FUNCTION public.undo_widget_action(p_action_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.agent_actions%ROWTYPE;
  v_cur public.workspace_widgets%ROWTYPE;
  v_patch jsonb := '{}'::jsonb;
  v_key text;
  v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  SELECT * INTO a FROM public.agent_actions WHERE id = p_action_id AND user_id = auth.uid();
  IF NOT FOUND OR a.target_table IS DISTINCT FROM 'workspace_widgets' OR a.target_id IS NULL THEN
    RAISE EXCEPTION 'not a widget change';
  END IF;
  IF a.status <> 'done' THEN RAISE EXCEPTION 'already undone'; END IF;

  IF a.before IS NULL THEN
    IF a.after IS NULL OR a.after->>'updated_at' IS NULL THEN RAISE EXCEPTION 'cannot be undone'; END IF;
    DELETE FROM public.workspace_widgets
      WHERE id = a.target_id::uuid AND user_id = auth.uid()
        AND updated_at = (a.after->>'updated_at')::timestamptz;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN RAISE EXCEPTION 'widget changed since it was added'; END IF;
  ELSE
    IF a.after IS NULL THEN RAISE EXCEPTION 'cannot be undone'; END IF;
    SELECT * INTO v_cur FROM public.workspace_widgets WHERE id = a.target_id::uuid AND user_id = auth.uid();
    IF NOT FOUND THEN RAISE EXCEPTION 'widget no longer exists'; END IF;
    FOREACH v_key IN ARRAY ARRAY['title', 'type', 'source', 'size', 'position', 'hidden'] LOOP
      IF a.before ? v_key AND a.after ? v_key
         AND (a.before->v_key) IS DISTINCT FROM (a.after->v_key) THEN
        IF (to_jsonb(v_cur)->v_key) IS DISTINCT FROM (a.after->v_key) THEN
          RAISE EXCEPTION 'widget changed since, left as it is';
        END IF;
        v_patch := v_patch || jsonb_build_object(v_key, a.before->v_key);
      END IF;
    END LOOP;
    IF v_patch <> '{}'::jsonb THEN
      UPDATE public.workspace_widgets SET
        title = CASE WHEN v_patch ? 'title' THEN v_patch->>'title' ELSE title END,
        type = CASE WHEN v_patch ? 'type' THEN v_patch->>'type' ELSE type END,
        source = CASE WHEN v_patch ? 'source' THEN v_patch->'source' ELSE source END,
        size = CASE WHEN v_patch ? 'size' THEN v_patch->>'size' ELSE size END,
        position = CASE WHEN v_patch ? 'position' THEN (v_patch->>'position')::integer ELSE position END,
        hidden = CASE WHEN v_patch ? 'hidden' THEN (v_patch->>'hidden')::boolean ELSE hidden END,
        updated_at = now()
      WHERE id = a.target_id::uuid AND user_id = auth.uid();
    END IF;
  END IF;

  UPDATE public.agent_actions SET status = 'undone', undone_at = now() WHERE id = a.id;
END $$;

REVOKE ALL ON FUNCTION public.undo_widget_action(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.undo_widget_action(uuid) TO authenticated;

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
