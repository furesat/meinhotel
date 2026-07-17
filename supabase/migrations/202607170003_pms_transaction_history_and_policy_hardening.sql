-- Hardening follow-up for the authenticated PMS reservation transaction layer
-- (builds on 202607170002, which must NOT be edited). Three fixes:
--
--   1) Guest-card dates now follow reservation/stay date changes ATOMICALLY, but
--      only for DRAFT cards. A date (or room-clear) change that would invalidate
--      a COMPLETED or VERIFIED registration card is REJECTED with a typed
--      `registration_locked` result and the whole mutation rolls back. We prefer
--      rejecting the incompatible change (no silent rewrite of legal history)
--      until an explicit amendment/versioning model exists.
--
--   2) Clearing / replacing a room no longer cascade-deletes registration
--      history. pms_rebuild_reservation_stay now ARCHIVES a physical stay that
--      carries pre-arrival DRAFT cards (status='archived', non-blocking) and
--      soft-removes its occupants; it only HARD-DELETES a stay that carries no
--      cards at all. A clear that would destroy a COMPLETED/VERIFIED card is
--      rejected. A later reassignment creates a fresh active stay (or reactivates
--      the EXACT same room+dates stay) and never accidentally reuses an archived
--      historical stay for a different placement.
--
--   3) Business-policy flags (require_inspection, catch_duplicate, dup_*,
--      cancel_reason_required, has_active_cancel_reasons, auto_dirty_on_checkout,
--      room_status_after_cancel) are hotel policy — NOT user input. They are
--      removed from the externally callable RPC signatures and derived inside the
--      transaction from the hotel's persisted settings + active definitions via a
--      single centralized helper `pms_get_reservation_policy`. The old flag-taking
--      signatures are dropped; the hardened signatures are granted only to
--      `authenticated` (revoked from public / anon / service_role); internal
--      helpers stay callable by nobody directly.
--
-- HISTORY POLICY (authoritative):
--   * guest_cards: a card in COMPLETED or VERIFIED state is immutable legal
--     history — never hard-deleted, never silently re-dated. A change that would
--     invalidate it (date change, or clearing its room) is rejected
--     (registration_locked) and the transaction rolls back.
--   * DRAFT cards are pre-arrival, mutable: they follow date changes and are
--     preserved (archived, not cascade-deleted) when their room is cleared.
--   * room_stays are "active" (count for availability + the reserved/in_house
--     exclusion constraint) only when status ∈ {reserved, in_house}. Statuses
--     {departed, cancelled, no_show, archived} are historical / non-blocking.
--   * A floating reservation (room_id null) has NO active physical stay; an
--     archived stay may remain for audit but never blocks a room.
--
-- Idempotent: safe to re-run (guarded constraint swap, create-or-replace,
-- drop-if-exists on the re-signed RPCs, guarded grants).
--
-- New error token / SQLSTATE:
--   pms_registration_locked   PT425   change blocked by immutable registration.

-- ── 1) Allow the non-blocking 'archived' room-stay status ────────────────────
alter table public.room_stays drop constraint if exists room_stays_status_check;
alter table public.room_stays
  add constraint room_stays_status_check
  check (status in ('reserved','in_house','departed','cancelled','no_show','archived'));

