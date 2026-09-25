-- Booking engine: honour date-ranged out-of-order blocks in the atomic
-- availability recheck of create_public_booking.
--
-- 20260924130000_room_blocks.sql made the search (lib/booking/search.ts) and
-- the ARI feed subtract blocked rooms, but this RPC — the last line of defence
-- that runs under the per-room-type advisory lock — still counted every
-- physical room. Two simultaneous online bookings could therefore both pass
-- the recheck into a night where a blocked room was the only "free" one. The
-- function body is identical to 202607170001 except for the extra per-night
-- check after the original one. Signature, grants and behaviour for hotels
-- without blocks are unchanged.
--
-- Idempotent: create or replace.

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
  v_min_free integer;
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

  -- Date-ranged out-of-order blocks (room_blocks) take a room out of
  -- inventory on exactly the nights they cover. Evaluated per night, together
  -- with that night's occupancy, so a renovation in the middle of the stay is
  -- honoured. Skipped when the room_blocks migration is not applied yet.
  if to_regclass('public.room_blocks') is not null then
    execute $q$
      select coalesce(min(free), 1)
      from (
        select $1 - (
                 select count(distinct b.room_id)
                 from public.room_blocks b
                 join public.rooms r on r.id = b.room_id
                 join public.room_categories rc on rc.id = r.category_id
                 where b.hotel_id = $2
                   and b.released_at is null
                   and b.kind = 'out_of_order'
                   and rc.room_type_id = $3
                   and coalesce(r.housekeeping_status, '') <> 'out_of_order'
                   and b.start_date <= gs::date
                   and b.end_date > gs::date
               ) - (
                 select count(*)
                 from public.reservations res
                 where res.hotel_id = $2
                   and res.status in ('inquiry', 'confirmed', 'checked_in')
                   and res.check_in <= gs::date
                   and res.check_out > gs::date
                   and (
                     (res.room_id is not null and exists (
                       select 1
                       from public.rooms r2
                       join public.room_categories rc2 on rc2.id = r2.category_id
                       where r2.id = res.room_id and rc2.room_type_id = $3
                     ))
                     or (res.room_id is null and res.room_type_id = $3)
                   )
               ) as free
        from generate_series($4::timestamp, ($5 - 1)::timestamp, interval '1 day') gs
      ) nights
    $q$
    into v_min_free
    using v_physical, p_hotel_id, p_room_type_id, p_check_in, p_check_out;
    if v_min_free < 1 then
      raise exception 'booking_sold_out' using errcode = 'P0001';
    end if;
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
