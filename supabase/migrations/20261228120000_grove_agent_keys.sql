-- Grove makes its own agent keys. Two scopes that only the `grove-mcp` function knows:
-- 'grove' reads the board, 'grove_save' also saves to it. Such a key opens nothing in `mcp`.
-- Otherwise create_agent_key is as it was in 20261217170000_agent_canvases.sql.
CREATE OR REPLACE FUNCTION public.create_agent_key(p_name text, p_scopes text[], p_kind text DEFAULT 'agent')
RETURNS TABLE (id uuid, key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_key text := 'mfa_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_id uuid;
  v_allowed text[] := ARRAY['read', 'notes', 'reminders', 'metrics', 'missions', 'feed', 'sessions', 'tasks', 'questions', 'suggestions', 'devices', 'widgets', 'grove', 'grove_save'];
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