-- ── 2) Centralized hotel-policy reader. The ONLY place that knows the settings
--       JSON paths + defaults (mirrors lib/front-office/reservation-defaults.ts,
--       lib/guests/duplicates.ts and the top-level operational settings). Reads
--       the hotel's persisted settings + active reasons INSIDE the transaction so
--       a client can never weaken enforcement by passing flags.
create or replace function public.pms_get_reservation_policy(p_hotel_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  s jsonb;
  v_room_after text;
begin
  select coalesce(settings, '{}'::jsonb) into s from public.hotels where id = p_hotel_id;
  if s is null then s := '{}'::jsonb; end if;

  -- resRoomStatusAfterCancel ∈ {dirty,clean,inspected,keep}, default keep.
  v_room_after := coalesce(s #>> '{hotelDefinition,reservationOther,resRoomStatusAfterCancel}', 'keep');
  if v_room_after not in ('dirty','clean','inspected','keep') then v_room_after := 'keep'; end if;

  return jsonb_build_object(
    -- top-level operational settings
    'require_inspection', (coalesce(s #>> '{require_inspection_before_sellable}', 'false') = 'true'),
    'auto_dirty_on_checkout', (coalesce(s #>> '{auto_dirty_on_checkout}', 'true') <> 'false'),
    -- Settings → Reservation → Other rules
    'catch_duplicate', (coalesce(s #>> '{hotelDefinition,reservationOther,resCatchDuplicate}', 'false') = 'true'),
    'cancel_reason_required', (coalesce(s #>> '{hotelDefinition,reservationOther,resDefaultCancelReasonRequired}', 'false') = 'true'),
    'room_status_after_cancel', v_room_after,
    -- Settings → Guest (duplicate control)
    'dup_email', (coalesce(s #>> '{hotelDefinition,guest,gDupEmail}', 'false') = 'true'),
    'dup_phone', (coalesce(s #>> '{hotelDefinition,guest,gDupPhone}', 'false') = 'true'),
    'dup_passport', (coalesce(s #>> '{hotelDefinition,guest,gDupPassport}', 'false') = 'true'),
    -- Active cancellation-typed reasons exist to pick from.
    'has_active_cancel_reasons', exists (
      select 1 from public.reasons r
      where r.hotel_id = p_hotel_id and r.is_active
        and r.reason_type in ('cancellation','no_show','other')
    )
  );
end;
$$;

-- ── 3) CORE reconciler — history-safe rewrite. Same invariants as 202607170002
--       plus the archive / registration-lock / DRAFT-card-date policy above.
create or replace function public.pms_rebuild_reservation_stay(
  p_hotel_id uuid,
  p_reservation_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
  v_active uuid;
  v_active_room uuid;
  v_active_ci date;
  v_active_co date;
  v_rs_status text;
  v_occ_status text;
  v_has_locked boolean;
  v_has_draft boolean;
begin
  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;

  v_rs_status := case res.status
    when 'checked_in' then 'in_house'
    when 'checked_out' then 'departed'
    when 'cancelled' then 'cancelled'
    when 'no_show' then 'no_show'
    else 'reserved' end;
  v_occ_status := case res.status
    when 'checked_in' then 'IN_HOUSE'
    when 'checked_out' then 'DEPARTED'
    when 'no_show' then 'NO_SHOW'
    else 'EXPECTED' end;

  -- The single ACTIVE physical stay (archived/historical rows are ignored).
  select id, room_id, check_in, check_out
    into v_active, v_active_room, v_active_ci, v_active_co
  from public.room_stays
  where reservation_id = res.id and hotel_id = p_hotel_id
    and status in ('reserved', 'in_house')
  order by sort_order, created_at
  limit 1;

  -- ── FLOATING: a reservation with no room keeps no ACTIVE physical stay. ──
  if res.room_id is null then
    if v_active is not null then
      select exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status in ('COMPLETED', 'VERIFIED')
      ) into v_has_locked;
      if v_has_locked then
        -- Clearing would destroy immutable registration history → reject.
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'clear_room';
      end if;
      select exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status = 'DRAFT'
      ) into v_has_draft;
      if v_has_draft then
        -- Pre-arrival registration exists → archive (non-blocking), soft-remove
        -- occupants, keep the DRAFT cards for audit. NEVER cascade-delete.
        update public.stay_guests set occupant_status = 'REMOVED'
        where room_stay_id = v_active and occupant_status <> 'REMOVED';
        update public.room_stays set status = 'archived' where id = v_active;
      else
        -- Nothing to preserve → safe to hard-delete (cascade removes occupants).
        delete from public.room_stays where id = v_active;
      end if;
    end if;
    return;
  end if;

  -- ── ASSIGNED: ensure exactly one active default stay for this room/dates. ──
  if v_active is null then
    -- Reactivate ONLY an exact-same room+dates historical stay (the same
    -- physical placement returning); otherwise create a fresh active stay. Never
    -- reuse an archived stay for a different placement.
    select id into v_active from public.room_stays
    where reservation_id = res.id and hotel_id = p_hotel_id
      and room_id = res.room_id and check_in = res.check_in and check_out = res.check_out
      and status not in ('reserved', 'in_house')
    limit 1;
    if v_active is not null then
      update public.room_stays set status = v_rs_status where id = v_active;
    else
      insert into public.room_stays (hotel_id, reservation_id, room_id, check_in, check_out, status)
      values (p_hotel_id, res.id, res.room_id, res.check_in, res.check_out, v_rs_status)
      returning id into v_active;
    end if;
  else
    -- A date change that would invalidate a COMPLETED/VERIFIED card is rejected
    -- (a room move that keeps the dates does not invalidate the card).
    if (v_active_ci <> res.check_in or v_active_co <> res.check_out) then
      if exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active
          and gc.completion_status in ('COMPLETED', 'VERIFIED')
          and (gc.arrival_date <> res.check_in or gc.departure_date <> res.check_out)
      ) then
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'dates';
      end if;
    end if;
    update public.room_stays
    set room_id = res.room_id, check_in = res.check_in, check_out = res.check_out, status = v_rs_status
    where id = v_active;
  end if;

  -- Demote/remove any active PRIMARY that is no longer the reservation primary,
  -- BEFORE setting the new one, so the one-active-primary index never trips.
  update public.stay_guests sg
  set role = case when exists (
                    select 1 from public.reservation_guests rg
                    where rg.reservation_id = res.id and rg.guest_id = sg.guest_id)
                  then 'ACCOMPANYING' else 'PRIMARY' end,
      occupant_status = case when exists (
                    select 1 from public.reservation_guests rg
                    where rg.reservation_id = res.id and rg.guest_id = sg.guest_id)
                  then v_occ_status else 'REMOVED' end
  where sg.room_stay_id = v_active
    and sg.role = 'PRIMARY'
    and sg.occupant_status <> 'REMOVED'
    and sg.guest_id <> res.primary_guest_id;

  -- Ensure the reservation primary is the single active PRIMARY occupant.
  if exists (
    select 1 from public.stay_guests
    where room_stay_id = v_active and guest_id = res.primary_guest_id and occupant_status <> 'REMOVED'
  ) then
    update public.stay_guests
    set role = 'PRIMARY', is_payer = true, occupant_status = v_occ_status,
        arrival_date = res.check_in, departure_date = res.check_out
    where room_stay_id = v_active and guest_id = res.primary_guest_id and occupant_status <> 'REMOVED';
  else
    insert into public.stay_guests (
      hotel_id, reservation_id, room_stay_id, guest_id, role, occupant_status,
      arrival_date, departure_date, folio_window, is_payer
    ) values (
      p_hotel_id, res.id, v_active, res.primary_guest_id, 'PRIMARY', v_occ_status,
      res.check_in, res.check_out, 'main', true
    );
  end if;

  -- The primary guest is never also an additional guest.
  delete from public.reservation_guests
  where reservation_id = res.id and guest_id = res.primary_guest_id;

  -- Every additional guest gets one active accompanying occupant.
  insert into public.stay_guests (
    hotel_id, reservation_id, room_stay_id, guest_id, role, occupant_status,
    arrival_date, departure_date, folio_window
  )
  select p_hotel_id, res.id, v_active, rg.guest_id, 'ACCOMPANYING', v_occ_status,
         res.check_in, res.check_out, 'main'
  from public.reservation_guests rg
  where rg.reservation_id = res.id
    and not exists (
      select 1 from public.stay_guests sg
      where sg.room_stay_id = v_active and sg.guest_id = rg.guest_id and sg.occupant_status <> 'REMOVED'
    );

  -- Align every active occupant's dates + status to the reservation.
  update public.stay_guests
  set arrival_date = res.check_in, departure_date = res.check_out, occupant_status = v_occ_status
  where room_stay_id = v_active and occupant_status <> 'REMOVED';

  -- DRAFT guest cards follow the reservation/stay dates atomically. (Locked
  -- cards were already validated above and are left untouched.)
  update public.guest_cards
  set arrival_date = res.check_in, departure_date = res.check_out
  where room_stay_id = v_active and completion_status = 'DRAFT'
    and (arrival_date <> res.check_in or departure_date <> res.check_out);
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Re-signed public RPCs: drop the old flag-taking signatures, create the
-- hardened ones that DERIVE policy from pms_get_reservation_policy(hotel).
-- ═════════════════════════════════════════════════════════════════════════════
drop function if exists public.create_pms_reservation(
  uuid, uuid, text, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb, boolean, boolean, boolean, boolean, boolean);
drop function if exists public.update_pms_reservation(
  uuid, uuid, uuid, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, boolean, boolean, boolean, boolean, boolean);
drop function if exists public.set_pms_reservation_placement(
  uuid, uuid, uuid, date, date, boolean, boolean);
drop function if exists public.transition_pms_reservation(
  uuid, uuid, text, uuid, text, boolean, boolean, boolean, boolean, text);

-- 1) Create a reservation (full form AND reception quick form use this).
create or replace function public.create_pms_reservation(
  p_hotel_id uuid,
  p_room_id uuid,
  p_status text,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_children integer,
  p_notes text,
  p_reservation_type text,
  p_board_type_id uuid,
  p_rate_type_id uuid,
  p_agency_id uuid,
  p_market_id uuid,
  p_segment_id uuid,
  p_source_id uuid,
  p_rate_plan_id uuid,
  p_primary_guest_id uuid,
  p_guest jsonb,
  p_additional_guests jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pol jsonb;
  v_primary uuid;
  v_res uuid;
  v_blocking boolean;
  elem jsonb;
  g_id uuid;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
  pol := public.pms_get_reservation_policy(p_hotel_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'rooms', p_room_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'board_types', p_board_type_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'rate_types', p_rate_type_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'agencies', p_agency_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'markets', p_market_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'segments', p_segment_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'source_codes', p_source_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'rate_plans', p_rate_plan_id);

  v_primary := public.pms_find_or_create_guest(
    p_hotel_id, p_primary_guest_id, coalesce(p_guest, '{}'::jsonb),
    (pol->>'dup_email')::boolean, (pol->>'dup_phone')::boolean, (pol->>'dup_passport')::boolean
  );

  if (pol->>'catch_duplicate')::boolean and exists (
    select 1 from public.reservations res
    where res.hotel_id = p_hotel_id
      and res.primary_guest_id = v_primary
      and res.status in ('inquiry', 'confirmed', 'checked_in')
      and res.check_in < p_check_out and res.check_out > p_check_in
  ) then
    raise exception 'pms_duplicate_reservation' using errcode = 'PT423';
  end if;

  v_blocking := coalesce(p_status, 'confirmed') in ('confirmed', 'checked_in');
  if p_room_id is not null and v_blocking then
    perform public.pms_assert_room_sellable(p_hotel_id, p_room_id, (pol->>'require_inspection')::boolean);
    if public.pms_room_has_conflict(p_hotel_id, p_room_id, p_check_in, p_check_out, null) then
      raise exception 'pms_room_unavailable' using errcode = 'PT410';
    end if;
  end if;

  insert into public.reservations (
    hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children,
    notes, reservation_type, board_type_id, rate_type_id, agency_id,
    market_id, segment_id, source_id, rate_plan_id
  ) values (
    p_hotel_id, p_room_id, v_primary, coalesce(p_status, 'confirmed'), p_check_in, p_check_out,
    coalesce(p_adults, 1), coalesce(p_children, 0), p_notes, coalesce(p_reservation_type, 'overnight'),
    p_board_type_id, p_rate_type_id, p_agency_id, p_market_id, p_segment_id, p_source_id, p_rate_plan_id
  )
  returning id into v_res;

  if p_additional_guests is not null and jsonb_typeof(p_additional_guests) = 'array' then
    for elem in select * from jsonb_array_elements(p_additional_guests) loop
      g_id := public.pms_find_or_create_guest(
        p_hotel_id, nullif(elem->>'guest_id', '')::uuid, elem, false, false, false);
      if g_id <> v_primary then
        insert into public.reservation_guests (hotel_id, reservation_id, guest_id)
        values (p_hotel_id, v_res, g_id)
        on conflict (reservation_id, guest_id) do nothing;
      end if;
    end loop;
  end if;

  perform public.pms_rebuild_reservation_stay(p_hotel_id, v_res);
  return jsonb_build_object('reservation_id', v_res, 'primary_guest_id', v_primary);
end;
$$;

-- 2) Update reservation details.
create or replace function public.update_pms_reservation(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_room_id uuid,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_children integer,
  p_notes text,
  p_reservation_type text,
  p_board_type_id uuid,
  p_rate_type_id uuid,
  p_agency_id uuid,
  p_market_id uuid,
  p_segment_id uuid,
  p_source_id uuid,
  p_rate_plan_id uuid,
  p_primary_guest_id uuid,
  p_guest jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pol jsonb;
  res record;
  v_primary uuid;
  v_blocking boolean;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
  pol := public.pms_get_reservation_policy(p_hotel_id);
  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;

  perform public.pms_assert_same_hotel(p_hotel_id, 'rooms', p_room_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'board_types', p_board_type_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'rate_types', p_rate_type_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'agencies', p_agency_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'markets', p_market_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'segments', p_segment_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'source_codes', p_source_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'rate_plans', p_rate_plan_id);

  if p_room_id is null and res.status in ('checked_in', 'checked_out') then
    raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'room_locked';
  end if;

  v_primary := public.pms_find_or_create_guest(
    p_hotel_id, p_primary_guest_id, coalesce(p_guest, '{}'::jsonb),
    (pol->>'dup_email')::boolean, (pol->>'dup_phone')::boolean, (pol->>'dup_passport')::boolean
  );

  if (pol->>'catch_duplicate')::boolean and exists (
    select 1 from public.reservations r2
    where r2.hotel_id = p_hotel_id
      and r2.primary_guest_id = v_primary
      and r2.id <> res.id
      and r2.status in ('inquiry', 'confirmed', 'checked_in')
      and r2.check_in < p_check_out and r2.check_out > p_check_in
  ) then
    raise exception 'pms_duplicate_reservation' using errcode = 'PT423';
  end if;

  v_blocking := res.status in ('confirmed', 'checked_in');
  if p_room_id is not null and v_blocking then
    perform public.pms_assert_room_sellable(p_hotel_id, p_room_id, (pol->>'require_inspection')::boolean);
    if public.pms_room_has_conflict(p_hotel_id, p_room_id, p_check_in, p_check_out, res.id) then
      raise exception 'pms_room_unavailable' using errcode = 'PT410';
    end if;
  end if;

  update public.reservations set
    room_id = p_room_id,
    primary_guest_id = v_primary,
    check_in = p_check_in,
    check_out = p_check_out,
    adults = coalesce(p_adults, 1),
    children = coalesce(p_children, 0),
    notes = p_notes,
    reservation_type = coalesce(p_reservation_type, 'overnight'),
    board_type_id = p_board_type_id,
    rate_type_id = p_rate_type_id,
    agency_id = p_agency_id,
    market_id = p_market_id,
    segment_id = p_segment_id,
    source_id = p_source_id,
    rate_plan_id = p_rate_plan_id
  where id = res.id and hotel_id = p_hotel_id;

  perform public.pms_rebuild_reservation_stay(p_hotel_id, res.id);
  return jsonb_build_object('reservation_id', res.id, 'primary_guest_id', v_primary);
end;
$$;

-- 3) Placement: assign / auto-assign / clear / move.
create or replace function public.set_pms_reservation_placement(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_room_id uuid,
  p_check_in date,
  p_check_out date,
  p_auto boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pol jsonb;
  res record;
  v_check_in date;
  v_check_out date;
  v_room uuid;
  v_blocking boolean;
  v_require_inspection boolean;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
  pol := public.pms_get_reservation_policy(p_hotel_id);
  v_require_inspection := (pol->>'require_inspection')::boolean;
  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;

  v_check_in := coalesce(p_check_in, res.check_in);
  v_check_out := coalesce(p_check_out, res.check_out);
  if v_check_out <= v_check_in then
    raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'dates';
  end if;
  v_blocking := res.status in ('confirmed', 'checked_in');

  if p_auto is true then
    select r.id into v_room
    from public.rooms r
    where r.hotel_id = p_hotel_id
      and r.is_active
      and coalesce(r.housekeeping_status, '') <> 'out_of_order'
      and (v_require_inspection is not true or r.housekeeping_status = 'inspected')
      and not public.pms_room_has_conflict(p_hotel_id, r.id, v_check_in, v_check_out, res.id)
    order by r.number
    for update of r skip locked
    limit 1;
    if v_room is null then
      raise exception 'pms_room_unavailable' using errcode = 'PT410';
    end if;
  elsif p_room_id is null then
    if res.status in ('checked_in', 'checked_out') then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'room_locked';
    end if;
    update public.reservations set room_id = null, check_in = v_check_in, check_out = v_check_out
    where id = res.id and hotel_id = p_hotel_id;
    perform public.pms_rebuild_reservation_stay(p_hotel_id, res.id);
    return jsonb_build_object('reservation_id', res.id, 'room_id', null);
  else
    v_room := p_room_id;
  end if;

  perform public.pms_assert_same_hotel(p_hotel_id, 'rooms', v_room);
  if v_blocking then
    perform public.pms_assert_room_sellable(p_hotel_id, v_room, v_require_inspection);
    if public.pms_room_has_conflict(p_hotel_id, v_room, v_check_in, v_check_out, res.id) then
      raise exception 'pms_room_unavailable' using errcode = 'PT410';
    end if;
  end if;

  update public.reservations set room_id = v_room, check_in = v_check_in, check_out = v_check_out
  where id = res.id and hotel_id = p_hotel_id;
  perform public.pms_rebuild_reservation_stay(p_hotel_id, res.id);
  return jsonb_build_object('reservation_id', res.id, 'room_id', v_room);
end;
$$;

-- 4) Status transition: check-in / check-out / cancel / no-show.
create or replace function public.transition_pms_reservation(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_target_status text,
  p_cancel_reason_id uuid,
  p_cancel_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pol jsonb;
  res record;
  v_allowed boolean;
  sg record;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
  pol := public.pms_get_reservation_policy(p_hotel_id);
  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;

  v_allowed := case res.status
    when 'inquiry' then p_target_status in ('confirmed', 'cancelled')
    when 'confirmed' then p_target_status in ('checked_in', 'cancelled', 'no_show')
    when 'checked_in' then p_target_status = 'checked_out'
    else false end;
  if not v_allowed then
    raise exception 'pms_invalid_transition' using errcode = 'PT409';
  end if;

  if p_target_status in ('confirmed', 'checked_in') then
    if p_target_status = 'checked_in' and res.room_id is null then
      raise exception 'pms_room_required' using errcode = 'PT412';
    end if;
    if res.room_id is not null then
      perform public.pms_assert_room_sellable(p_hotel_id, res.room_id, (pol->>'require_inspection')::boolean);
      if public.pms_room_has_conflict(p_hotel_id, res.room_id, res.check_in, res.check_out, res.id) then
        raise exception 'pms_room_unavailable' using errcode = 'PT410';
      end if;
    end if;
  end if;

  if p_target_status in ('cancelled', 'no_show') then
    if p_cancel_reason_id is not null then
      perform public.pms_assert_same_hotel(p_hotel_id, 'reasons', p_cancel_reason_id);
    elsif p_target_status = 'cancelled'
          and (pol->>'cancel_reason_required')::boolean
          and (pol->>'has_active_cancel_reasons')::boolean then
      raise exception 'pms_cancel_reason_required' using errcode = 'PT424';
    end if;
  end if;

  update public.reservations set
    status = p_target_status,
    checked_in_at = case when p_target_status = 'checked_in' then now() else checked_in_at end,
    checked_out_at = case when p_target_status = 'checked_out' then now() else checked_out_at end,
    cancelled_at = case when p_target_status in ('cancelled', 'no_show') then now() else cancelled_at end,
    cancellation_reason_id = case when p_target_status in ('cancelled', 'no_show') then p_cancel_reason_id else cancellation_reason_id end,
    cancellation_note = case when p_target_status in ('cancelled', 'no_show') then nullif(btrim(coalesce(p_cancel_note, '')), '') else cancellation_note end
  where id = res.id and hotel_id = p_hotel_id;

  perform public.pms_rebuild_reservation_stay(p_hotel_id, res.id);

  if p_target_status = 'checked_in' then
    if not exists (
      select 1 from public.stay_guests
      where reservation_id = res.id and role = 'PRIMARY' and occupant_status <> 'REMOVED'
    ) then
      raise exception 'pms_not_found' using errcode = 'PT404', detail = 'primary_occupant';
    end if;
    for sg in
      select id from public.stay_guests
      where reservation_id = res.id and occupant_status <> 'REMOVED'
    loop
      perform public.pms_ensure_guest_card(sg.id);
    end loop;
  end if;

  if p_target_status = 'cancelled' and res.room_id is not null
     and (pol->>'room_status_after_cancel') <> 'keep' then
    update public.rooms set housekeeping_status = (pol->>'room_status_after_cancel')
    where id = res.room_id and hotel_id = p_hotel_id;
  end if;

  if p_target_status = 'checked_out' and res.room_id is not null
     and (pol->>'auto_dirty_on_checkout')::boolean is true then
    update public.rooms set housekeeping_status = 'dirty'
    where id = res.room_id and hotel_id = p_hotel_id;
  end if;

  return jsonb_build_object('reservation_id', res.id, 'status', p_target_status);
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Privilege matrix (authoritative). Internal helpers: callable by NOBODY
-- directly (only the SECURITY DEFINER RPCs invoke them as the owner). Public
-- RPCs: authenticated only — revoked from public, anon and service_role.
-- ═════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  fn text;
  role_name text;
  internal text[] := ARRAY[
    'public.pms_require_hotel_member(uuid)',
    'public.pms_assert_same_hotel(uuid, text, uuid)',
    'public.pms_assert_room_sellable(uuid, uuid, boolean)',
    'public.pms_room_has_conflict(uuid, uuid, date, date, uuid)',
    'public.pms_missing_guest_card_fields(text, integer, text, text, date, text, text, text, date, date)',
    'public.pms_ensure_guest_card(uuid)',
    'public.pms_find_or_create_guest(uuid, uuid, jsonb, boolean, boolean, boolean)',
    'public.pms_rebuild_reservation_stay(uuid, uuid)',
    'public.pms_get_reservation_policy(uuid)'
  ];
  public_rpc text[] := ARRAY[
    'public.create_pms_reservation(uuid, uuid, text, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb)',
    'public.update_pms_reservation(uuid, uuid, uuid, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb)',
    'public.set_pms_reservation_placement(uuid, uuid, uuid, date, date, boolean)',
    'public.transition_pms_reservation(uuid, uuid, text, uuid, text)',
    'public.add_pms_reservation_guest(uuid, uuid, uuid)',
    'public.remove_pms_reservation_guest(uuid, uuid, uuid)'
  ];
BEGIN
  -- Internal helpers: strip execute from PUBLIC and every named app role.
  FOREACH fn IN ARRAY internal LOOP
    EXECUTE format('revoke all on function %s from public', fn);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('revoke all on function %s from %I', fn, role_name);
      END IF;
    END LOOP;
  END LOOP;
  -- Public RPCs: authenticated only.
  FOREACH fn IN ARRAY public_rpc LOOP
    EXECUTE format('revoke all on function %s from public', fn);
    FOREACH role_name IN ARRAY ARRAY['anon', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('revoke all on function %s from %I', fn, role_name);
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('grant execute on function %s to authenticated', fn);
    END IF;
  END LOOP;
END $$;
