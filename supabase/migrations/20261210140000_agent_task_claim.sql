-- Claiming a queued agent task must be atomic: two Fleet workers asking at the
-- same moment must never get the same task. The row is locked with
-- FOR UPDATE SKIP LOCKED, so a second caller skips it and takes the next one.
--
-- Called only by the `mcp` edge function (service role), which has already
-- checked the agent key and passes that key's user and id. Never callable by
-- a signed-in user or anonymously: p_user is trusted input here.
--
-- Returns the row before and after the claim, for the agent_actions log.

-- Assignee names are stored trimmed and lowercased, whoever writes the row (the
-- app's own inserts too), so every reader can match them exactly.
CREATE OR REPLACE FUNCTION public.agent_tasks_normalize_assignee()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.assignee := lower(btrim(NEW.assignee));
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS agent_tasks_normalize_assignee ON public.agent_tasks;
CREATE TRIGGER agent_tasks_normalize_assignee
  BEFORE INSERT OR UPDATE OF assignee ON public.agent_tasks
  FOR EACH ROW EXECUTE FUNCTION public.agent_tasks_normalize_assignee();

UPDATE public.agent_tasks SET assignee = lower(btrim(assignee)) WHERE assignee <> lower(btrim(assignee));

CREATE OR REPLACE FUNCTION public.claim_agent_task(p_user uuid, p_assignee text, p_key uuid)
RETURNS TABLE (old_row jsonb, new_row jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old public.agent_tasks;
  v_new public.agent_tasks;
BEGIN
  IF p_user IS NULL OR p_key IS NULL OR coalesce(btrim(p_assignee), '') = '' THEN
    RAISE EXCEPTION 'missing argument';
  END IF;

  SELECT * INTO v_old
  FROM public.agent_tasks
  WHERE user_id = p_user
    AND assignee = lower(btrim(p_assignee))
    AND status = 'queued'
  ORDER BY created_at, id
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.agent_tasks
  SET status = 'running', claimed_by_key = p_key, claimed_at = now(), updated_at = now()
  WHERE id = v_old.id
  RETURNING * INTO v_new;

  RETURN QUERY SELECT to_jsonb(v_old), to_jsonb(v_new);
END $$;

REVOKE ALL ON FUNCTION public.claim_agent_task(uuid, text, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_agent_task(uuid, text, uuid) TO service_role;
