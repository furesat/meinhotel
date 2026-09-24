-- Room blocks — date-ranged out-of-order / out-of-service periods.
--
-- Until now "out of order" was only a housekeeping status: no dates, no reason,
-- and while set it blocked EVERY future booking of the room. A block has a
-- [start_date, end_date) range and a reason; the room cannot be assigned to a
-- stay that overlaps an active block (pms_room_has_conflict below is the single
-- conflict check used by create / update / placement / check-in).
--
-- Idempotent: safe to run more than once.

-- Same-hotel composite FK target on rooms.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_hotel_id_id_key') then
    alter table public.rooms add constraint rooms_hotel_id_id_key unique (hotel_id, id);
  end if;
end $$;

create table if not exists public.room_blocks (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  room_id uuid not null,
  start_date date not null,
  end_date date not null,
  kind text not null default 'out_of_order',
  reason text not null,
  created_by uuid references auth.users(id),
  released_at timestamptz,
  released_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'room_blocks_room_same_hotel_fk') then
    alter table public.room_blocks add constraint room_blocks_room_same_hotel_fk
      foreign key (hotel_id, room_id) references public.rooms(hotel_id, id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'room_blocks_dates_check') then
    alter table public.room_blocks add constraint room_blocks_dates_check check (end_date > start_date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'room_blocks_kind_check') then
    alter table public.room_blocks add constraint room_blocks_kind_check check (kind in ('out_of_order', 'out_of_service'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'room_blocks_reason_check') then
    alter table public.room_blocks add constraint room_blocks_reason_check check (length(btrim(reason)) > 0);
  end if;
end $$;

create index if not exists room_blocks_room_dates_idx on public.room_blocks (hotel_id, room_id, start_date, end_date) where released_at is null;

drop trigger if exists set_room_blocks_updated_at on public.room_blocks;
create trigger set_room_blocks_updated_at before update on public.room_blocks
  for each row execute function public.set_updated_at();

alter table public.room_blocks enable row level security;

drop policy if exists "room_blocks_select_member" on public.room_blocks;
create policy "room_blocks_select_member" on public.room_blocks
  for select to authenticated using (public.is_hotel_member(hotel_id));

-- Mirrors PERMISSION_MATRIX["room.update_housekeeping"].
drop policy if exists "room_blocks_insert_hk" on public.room_blocks;
create policy "room_blocks_insert_hk" on public.room_blocks
  for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'housekeeping']));

drop policy if exists "room_blocks_update_hk" on public.room_blocks;
create policy "room_blocks_update_hk" on public.room_blocks
  for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'housekeeping']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'housekeeping']));

grant select, insert, update on public.room_blocks to authenticated;

-- The ONE room-conflict check, now also honouring active room blocks.
create or replace function public.pms_room_has_conflict(
  p_hotel_id uuid,
  p_room_id uuid,
  p_check_in date,
  p_check_out date,
  p_reservation_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.room_stays rs
    where rs.hotel_id = p_hotel_id
      and rs.room_id = p_room_id
      and rs.status in ('reserved', 'in_house')
      and (p_reservation_id is null or rs.reservation_id <> p_reservation_id)
      and daterange(rs.check_in, rs.check_out, '[)') && daterange(p_check_in, p_check_out, '[)')
  )
  or exists (
    select 1 from public.reservations res
    where res.hotel_id = p_hotel_id
      and res.room_id = p_room_id
      and res.status in ('confirmed', 'checked_in')
      and (p_reservation_id is null or res.id <> p_reservation_id)
      and daterange(res.check_in, res.check_out, '[)') && daterange(p_check_in, p_check_out, '[)')
  )
  or exists (
    select 1 from public.room_blocks b
    where b.hotel_id = p_hotel_id
      and b.room_id = p_room_id
      and b.released_at is null
      and daterange(b.start_date, b.end_date, '[)') && daterange(p_check_in, p_check_out, '[)')
  );
$$;
