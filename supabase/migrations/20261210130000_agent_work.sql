-- Stage 2 of agents: work flows between the user, Grokbot, Claude and Fleet.
--   agent_tasks      a queue: anyone (the user in Workspace, or an agent) asks,
--                    an assignee (e.g. Fleet on the PC) claims, works, reports.
--   agent_questions  an agent needs the user: approve, choose, answer, log in.
--                    Only the user answers; agents can never answer for them.
--   agent_sessions   AI conversations working on a project report what they do
--                    and what waits on the user.
--   feed_items       curated discoveries an agent adds to My Feed.
--   next_actions     suggested next steps per project, each with its source.
-- Smart notes are a type of Archive note: archive_blocks.smart holds purpose
-- and AI instructions written by the user; NULL is an ordinary note.

ALTER TABLE public.archive_blocks ADD COLUMN IF NOT EXISTS smart jsonb;
COMMENT ON COLUMN public.archive_blocks.smart IS
  'Smart note: {purpose, read_instruction, write_instruction, sources:{tags[],period_days}, update:{mode,frequency}, context:"always"|"related"|"never"}. Written by the user only; agents read it, never write it.';

-- ---------------------------------------------------------------- tasks
CREATE TABLE IF NOT EXISTS public.agent_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_by text NOT NULL DEFAULT 'user',            -- 'user', or 'agent:<name>' (created_by_key set)
  created_by_key uuid REFERENCES public.agent_keys(id) ON DELETE SET NULL,
  assignee text NOT NULL CHECK (char_length(assignee) BETWEEN 1 AND 60), -- e.g. 'fleet', 'grokbot', 'claude'
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  instruction text NOT NULL DEFAULT '' CHECK (char_length(instruction) <= 10000),
  params jsonb NOT NULL DEFAULT '{}',
  project text,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'waiting', 'done', 'failed', 'cancelled')),
  claimed_by_key uuid REFERENCES public.agent_keys(id) ON DELETE SET NULL,
  claimed_at timestamptz,
  progress text NOT NULL DEFAULT '' CHECK (char_length(progress) <= 2000),
  result text CHECK (char_length(result) <= 50000),
  result_note_id uuid,
  error text CHECK (char_length(error) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_tasks_user_status_idx ON public.agent_tasks (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_tasks_queue_idx ON public.agent_tasks (user_id, assignee, created_at) WHERE status = 'queued';
ALTER TABLE public.agent_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY agent_tasks_select ON public.agent_tasks FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY agent_tasks_insert ON public.agent_tasks FOR INSERT WITH CHECK (auth.uid() = user_id AND created_by = 'user');
CREATE POLICY agent_tasks_update ON public.agent_tasks FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY agent_tasks_delete ON public.agent_tasks FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------- questions
CREATE TABLE IF NOT EXISTS public.agent_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.agent_tasks(id) ON DELETE CASCADE,
  agent_key_id uuid REFERENCES public.agent_keys(id) ON DELETE SET NULL,
  agent_name text NOT NULL,
  kind text NOT NULL DEFAULT 'approve' CHECK (kind IN ('approve', 'choice', 'text', 'login')),
  question text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 2000),
  detail text CHECK (char_length(detail) <= 10000),   -- e.g. the draft to be sent
  options jsonb NOT NULL DEFAULT '[]',                -- choices for kind = 'choice'
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'cancelled')),
  answer text CHECK (char_length(answer) <= 5000),     -- 'yes' / 'no' for approve
  answered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_questions_open_idx ON public.agent_questions (user_id, created_at DESC) WHERE status = 'open';
ALTER TABLE public.agent_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY agent_questions_select ON public.agent_questions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY agent_questions_update ON public.agent_questions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ---------------------------------------------------------------- sessions
CREATE TABLE IF NOT EXISTS public.agent_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_key_id uuid REFERENCES public.agent_keys(id) ON DELETE SET NULL,
  agent_name text NOT NULL,
  external_id text NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
  project text CHECK (char_length(project) <= 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 4000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'idle', 'done')),
  pending jsonb NOT NULL DEFAULT '[]',                -- what waits on the user, list of strings
  url text CHECK (url IS NULL OR url ~* '^https?://'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, agent_name, external_id)
);
ALTER TABLE public.agent_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY agent_sessions_select ON public.agent_sessions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY agent_sessions_update ON public.agent_sessions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY agent_sessions_delete ON public.agent_sessions FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------- feed
CREATE TABLE IF NOT EXISTS public.feed_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  kind text NOT NULL DEFAULT 'article' CHECK (kind IN ('video', 'podcast', 'article', 'course', 'concept', 'rediscover')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  url text NOT NULL CHECK (url ~* '^https?://'),
  source text NOT NULL DEFAULT '' CHECK (char_length(source) <= 100),
  minutes integer CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 1440),
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 60),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  thumbnail_url text CHECK (thumbnail_url IS NULL OR thumbnail_url ~* '^https://'),
  collection text NOT NULL DEFAULT 'default' CHECK (char_length(collection) <= 60),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'dismissed')),
  feedback text CHECK (feedback IN ('more', 'less')),
  saved_note_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, url)
);
CREATE INDEX IF NOT EXISTS feed_items_user_idx ON public.feed_items (user_id, status, created_at DESC);
ALTER TABLE public.feed_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY feed_items_select ON public.feed_items FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY feed_items_update ON public.feed_items FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY feed_items_delete ON public.feed_items FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------- next actions
CREATE TABLE IF NOT EXISTS public.next_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_name text NOT NULL,
  project text NOT NULL CHECK (char_length(project) BETWEEN 1 AND 100),
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 300),
  why text NOT NULL DEFAULT '' CHECK (char_length(why) <= 500),
  source text NOT NULL CHECK (source IN ('github', 'conversation', 'notes', 'agent')),
  ref text NOT NULL DEFAULT '' CHECK (char_length(ref) <= 300),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'dismissed', 'done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS next_actions_open_idx ON public.next_actions (user_id, project) WHERE status = 'open';
ALTER TABLE public.next_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY next_actions_select ON public.next_actions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY next_actions_update ON public.next_actions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY next_actions_delete ON public.next_actions FOR DELETE USING (auth.uid() = user_id);

-- The scope list grows with the new tools.
CREATE OR REPLACE FUNCTION public.create_agent_key(p_name text, p_scopes text[], p_kind text DEFAULT 'agent')
RETURNS TABLE (id uuid, key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_key text := 'mfa_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_id uuid;
  v_allowed text[] := ARRAY['read', 'notes', 'reminders', 'metrics', 'missions', 'feed', 'sessions', 'tasks', 'questions', 'suggestions', 'devices'];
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

-- Live updates in Workspace.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agent_tasks', 'agent_questions', 'agent_sessions', 'feed_items', 'next_actions'] LOOP
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
