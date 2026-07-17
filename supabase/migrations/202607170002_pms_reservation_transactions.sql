-- Atomic, tenant-safe transaction layer for the AUTHENTICATED PMS reservation
-- lifecycle. Every operation that touches the reservation aggregate
--   reservations + room_stays + reservation_guests + stay_guests + guest_cards
--   + the assigned room's housekeeping status
-- must run inside ONE PostgreSQL transaction so a dependent-write failure can
-- never leave those tables in contradictory states.
--
-- Design:
--   * SECURITY DEFINER functions (owner = table owner) so the server actions can
--     call ONE round-trip per operation and the whole aggregate is written in a
--     single transaction. Because DEFINER bypasses RLS for the owner, every
--     function EXPLICITLY validates that auth.uid() is a member of the affected
--     hotel and that every referenced id (room, guest, reason, definitions)
--     belongs to that same hotel — mirroring public.create_public_booking.
--   * Business logic is centralized in pms_rebuild_reservation_stay(...): given a
--     reservation row it reconciles the default room_stay, the single active
--     PRIMARY occupant, the accompanying occupants (from reservation_guests),
--     occupant dates and statuses — idempotently. Every RPC ends by calling it,
--     so the core invariant is enforced from one place.
--   * Failures are surfaced as stable machine tokens (RAISE MESSAGE) plus a
--     custom SQLSTATE, never as free-form text, so the TypeScript wrapper maps
--     outcomes without parsing human messages.
--   * The room_stays exclusion constraint (reserved/in_house) is the FINAL
--     double-booking guard; the in-transaction rechecks below only produce a
--     friendlier error before hitting it.
--
-- Idempotent: safe to re-run (create or replace + guarded grants).
-- NOT-null room_id was dropped in 202606200010; floating reservations keep no
-- physical room_stay (rebuild deletes them when room_id is null).

