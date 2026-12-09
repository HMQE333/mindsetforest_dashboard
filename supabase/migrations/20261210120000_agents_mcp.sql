-- Agents (Grokbot, Claude, Fleet devices) reach MindsetForest only through the
-- `mcp` edge function. Each agent has its own key and its own scopes; every
-- write an agent makes is logged here with enough to undo it.

CREATE TABLE IF NOT EXISTS public.agent_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  kind text NOT NULL DEFAULT 'agent' CHECK (kind IN ('agent', 'device')),
  -- sha256 of the key, hex. The key itself is shown once and never stored.
  key_hash text NOT NULL UNIQUE,
  key_prefix text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{read}',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_keys_user_idx ON public.agent_keys (user_id);

ALTER TABLE public.agent_keys ENABLE ROW LEVEL SECURITY;
-- The owner sees and revokes their keys. Creating one goes through the
-- create_agent_key() function so the hash is made server-side.
CREATE POLICY agent_keys_select ON public.agent_keys FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY agent_keys_update ON public.agent_keys FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY agent_keys_delete ON public.agent_keys FOR DELETE USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.agent_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_key_id uuid REFERENCES public.agent_keys(id) ON DELETE SET NULL,
  agent_name text NOT NULL,
  tool text NOT NULL,
  summary text NOT NULL DEFAULT '',
  target_table text,
  target_id text,
  -- Row before and after the write; NULL before = created, NULL after = deleted.
  before jsonb,
  after jsonb,
  status text NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'undone', 'pending', 'rejected', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_actions_user_time_idx ON public.agent_actions (user_id, created_at DESC);

ALTER TABLE public.agent_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY agent_actions_select ON public.agent_actions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY agent_actions_update ON public.agent_actions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Make a key: returns the plain key once. Only the hash is kept.
CREATE OR REPLACE FUNCTION public.create_agent_key(p_name text, p_scopes text[], p_kind text DEFAULT 'agent')
RETURNS TABLE (id uuid, key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_key text := 'mfa_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_id uuid;
  v_allowed text[] := ARRAY['read', 'notes', 'reminders', 'metrics', 'missions', 'feed', 'sessions', 'devices'];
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
