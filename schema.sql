-- Dedicated two-person travel atlas, run as the project owner.
begin;
create table if not exists public.travel_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  slot smallint not null unique check (slot in (1, 2))
);
create table if not exists public.travel_places (
  place_id text collate "C" primary key check (char_length(place_id) between 1 and 240),
  status text not null check (status in ('visited', 'wish', 'deleted')),
  note text not null default '' check (char_length(note) <= 10000),
  date text not null default '' check (date = '' or date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  stamp text collate "C" not null check (stamp ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z_[0-9a-f-]{36}$')
);
alter table public.travel_members enable row level security;
alter table public.travel_places enable row level security;
revoke all on public.travel_members, public.travel_places from public, anon, authenticated;
grant select on public.travel_members, public.travel_places to authenticated;
drop policy if exists travel_members_read_self on public.travel_members;
create policy travel_members_read_self on public.travel_members for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists travel_places_read on public.travel_places;
create policy travel_places_read on public.travel_places for select to authenticated
  using (exists(select from public.travel_members where user_id = (select auth.uid())));

-- Writes have a single entry point. The fixed search path and membership
-- check apply even when a visitor calls PostgREST outside the application.
create or replace function public.travel_apply(changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from public.travel_members where user_id = (select auth.uid())) then
    raise insufficient_privilege using message = 'This account is not in the travel journal';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' then
    raise exception 'Expected a JSON array';
  end if;
  if jsonb_array_length(changes) > 100 then
    raise exception 'At most 100 changes per request';
  end if;
  insert into public.travel_places as existing (place_id, status, note, date, stamp)
  select place_id, status, note, date, stamp from jsonb_to_recordset(changes)
    as incoming(place_id text, status text, note text, date text, stamp text)
  on conflict (place_id) do update set
    status = excluded.status, note = excluded.note, date = excluded.date, stamp = excluded.stamp
    where excluded.stamp > existing.stamp;
end $$;
revoke all on function public.travel_apply(jsonb) from public, anon, authenticated;
grant execute on function public.travel_apply(jsonb) to authenticated;

-- V2 uses one independently merged row per historical source and entry.
-- The member column preserves the wire key used by clients with queued edits.
create table if not exists public.travel_entries (
  row_id bigint generated always as identity unique,
  place_id text collate "C" not null check (char_length(place_id) between 1 and 240),
  member text not null check (member in ('a','b','legacy')),
  entry_id text collate "C" not null check (entry_id = 'mark' or
    entry_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  status text not null check (status in ('visited','wish','deleted') and
    (entry_id = 'mark' or status <> 'wish')),
  note text not null default '' check (char_length(note) <= 10000),
  date text not null default '' check (date = '' or date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  stamp text collate "C" not null check (stamp ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z_[0-9a-f-]{36}$'),
  primary key (place_id,member,entry_id)
);
alter table public.travel_entries enable row level security;
revoke all on public.travel_entries from public, anon, authenticated;
grant select on public.travel_entries to authenticated;
drop policy if exists travel_entries_read on public.travel_entries;
create policy travel_entries_read on public.travel_entries for select to authenticated
  using (exists(select from public.travel_members where user_id = (select auth.uid())));

-- Materialize the current owner separately from the historical row key. Muir
-- owns all old shared marks and visits. Two source rows at the same place
-- remain independently editable, including when an older client reconnects.
alter table public.travel_entries
  add column if not exists owner text generated always as
    (case when member = 'legacy' then 'a' else member end) stored,
  add column if not exists owner_entry_id text generated always as
    (case when member = 'legacy' then 'shared/' || entry_id else entry_id end) stored;
create unique index if not exists travel_entries_by_owner
  on public.travel_entries (place_id, owner, owner_entry_id);
create or replace view public.travel_marks with (security_invoker = true) as
  select row_id,place_id,owner as member,owner_entry_id as entry_id,status,note,date,stamp
  from public.travel_entries;
revoke all on public.travel_marks from public, anon, authenticated;
grant select on public.travel_marks to authenticated;

-- Existing V1 clients may still have queued edits when the project migrates.
create or replace function public.travel_mirror_legacy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.travel_entries as e (place_id,member,entry_id,status,note,date,stamp)
    values (new.place_id,'legacy','mark',new.status,new.note,new.date,new.stamp)
    on conflict (place_id,member,entry_id) do update set
      status=excluded.status,note=excluded.note,date=excluded.date,stamp=excluded.stamp
      where excluded.stamp > e.stamp;
  return new;
end $$;
revoke all on function public.travel_mirror_legacy() from public, anon, authenticated;
drop trigger if exists travel_v1_to_v2 on public.travel_places;
create trigger travel_v1_to_v2 after insert or update on public.travel_places
  for each row execute function public.travel_mirror_legacy();

insert into public.travel_entries as e (place_id,member,entry_id,status,note,date,stamp)
  select place_id,'legacy','mark',status,note,date,stamp from public.travel_places
  on conflict (place_id,member,entry_id) do update set
    status=excluded.status,note=excluded.note,date=excluded.date,stamp=excluded.stamp
    where excluded.stamp > e.stamp;

create or replace function public.travel_apply_entries(changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from public.travel_members where user_id = (select auth.uid())) then
    raise insufficient_privilege using message = 'This account is not in the travel journal';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 100 then
    raise exception 'Expected an array of at most 100 journal changes';
  end if;
  insert into public.travel_entries as e (place_id,member,entry_id,status,note,date,stamp)
    select place_id,member,entry_id,status,note,date,stamp from jsonb_to_recordset(changes)
      as incoming(place_id text,member text,entry_id text,status text,note text,date text,stamp text)
    on conflict (place_id,member,entry_id) do update set
      status=excluded.status,note=excluded.note,date=excluded.date,stamp=excluded.stamp
      where excluded.stamp > e.stamp;
  -- V1 can edit its original row under Muir. Keep other entries independent.
  insert into public.travel_places as p (place_id,status,note,date,stamp)
    select place_id,status,note,date,stamp from jsonb_to_recordset(changes)
      as incoming(place_id text,member text,entry_id text,status text,note text,date text,stamp text)
      where member='legacy' and entry_id='mark'
    on conflict (place_id) do update set
      status=excluded.status,note=excluded.note,date=excluded.date,stamp=excluded.stamp
      where excluded.stamp > p.stamp;
end $$;
revoke all on function public.travel_apply_entries(jsonb) from public, anon, authenticated;
grant execute on function public.travel_apply_entries(jsonb) to authenticated;
commit;