-- ─────────────────────────────────────────────────────────────────────────────
-- Error tokens (RAISE MESSAGE) and their custom SQLSTATEs. The wrapper matches
-- on the message token first, SQLSTATE second.
--   pms_forbidden                  PT401  caller is not a member of the hotel
--   pms_not_found                  PT404  reservation / row not found for hotel
--   pms_invalid_transition         PT409  status change not allowed / room locked
--   pms_room_required              PT412  check-in without an assigned room
--   pms_room_unavailable           PT410  overlapping stay for the room + dates
--   pms_room_not_sellable          PT411  inactive / out-of-order / not inspected
--   pms_duplicate_guest            PT422  guest duplicate control blocked insert
--   pms_duplicate_reservation      PT423  same guest, overlapping open stay
--   pms_cancel_reason_required     PT424  cancellation reason required by settings
--   pms_invalid_tenant_reference   PT403  a referenced id is not in the hotel
--   pms_guest_name_required        PT400  new guest without a name
-- (The built-in exclusion_violation 23P01 from the constraints is also treated
--  as room_unavailable by the wrapper.)
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Membership guard ─────────────────────────────────────────────────────────
create or replace function public.pms_require_hotel_member(p_hotel_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_hotel_id is null then
    raise exception 'pms_invalid_tenant_reference' using errcode = 'PT403';
  end if;
  if not exists (
    select 1 from public.hotel_members hm
    where hm.hotel_id = p_hotel_id and hm.user_id = auth.uid()
  ) then
    raise exception 'pms_forbidden' using errcode = 'PT401';
  end if;
end;
$$;

-- ── Reference tenancy guard ──────────────────────────────────────────────────
-- Raises pms_invalid_tenant_reference unless the id is null or belongs to the
-- hotel. p_table is a fixed whitelist — never client-controlled SQL.
create or replace function public.pms_assert_same_hotel(
  p_hotel_id uuid,
  p_table text,
  p_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ok boolean;
begin
  if p_id is null then return; end if;
  case p_table
    when 'rooms' then select exists(select 1 from public.rooms where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'guests' then select exists(select 1 from public.guests where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'board_types' then select exists(select 1 from public.board_types where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'rate_types' then select exists(select 1 from public.rate_types where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'agencies' then select exists(select 1 from public.agencies where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'rate_plans' then select exists(select 1 from public.rate_plans where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'markets' then select exists(select 1 from public.markets where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'segments' then select exists(select 1 from public.segments where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'source_codes' then select exists(select 1 from public.source_codes where id = p_id and hotel_id = p_hotel_id) into v_ok;
    when 'reasons' then select exists(select 1 from public.reasons where id = p_id and hotel_id = p_hotel_id) into v_ok;
    else v_ok := false;
  end case;
  if not v_ok then
    raise exception 'pms_invalid_tenant_reference' using errcode = 'PT403', detail = p_table;
  end if;
end;
$$;

-- ── Room sellability (active / out-of-order / inspection) ────────────────────
create or replace function public.pms_assert_room_sellable(
  p_hotel_id uuid,
  p_room_id uuid,
  p_require_inspection boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_active boolean;
  v_hk text;
begin
  select is_active, housekeeping_status into v_active, v_hk
  from public.rooms where id = p_room_id and hotel_id = p_hotel_id;
  if not found then
    raise exception 'pms_invalid_tenant_reference' using errcode = 'PT403', detail = 'rooms';
  end if;
  if v_active is false then
    raise exception 'pms_room_not_sellable' using errcode = 'PT411', detail = 'inactive';
  end if;
  if coalesce(v_hk, '') = 'out_of_order' then
    raise exception 'pms_room_not_sellable' using errcode = 'PT411', detail = 'out_of_order';
  end if;
  if p_require_inspection is true and coalesce(v_hk, '') <> 'inspected' then
    raise exception 'pms_room_not_sellable' using errcode = 'PT411', detail = 'inspection';
  end if;
end;
$$;

-- ── Overlap guard (mirrors the reserved/in_house room_stays exclusion) ───────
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
  );
$$;

-- ── Guest card required-field calculator (mirrors lib/guest-cards/status.ts) ──
create or replace function public.pms_missing_guest_card_fields(
  p_role text,
  p_age integer,
  p_first text,
  p_last text,
  p_birth date,
  p_nationality text,
  p_doc_type text,
  p_doc_number text,
  p_arrival date,
  p_departure date
)
returns jsonb
language plpgsql
immutable
as $$
declare
  v jsonb := '[]'::jsonb;
  v_child boolean := p_role in ('CHILD', 'INFANT', 'TEEN');
begin
  if coalesce(btrim(p_first), '') = '' then v := v || '"legal_first_name"'; end if;
  if coalesce(btrim(p_last), '') = '' then v := v || '"legal_last_name"'; end if;
  if v_child then
    if p_birth is null and p_age is null then v := v || '"birth_date_or_age_at_checkin"'; end if;
  else
    if p_birth is null then v := v || '"birth_date"'; end if;
    if coalesce(btrim(p_nationality), '') = '' then v := v || '"nationality"'; end if;
    if coalesce(btrim(p_doc_type), '') = '' then v := v || '"document_type"'; end if;
    if coalesce(btrim(p_doc_number), '') = '' then v := v || '"document_number"'; end if;
  end if;
  if p_arrival is null then v := v || '"arrival_date"'; end if;
  if p_departure is null then v := v || '"departure_date"'; end if;
  return v;
end;
$$;

-- ── Create ONE guest card for a stay guest if it has none (never duplicates,
--    never overwrites an existing card, so COMPLETED/VERIFIED history survives).
create or replace function public.pms_ensure_guest_card(p_stay_guest_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  sg record;
  g record;
begin
  if exists (select 1 from public.guest_cards where stay_guest_id = p_stay_guest_id) then
    return; -- preserve any existing card (draft, completed or verified)
  end if;
  select * into sg from public.stay_guests where id = p_stay_guest_id;
  if not found then return; end if;
  select * into g from public.guests where id = sg.guest_id;
  insert into public.guest_cards (
    hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id,
    legal_first_name, legal_last_name, birth_date, nationality, document_type,
    document_number, address_line, city, zip, country, arrival_date, departure_date,
    marketing_consent, missing_required_fields
  ) values (
    sg.hotel_id, sg.reservation_id, sg.room_stay_id, sg.id, sg.guest_id,
    g.first_name, g.last_name, g.date_of_birth, g.nationality, g.document_type,
    g.document_number, g.address_line, g.city, g.zip, g.country, sg.arrival_date, sg.departure_date,
    coalesce(g.marketing_consent, false),
    public.pms_missing_guest_card_fields(sg.role, sg.age_at_checkin, g.first_name, g.last_name,
      g.date_of_birth, g.nationality, g.document_type, g.document_number, sg.arrival_date, sg.departure_date)
  )
  on conflict (stay_guest_id) do nothing;
end;
$$;

-- ── Find-or-create a guest inside the transaction ────────────────────────────
-- Either returns the validated existing id, or matches by name, or (with
-- duplicate control) inserts a new guest. NEVER creates a guest before the
-- reservation transaction — this runs inside it.
create or replace function public.pms_find_or_create_guest(
  p_hotel_id uuid,
  p_existing_id uuid,
  p_guest jsonb,
  p_dup_email boolean,
  p_dup_phone boolean,
  p_dup_passport boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_first text := btrim(coalesce(p_guest->>'first_name', ''));
  v_last text := btrim(coalesce(p_guest->>'last_name', ''));
  v_email text := nullif(btrim(coalesce(p_guest->>'email', '')), '');
  v_phone text := nullif(btrim(coalesce(p_guest->>'phone', '')), '');
  v_docnum text := nullif(btrim(coalesce(p_guest->>'document_number', '')), '');
begin
  if p_existing_id is not null then
    perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_existing_id);
    return p_existing_id;
  end if;
  if v_first = '' and v_last = '' then
    raise exception 'pms_guest_name_required' using errcode = 'PT400';
  end if;
  -- Reuse an existing guest with the same first/last (matches the app's
  -- ilike-exact reuse) so a name-only entry does not spawn duplicates.
  select id into v_id from public.guests
  where hotel_id = p_hotel_id
    and lower(first_name) = lower(coalesce(nullif(v_first, ''), 'Guest'))
    and lower(coalesce(last_name, '')) = lower(v_last)
  limit 1;
  if v_id is not null then return v_id; end if;
  -- Duplicate control (Settings → Guest).
  if p_dup_email and v_email is not null
     and exists (select 1 from public.guests where hotel_id = p_hotel_id and lower(email) = lower(v_email)) then
    raise exception 'pms_duplicate_guest' using errcode = 'PT422', detail = 'email';
  end if;
  if p_dup_phone and v_phone is not null
     and exists (select 1 from public.guests where hotel_id = p_hotel_id and lower(phone) = lower(v_phone)) then
    raise exception 'pms_duplicate_guest' using errcode = 'PT422', detail = 'phone';
  end if;
  if p_dup_passport and v_docnum is not null
     and exists (select 1 from public.guests where hotel_id = p_hotel_id and lower(document_number) = lower(v_docnum)) then
    raise exception 'pms_duplicate_guest' using errcode = 'PT422', detail = 'document_number';
  end if;
  insert into public.guests (
    hotel_id, first_name, last_name, email, phone, date_of_birth, nationality,
    gender, document_type, document_number
  ) values (
    p_hotel_id,
    coalesce(nullif(v_first, ''), 'Guest'),
    v_last,
    v_email, v_phone,
    nullif(btrim(coalesce(p_guest->>'date_of_birth', '')), '')::date,
    nullif(btrim(coalesce(p_guest->>'nationality', '')), ''),
    nullif(btrim(coalesce(p_guest->>'gender', '')), ''),
    case when v_docnum is not null then coalesce(nullif(btrim(coalesce(p_guest->>'document_type', '')), ''), 'id_card') else nullif(btrim(coalesce(p_guest->>'document_type', '')), '') end,
    v_docnum
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- ── CORE: reconcile the whole aggregate from the reservation row ─────────────
-- Idempotent. Enforces every invariant:
--   * floating reservation (room_id null) → no physical room_stay
--   * assigned reservation → exactly one default room_stay (room + dates + status)
--   * exactly one active PRIMARY occupant == reservations.primary_guest_id
--   * previous primary demoted to ACCOMPANYING (if still an additional guest)
--     or REMOVED, before the new primary is set (never two active PRIMARY)
--   * every reservation_guests guest has one active accompanying occupant
--   * active occupant dates + statuses follow the reservation
-- Manually-added occupants (room-occupants.ts) that are not in reservation_guests
-- are left untouched here; only remove_pms_reservation_guest removes occupants.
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
  v_room_stay uuid;
  v_rs_status text;
  v_occ_status text;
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

  -- Floating: no physical stay. Cascade removes stay_guests + guest_cards.
  if res.room_id is null then
    delete from public.room_stays where reservation_id = res.id and hotel_id = p_hotel_id;
    return;
  end if;

  -- Default room stay (earliest). Create or realign to the reservation.
  select id into v_room_stay from public.room_stays
  where reservation_id = res.id and hotel_id = p_hotel_id
  order by sort_order, created_at
  limit 1;
  if v_room_stay is null then
    insert into public.room_stays (hotel_id, reservation_id, room_id, check_in, check_out, status)
    values (p_hotel_id, res.id, res.room_id, res.check_in, res.check_out, v_rs_status)
    returning id into v_room_stay;
  else
    update public.room_stays
    set room_id = res.room_id, check_in = res.check_in, check_out = res.check_out, status = v_rs_status
    where id = v_room_stay;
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
  where sg.room_stay_id = v_room_stay
    and sg.role = 'PRIMARY'
    and sg.occupant_status <> 'REMOVED'
    and sg.guest_id <> res.primary_guest_id;

  -- Ensure the reservation primary is the single active PRIMARY occupant.
  if exists (
    select 1 from public.stay_guests
    where room_stay_id = v_room_stay and guest_id = res.primary_guest_id and occupant_status <> 'REMOVED'
  ) then
    update public.stay_guests
    set role = 'PRIMARY', is_payer = true, occupant_status = v_occ_status,
        arrival_date = res.check_in, departure_date = res.check_out
    where room_stay_id = v_room_stay and guest_id = res.primary_guest_id and occupant_status <> 'REMOVED';
  else
    insert into public.stay_guests (
      hotel_id, reservation_id, room_stay_id, guest_id, role, occupant_status,
      arrival_date, departure_date, folio_window, is_payer
    ) values (
      p_hotel_id, res.id, v_room_stay, res.primary_guest_id, 'PRIMARY', v_occ_status,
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
  select p_hotel_id, res.id, v_room_stay, rg.guest_id, 'ACCOMPANYING', v_occ_status,
         res.check_in, res.check_out, 'main'
  from public.reservation_guests rg
  where rg.reservation_id = res.id
    and not exists (
      select 1 from public.stay_guests sg
      where sg.room_stay_id = v_room_stay and sg.guest_id = rg.guest_id and sg.occupant_status <> 'REMOVED'
    );

  -- Align every active occupant's dates + status to the reservation.
  update public.stay_guests
  set arrival_date = res.check_in, departure_date = res.check_out, occupant_status = v_occ_status
  where room_stay_id = v_room_stay and occupant_status <> 'REMOVED';
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- PUBLIC RPCs (granted to authenticated). Each runs in one transaction.
-- ═════════════════════════════════════════════════════════════════════════════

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
  p_additional_guests jsonb,
  p_require_inspection boolean,
  p_catch_duplicate boolean,
  p_dup_email boolean,
  p_dup_phone boolean,
  p_dup_passport boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_primary uuid;
  v_res uuid;
  v_blocking boolean;
  elem jsonb;
  g_id uuid;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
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
    p_dup_email, p_dup_phone, p_dup_passport
  );

  if p_catch_duplicate and exists (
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
    perform public.pms_assert_room_sellable(p_hotel_id, p_room_id, p_require_inspection);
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

  -- Additional guests (existing id or new fields). No duplicate control here —
  -- matches the reception quick form.
  if p_additional_guests is not null and jsonb_typeof(p_additional_guests) = 'array' then
    for elem in select * from jsonb_array_elements(p_additional_guests) loop
      g_id := public.pms_find_or_create_guest(
        p_hotel_id,
        nullif(elem->>'guest_id', '')::uuid,
        elem,
        false, false, false
      );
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

-- 2) Update reservation details (room, dates, primary guest, pax, definitions).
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
  p_guest jsonb,
  p_require_inspection boolean,
  p_catch_duplicate boolean,
  p_dup_email boolean,
  p_dup_phone boolean,
  p_dup_passport boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
  v_primary uuid;
  v_blocking boolean;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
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

  -- Clearing a room from an active/departed stay is never allowed.
  if p_room_id is null and res.status in ('checked_in', 'checked_out') then
    raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'room_locked';
  end if;

  v_primary := public.pms_find_or_create_guest(
    p_hotel_id, p_primary_guest_id, coalesce(p_guest, '{}'::jsonb),
    p_dup_email, p_dup_phone, p_dup_passport
  );

  if p_catch_duplicate and exists (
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
    perform public.pms_assert_room_sellable(p_hotel_id, p_room_id, p_require_inspection);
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

-- 3) Placement: assign / auto-assign / clear / move (room + dates).
create or replace function public.set_pms_reservation_placement(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_room_id uuid,
  p_check_in date,
  p_check_out date,
  p_auto boolean,
  p_require_inspection boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
  v_check_in date;
  v_check_out date;
  v_room uuid;
  v_blocking boolean;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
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
    -- Concurrency-safe pick: lock the candidate room row so two simultaneous
    -- auto-assignments can never receive the same room; the second skips it.
    select r.id into v_room
    from public.rooms r
    where r.hotel_id = p_hotel_id
      and r.is_active
      and coalesce(r.housekeeping_status, '') <> 'out_of_order'
      and (p_require_inspection is not true or r.housekeeping_status = 'inspected')
      and not public.pms_room_has_conflict(p_hotel_id, r.id, v_check_in, v_check_out, res.id)
    order by r.number
    for update of r skip locked
    limit 1;
    if v_room is null then
      raise exception 'pms_room_unavailable' using errcode = 'PT410';
    end if;
  elsif p_room_id is null then
    -- Clearing the room. Never from an active/departed stay.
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
    perform public.pms_assert_room_sellable(p_hotel_id, v_room, p_require_inspection);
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
  p_cancel_note text,
  p_require_inspection boolean,
  p_auto_dirty_on_checkout boolean,
  p_cancel_reason_required boolean,
  p_has_active_cancel_reasons boolean,
  p_room_status_after_cancel text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
  v_allowed boolean;
  sg record;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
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

  -- Entering a blocking status re-validates the assigned room.
  if p_target_status in ('confirmed', 'checked_in') then
    if p_target_status = 'checked_in' and res.room_id is null then
      raise exception 'pms_room_required' using errcode = 'PT412';
    end if;
    if res.room_id is not null then
      perform public.pms_assert_room_sellable(p_hotel_id, res.room_id, p_require_inspection);
      if public.pms_room_has_conflict(p_hotel_id, res.room_id, res.check_in, res.check_out, res.id) then
        raise exception 'pms_room_unavailable' using errcode = 'PT410';
      end if;
    end if;
  end if;

  -- Cancellation reason (Settings → Reasons + resDefaultCancelReasonRequired).
  if p_target_status in ('cancelled', 'no_show') then
    if p_cancel_reason_id is not null then
      perform public.pms_assert_same_hotel(p_hotel_id, 'reasons', p_cancel_reason_id);
    elsif p_target_status = 'cancelled' and p_cancel_reason_required and p_has_active_cancel_reasons then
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

  -- Check-in: one registration card per active occupant (existing cards kept).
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

  -- Cancellation housekeeping (resRoomStatusAfterCancel).
  if p_target_status = 'cancelled' and res.room_id is not null
     and coalesce(p_room_status_after_cancel, 'keep') <> 'keep' then
    update public.rooms set housekeeping_status = p_room_status_after_cancel
    where id = res.room_id and hotel_id = p_hotel_id;
  end if;

  -- Checkout housekeeping (auto_dirty_on_checkout defaults on).
  if p_target_status = 'checked_out' and res.room_id is not null
     and coalesce(p_auto_dirty_on_checkout, true) is true then
    update public.rooms set housekeeping_status = 'dirty'
    where id = res.room_id and hotel_id = p_hotel_id;
  end if;

  return jsonb_build_object('reservation_id', res.id, 'status', p_target_status);
end;
$$;

-- 5) Add an additional guest (legacy link + occupancy + card if checked in).
create or replace function public.add_pms_reservation_guest(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_guest_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_guest_id);
  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;
  if res.primary_guest_id = p_guest_id then
    raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'primary_as_additional';
  end if;

  insert into public.reservation_guests (hotel_id, reservation_id, guest_id)
  values (p_hotel_id, res.id, p_guest_id)
  on conflict (reservation_id, guest_id) do nothing;

  perform public.pms_rebuild_reservation_stay(p_hotel_id, res.id);

  -- Already in house → register the newly added occupant immediately.
  if res.status = 'checked_in' then
    perform public.pms_ensure_guest_card(sg.id)
    from public.stay_guests sg
    where sg.reservation_id = res.id and sg.guest_id = p_guest_id and sg.occupant_status <> 'REMOVED';
  end if;
  return jsonb_build_object('reservation_id', res.id, 'guest_id', p_guest_id);
end;
$$;

-- 6) Remove an additional guest (link + occupancy; history preserved).
create or replace function public.remove_pms_reservation_guest(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_guest_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
begin
  perform public.pms_require_hotel_member(p_hotel_id);
  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;
  -- The current primary can never be removed through the additional-guest path.
  if res.primary_guest_id = p_guest_id then
    raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'remove_primary';
  end if;

  delete from public.reservation_guests
  where reservation_id = res.id and guest_id = p_guest_id and hotel_id = p_hotel_id;

  -- Soft-remove the occupant so any registration card (COMPLETED/VERIFIED) is
  -- preserved via the non-cascading status change. guest_cards are never
  -- hard-deleted here.
  update public.stay_guests
  set occupant_status = 'REMOVED'
  where reservation_id = res.id and guest_id = p_guest_id and occupant_status <> 'REMOVED';

  return jsonb_build_object('reservation_id', res.id, 'guest_id', p_guest_id);
end;
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Lock down execution: only the authenticated PMS role may call the RPCs; the
-- internal helpers are callable by nobody directly (the DEFINER RPCs invoke them
-- as the owner). anon / public / service_role get nothing here.
-- ═════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  fn text;
  internal text[] := ARRAY[
    'public.pms_require_hotel_member(uuid)',
    'public.pms_assert_same_hotel(uuid, text, uuid)',
    'public.pms_assert_room_sellable(uuid, uuid, boolean)',
    'public.pms_room_has_conflict(uuid, uuid, date, date, uuid)',
    'public.pms_missing_guest_card_fields(text, integer, text, text, date, text, text, text, date, date)',
    'public.pms_ensure_guest_card(uuid)',
    'public.pms_find_or_create_guest(uuid, uuid, jsonb, boolean, boolean, boolean)',
    'public.pms_rebuild_reservation_stay(uuid, uuid)'
  ];
  public_rpc text[] := ARRAY[
    'public.create_pms_reservation(uuid, uuid, text, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb, boolean, boolean, boolean, boolean, boolean)',
    'public.update_pms_reservation(uuid, uuid, uuid, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, boolean, boolean, boolean, boolean, boolean)',
    'public.set_pms_reservation_placement(uuid, uuid, uuid, date, date, boolean, boolean)',
    'public.transition_pms_reservation(uuid, uuid, text, uuid, text, boolean, boolean, boolean, boolean, text)',
    'public.add_pms_reservation_guest(uuid, uuid, uuid)',
    'public.remove_pms_reservation_guest(uuid, uuid, uuid)'
  ];
BEGIN
  FOREACH fn IN ARRAY internal LOOP
    EXECUTE format('revoke all on function %s from public', fn);
  END LOOP;
  FOREACH fn IN ARRAY public_rpc LOOP
    EXECUTE format('revoke all on function %s from public', fn);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('revoke all on function %s from anon', fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('grant execute on function %s to authenticated', fn);
    END IF;
  END LOOP;
END $$;
