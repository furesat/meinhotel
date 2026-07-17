-- Booking Engine inventory + tenant-safe atomic public booking.
--
-- Fixes two problems in the PUBLIC booking flow:
--   1. Public bookings were created floating (no room_id) and therefore reduced
--      NO availability — the room type could be oversold indefinitely.
--   2. The booking was inserted in two non-atomic steps (search → insert), so
--      two concurrent guests could both buy the last unit.
--
-- What this migration adds:
--   * reservations.room_type_id — the inventory unit a reservation allocates,
--     with a SAME-HOTEL composite FK (tenant safety) and a backfill.
--   * a trigger that keeps room_type_id in sync with an assigned room's
--     category, so counting a reservation once is guaranteed centrally.
--   * public.create_public_booking(...) — a SECURITY DEFINER function that
--     takes a transaction advisory lock, rechecks availability, find-or-creates
--     the guest and inserts the reservation in ONE transaction (no overbooking,
--     no orphan guests).
--
-- Idempotent and PG-version-safe (guards around every constraint / FK).

-- ── 1) room_types needs a unique (hotel_id, id) so a composite FK can target it.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'room_types_hotel_id_id_key'
      AND conrelid = 'public.room_types'::regclass
  ) THEN
    ALTER TABLE public.room_types ADD CONSTRAINT room_types_hotel_id_id_key UNIQUE (hotel_id, id);
  END IF;
END $$;

-- ── 2) The inventory-allocation column (nullable — a reservation may be
--       floating, but it still consumes one unit of this room type).
alter table public.reservations
  add column if not exists room_type_id uuid;

-- ── 3) Same-hotel composite FK: a reservation can only allocate a room type of
--       its OWN hotel. NO ACTION (default) so deleting an in-use room type is
--       blocked rather than silently nulling allocations — and avoids the
--       Postgres-15-only "SET NULL (col)" syntax.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reservations_room_type_same_hotel_fk'
      AND conrelid = 'public.reservations'::regclass
  ) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_room_type_same_hotel_fk
      FOREIGN KEY (hotel_id, room_type_id) REFERENCES public.room_types (hotel_id, id);
  END IF;
END $$;

create index if not exists reservations_room_type_id_idx on public.reservations(room_type_id);
create index if not exists reservations_hotel_room_type_dates_idx
  on public.reservations(hotel_id, room_type_id, check_in, check_out);

-- ── 4) Backfill existing reservations from their assigned room's category:
--       reservations.room_id → rooms.category_id → room_categories.room_type_id.
update public.reservations res
set room_type_id = rc.room_type_id
from public.rooms r
join public.room_categories rc on rc.id = r.category_id
where res.room_id = r.id
  and res.room_type_id is null
  and rc.room_type_id is not null;

-- ── 5) Keep room_type_id in sync with an assigned room's category — ONE place,
--       used by every server action (create / update / assign / auto-assign).
--         * room assigned      → allocation follows that room's room type
--         * room cleared (null) → keep the current allocation (stay floating)
--       This makes "never counted twice" structural: availability counts an
--       assigned reservation by its room's category and a floating one by
--       room_type_id, and this trigger guarantees the two stay consistent.
create or replace function public.sync_reservation_room_type()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.room_id is not null then
    select rc.room_type_id
      into NEW.room_type_id
    from public.rooms r
    join public.room_categories rc on rc.id = r.category_id
    where r.id = NEW.room_id;
  end if;
  -- room_id NULL: leave NEW.room_type_id untouched (floating allocation kept).
  return NEW;
end;
$$;

drop trigger if exists sync_reservation_room_type on public.reservations;
create trigger sync_reservation_room_type
before insert or update of room_id, room_type_id on public.reservations
for each row execute function public.sync_reservation_room_type();

