-- Housekeeping task assignment + hotel member directory.
--
-- 1) hotel_member_directory(hotel): members with their login e-mail. The team
--    screen showed bare user UUIDs because auth.users is not readable from the
--    client; this SECURITY DEFINER function returns e-mails ONLY to members of
--    the same hotel. Needed to pick a room attendant by name.
-- 2) housekeeping_assignments: one task per room per work day ("which
--    attendant cleans which room, what kind of clean, how far is it").
--    Finishing a task sets the room status through the existing column-safe
--    set_room_housekeeping_status RPC (done in the server action).
--
-- Idempotent: safe to run more than once.

create or replace function public.hotel_member_directory(p_hotel_id uuid)
returns table (member_id uuid, user_id uuid, role text, email text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select hm.id, hm.user_id, hm.role, u.email::text
  from public.hotel_members hm
  join auth.users u on u.id = hm.user_id
  where hm.hotel_id = p_hotel_id
    and public.is_hotel_member(p_hotel_id)
  order by hm.created_at;
$$;
revoke all on function public.hotel_member_directory(uuid) from public, anon;
grant execute on function public.hotel_member_directory(uuid) to authenticated;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_hotel_id_id_key') then
    alter table public.rooms add constraint rooms_hotel_id_id_key unique (hotel_id, id);
  end if;
end $$;

create table if not exists public.housekeeping_assignments (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  work_date date not null,
  room_id uuid not null,
  assignee_user_id uuid references auth.users(id) on delete set null,
  task_type text not null default 'departure',
  status text not null default 'pending',
  notes text,
  started_at timestamptz,
  completed_at timestamptz,
  completed_by uuid references auth.users(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'housekeeping_assignments_room_fk') then
    alter table public.housekeeping_assignments add constraint housekeeping_assignments_room_fk
      foreign key (hotel_id, room_id) references public.rooms(hotel_id, id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'housekeeping_assignments_one_per_day') then
    alter table public.housekeeping_assignments add constraint housekeeping_assignments_one_per_day
      unique (hotel_id, work_date, room_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'housekeeping_assignments_task_check') then
    alter table public.housekeeping_assignments add constraint housekeeping_assignments_task_check
      check (task_type in ('departure', 'stayover', 'vacant_dirty', 'inspection'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'housekeeping_assignments_status_check') then
    alter table public.housekeeping_assignments add constraint housekeeping_assignments_status_check
      check (status in ('pending', 'in_progress', 'done'));
  end if;
end $$;

create index if not exists housekeeping_assignments_assignee_idx
  on public.housekeeping_assignments (hotel_id, work_date, assignee_user_id);

drop trigger if exists set_housekeeping_assignments_updated_at on public.housekeeping_assignments;
create trigger set_housekeeping_assignments_updated_at before update on public.housekeeping_assignments
  for each row execute function public.set_updated_at();

alter table public.housekeeping_assignments enable row level security;

drop policy if exists "housekeeping_assignments_select_member" on public.housekeeping_assignments;
create policy "housekeeping_assignments_select_member" on public.housekeeping_assignments
  for select to authenticated using (public.is_hotel_member(hotel_id));

-- Mirrors PERMISSION_MATRIX["room.update_housekeeping"]; the app narrows a
-- housekeeping attendant to their own tasks.
drop policy if exists "housekeeping_assignments_insert_hk" on public.housekeeping_assignments;
create policy "housekeeping_assignments_insert_hk" on public.housekeeping_assignments
  for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'housekeeping']));

drop policy if exists "housekeeping_assignments_update_hk" on public.housekeeping_assignments;
create policy "housekeeping_assignments_update_hk" on public.housekeeping_assignments
  for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'housekeeping']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'housekeeping']));

drop policy if exists "housekeeping_assignments_delete_hk" on public.housekeeping_assignments;
create policy "housekeeping_assignments_delete_hk" on public.housekeeping_assignments
  for delete to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'housekeeping']));

grant select, insert, update, delete on public.housekeeping_assignments to authenticated;
