begin;
create table public.agent_canvases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  agent_key_id uuid not null references public.agent_keys(id) on delete cascade,
  agent_name text not null,
  widget_key text not null check (widget_key ~ '^[a-z0-9-]{1,64}$'),
  title text not null check (char_length(title) between 1 and 100),
  blocks jsonb not null check (jsonb_typeof(blocks)='array' and octet_length(blocks::text)<=390000),
  updated_at timestamptz not null default now(),
  unique (user_id,agent_key_id,widget_key)
);
create index agent_canvases_recent on public.agent_canvases(user_id,updated_at desc);
alter table public.agent_canvases enable row level security;
revoke all on public.agent_canvases from public,anon,authenticated;
grant select,delete on public.agent_canvases to authenticated;
create policy canvas_read on public.agent_canvases for select to authenticated using (user_id=(select auth.uid()));
create policy canvas_delete on public.agent_canvases for delete to authenticated using (user_id=(select auth.uid()));

-- Only the authenticated MCP handler can call this RPC. A key cannot replace another key's card.
create function public.publish_canvas(p_user uuid,p_agent uuid,p_key text,p_title text,p_blocks jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  publisher text;
  result uuid;
  last_write timestamptz;
begin
  select name into publisher from public.agent_keys
    where id=p_agent and user_id=p_user and revoked_at is null and 'widgets'=any(scopes) for update;
  if not found then raise exception 'Missing widget permission'; end if;
  select updated_at into last_write from public.agent_canvases
    where user_id=p_user and agent_key_id=p_agent and widget_key=p_key;
  if last_write > clock_timestamp()-interval '5 seconds' then raise exception 'Wait five seconds before refreshing'; end if;
  if last_write is null and (select count(*) from public.agent_canvases where user_id=p_user and agent_key_id=p_agent)>=12
    then raise exception 'Widget limit reached'; end if;
  insert into public.agent_canvases(user_id,agent_key_id,agent_name,widget_key,title,blocks)
    values(p_user,p_agent,publisher,p_key,p_title,p_blocks)
    on conflict(user_id,agent_key_id,widget_key) do update
    set title=excluded.title,blocks=excluded.blocks,agent_name=excluded.agent_name,updated_at=clock_timestamp()
    returning id into result;
  insert into public.agent_actions(user_id,agent_key_id,agent_name,tool,summary,target_table,target_id)
    values(p_user,p_agent,publisher,'publish_canvas','Canvas: '||p_title,'agent_canvases',result::text);
  return result;
end $$;
revoke all on function public.publish_canvas(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.publish_canvas(uuid,uuid,text,text,jsonb) to service_role;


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
commit;
