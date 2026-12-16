-- Existing calendar rows remain all-day. No changes to public File Share objects.
alter table public.calendar_events
  add column if not exists start_minute smallint,
  add column if not exists end_minute smallint;
alter table public.calendar_events add constraint calendar_event_time_range check (
  (start_minute is null and end_minute is null) or
  (start_minute is not null and end_minute is not null and start_minute >= 0
    and end_minute <= 1440 and end_minute >= start_minute + 15)
);

insert into storage.buckets (id, name, public, file_size_limit)
values ('archive-library-private', 'archive-library-private', false, 524288000)
on conflict (id) do nothing;
create policy "Private library list and download" on storage.objects for select to authenticated
using (bucket_id = 'archive-library-private' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Private library add" on storage.objects for insert to authenticated
with check (bucket_id = 'archive-library-private' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Private library remove" on storage.objects for delete to authenticated
using (bucket_id = 'archive-library-private' and (storage.foldername(name))[1] = (select auth.uid())::text);
