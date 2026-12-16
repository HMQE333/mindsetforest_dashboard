-- Additive migration. Classic tracker_entries and XP are never rewritten.
begin;
create table public.stats_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  body text not null check (length(btrim(body)) between 1 and 4000),
  points jsonb not null check (
    jsonb_typeof(points) = 'array' and jsonb_array_length(points) between 1 and 24
    and octet_length(points::text) <= 20000
  ),
  revision integer not null default 1,
  deleted boolean not null default false,
  created_at timestamptz not null default now()
);
create index stats_notes_history on public.stats_notes(user_id, day desc, id);
-- The same text can be reused on another day. A repeated action on one day
-- can be distinguished with a time or a short comment.
create unique index stats_notes_duplicate on public.stats_notes
  (user_id, day, md5(lower(regexp_replace(btrim(body), '[[:space:]]+', ' ', 'g')))) where not deleted;
alter table public.stats_notes enable row level security;
revoke all on public.stats_notes from anon, authenticated, public;
grant select, delete on public.stats_notes to authenticated;
grant insert (id, day, body, points) on public.stats_notes to authenticated;
grant update (day, body, points, deleted, revision) on public.stats_notes to authenticated;
create policy stats_notes_owner on public.stats_notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create function public.check_stats_note() returns trigger language plpgsql set search_path = '' as $$
declare p jsonb;
begin
  if tg_op = 'UPDATE' then
    new.revision := old.revision + 1;
  end if;
  for p in select jsonb_array_elements(new.points) loop
    if not coalesce(
      jsonb_typeof(p) = 'object'
      and jsonb_typeof(p->'label') = 'string' and length(btrim(p->>'label')) between 1 and 64
      and jsonb_typeof(p->'unit') = 'string' and length(btrim(p->>'unit')) between 1 and 20
      and jsonb_typeof(p->'value') = 'number' and abs((p->>'value')::numeric) <= 1000000000
      and p->>'mode' in ('sum','average','last','max','count'), false
    ) then raise exception 'Invalid stats measurement' using errcode = '23514'; end if;
  end loop;
  return new;
end $$;
create trigger guard_stats_note before insert or update on public.stats_notes
  for each row execute function public.check_stats_note();
create table public.stats_rules (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision integer not null default 1,
  aliases jsonb not null default '{}' check (jsonb_typeof(aliases)='object' and octet_length(aliases::text)<=200000),
  pins text[] not null default '{}' check (cardinality(pins)<=100),
  goals jsonb not null default '{}' check (jsonb_typeof(goals)='object' and octet_length(goals::text)<=100000)
);
alter table public.stats_rules enable row level security;
revoke all on public.stats_rules from anon, authenticated, public;
grant select on public.stats_rules to authenticated;
grant insert (aliases,pins,goals) on public.stats_rules to authenticated;
grant update (aliases,pins,goals,revision) on public.stats_rules to authenticated;
create policy stats_rules_owner on public.stats_rules for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
commit;