-- ── 6) Atomic, tenant-safe public booking. Runs as the table owner (SECURITY
--       DEFINER) because the public flow uses the service-role client — but it
--       ONLY touches the hotel passed in and validates every reference against
--       that hotel. The advisory lock + in-transaction recheck make selling the
--       final unit twice impossible; guest + reservation share one transaction
--       so a failed booking never leaves an orphan guest.
create or replace function public.create_public_booking(
  p_hotel_id uuid,
  p_room_type_id uuid,
  p_rate_plan_id uuid,
  p_agency_id uuid,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_children integer,
  p_status text,
  p_board_type_id uuid,
  p_rate_type_id uuid,
  p_market_id uuid,
  p_segment_id uuid,
  p_source_id uuid,
  p_notes text,
  p_guest_first_name text,
  p_guest_last_name text,
  p_guest_email text,
  p_guest_phone text,
  p_guest_birth_date date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_guest_id uuid;
  v_reservation_id uuid;
  v_physical integer;
  v_max_occupied integer;
begin
  -- Tenant + validity: room type and rate plan must belong to THIS hotel.
  if not exists (
    select 1 from public.room_types
    where id = p_room_type_id and hotel_id = p_hotel_id and active
  ) then
    raise exception 'invalid_room_type' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.rate_plans
    where id = p_rate_plan_id and hotel_id = p_hotel_id and active
  ) then
    raise exception 'invalid_rate_plan' using errcode = '23514';
  end if;

  -- Serialize concurrent bookings for the same hotel + room type so the
  -- availability recheck below cannot race. Different room types never block.
  perform pg_advisory_xact_lock(
    hashtextextended(p_hotel_id::text || ':' || p_room_type_id::text, 0)
  );

  -- Physical, in-service rooms bridged to this room type.
  select count(*)
    into v_physical
  from public.rooms r
  join public.room_categories rc on rc.id = r.category_id
  where r.hotel_id = p_hotel_id
    and rc.room_type_id = p_room_type_id
    and coalesce(r.housekeeping_status, '') <> 'out_of_order';

  -- Peak blocking occupancy over the requested nights. A reservation counts
  -- once: via its assigned room's category, else via its room_type_id.
  select coalesce(max(occ), 0)
    into v_max_occupied
  from (
    select (
      select count(*)
      from public.reservations res
      where res.hotel_id = p_hotel_id
        and res.status in ('inquiry', 'confirmed', 'checked_in')
        and res.check_in <= gs::date
        and res.check_out > gs::date
        and (
          (res.room_id is not null and exists (
            select 1
            from public.rooms r
            join public.room_categories rc on rc.id = r.category_id
            where r.id = res.room_id and rc.room_type_id = p_room_type_id
          ))
          or (res.room_id is null and res.room_type_id = p_room_type_id)
        )
    ) as occ
    from generate_series(p_check_in::timestamp, (p_check_out - 1)::timestamp, interval '1 day') gs
  ) nights;

  if v_physical - v_max_occupied < 1 then
    raise exception 'booking_sold_out' using errcode = 'P0001';
  end if;

  -- Find-or-create the guest by e-mail (same hotel) inside this transaction.
  select id
    into v_guest_id
  from public.guests
  where hotel_id = p_hotel_id and lower(email) = lower(p_guest_email)
  limit 1;
  if v_guest_id is null then
    insert into public.guests (hotel_id, first_name, last_name, email, phone, date_of_birth)
    values (p_hotel_id, p_guest_first_name, p_guest_last_name, p_guest_email, p_guest_phone, p_guest_birth_date)
    returning id into v_guest_id;
  end if;

  -- Floating reservation that allocates one unit of the room type.
  insert into public.reservations (
    hotel_id, primary_guest_id, status, check_in, check_out, adults, children, notes,
    reservation_type, rate_plan_id, board_type_id, rate_type_id, agency_id,
    market_id, segment_id, source_id, room_type_id
  )
  values (
    p_hotel_id, v_guest_id, p_status, p_check_in, p_check_out, p_adults, p_children, p_notes,
    'overnight', p_rate_plan_id, p_board_type_id, p_rate_type_id, p_agency_id,
    p_market_id, p_segment_id, p_source_id, p_room_type_id
  )
  returning id into v_reservation_id;

  return v_reservation_id;
end;
$$;

-- Only the service-role (public booking) may call it — not anon/authenticated.
revoke all on function public.create_public_booking(
  uuid, uuid, uuid, uuid, date, date, integer, integer, text, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, date
) from public;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'grant execute on function public.create_public_booking('
      || 'uuid, uuid, uuid, uuid, date, date, integer, integer, text, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, date'
      || ') to service_role';
  END IF;
END $$;
