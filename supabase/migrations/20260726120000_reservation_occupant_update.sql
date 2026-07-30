-- ═══════════════════════════════════════════════════════════════════════════
-- Reservation OCCUPANT editing — one atomic RPC that updates an existing
-- reservation AND reconciles its occupants (reservation_guests +
-- reservation_occupants + room_stays + stay_guests + DRAFT guest cards) in a
-- single transaction, with legal/history protection.
-- ═══════════════════════════════════════════════════════════════════════════
-- Additive, forward-only, idempotent. PG16/17-safe. Applied MANUALLY by the
-- owner AFTER 20260725130000 / 20260725140000. NOT applied to production here.
--
-- The existing update_pms_reservation (18-arg) updates the reservation row and
-- the primary only. This adds update_pms_reservation_occupants (20-arg): the
-- SAME room/date/occupancy/primary update PLUS an occupant payload (identical
-- shape to create's p_additional_guests) that inserts new slots, updates existing
-- ones, removes slots no longer present and preserves stable slot identity —
-- reusing the create-path validators so the contract is identical:
--   * pms_assert_structured_occupants → exact legal slot set, unknown-key,
--     duplicate slot/guest, primary-as-additional, malformed value (fail closed);
--   * pms_find_or_create_guest → same-hotel guest validation;
--   * pms_rebuild_reservation_stay → room_stays / stay_guests / DRAFT cards /
--     registration-lock for room+date changes.
-- LEGAL PROTECTION: an occupant carrying a COMPLETED/VERIFIED registration card
-- can neither be REMOVED nor RECLASSIFIED (guest / role / kind / ordinal / slot /
-- age / DOB / stay-nationality) by an edit → typed pms_occupant_locked (PT426);
-- nothing changes.
-- LOST-UPDATE SAFETY: the non-occupant reservation fields (notes / reservation
-- type / board / rate / agency / market / segment / source / rate_plan) are
-- PRESERVED from the locked row, never taken from the caller. `p_expected_updated_at`
-- adds optimistic concurrency — a changed row rejects with pms_reservation_update
-- _conflict (PT427).
-- ═══════════════════════════════════════════════════════════════════════════

begin;

do $$
begin
  if not exists (select 1 from pg_proc where proname = 'pms_assert_structured_occupants') then
    raise exception 'migration_prerequisite_missing: pms_assert_structured_occupants — apply 20260725140000 first';
  end if;
  if not exists (select 1 from pg_proc where proname = 'pms_record_occupant_context') then
    raise exception 'migration_prerequisite_missing: pms_record_occupant_context — apply 20260725130000 first';
  end if;
end $$;

create or replace function public.update_pms_reservation_occupants(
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
  p_additional_guests jsonb,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  pol jsonb;
  res record;
  v_primary uuid;
  v_blocking boolean;
  elem jsonb;
  g_id uuid;
  v_adult_ord integer := 1;
  v_child_ord integer := 0;
  v_kind text;
  v_ord integer;
  v_slot text;
  v_kept uuid[] := '{}';    -- guest ids that remain after the edit (primary + named)
  v_slots text[] := '{}';   -- accompanying slot keys present after the edit
  v_new_ctx jsonb := '{}'::jsonb;  -- guest_id::text → intended {slot_key,kind,ordinal,age,nationality,dob}
  v_lock record;
  v_stored record;
  v_new jsonb;
begin
  perform public.pms_require_reservation_role(p_hotel_id);
  pol := public.pms_get_reservation_policy(p_hotel_id);
  -- Fail CLOSED on a malformed / mixed / out-of-set structured occupant contract.
  perform public.pms_assert_structured_occupants(coalesce(p_adults, 1), coalesce(p_children, 0), p_additional_guests, p_primary_guest_id);

  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;

  -- Optimistic concurrency: if the caller loaded a specific version and someone
  -- else changed the reservation since, reject (nothing is written).
  if p_expected_updated_at is not null and res.updated_at is distinct from p_expected_updated_at then
    raise exception 'pms_reservation_update_conflict' using errcode = 'PT427';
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
  v_kept := array[v_primary];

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
    -- Self-excluded room conflict: a clash with ANOTHER stay is room_unavailable.
    if public.pms_room_has_conflict(p_hotel_id, p_room_id, p_check_in, p_check_out, res.id) then
      raise exception 'pms_room_unavailable' using errcode = 'PT410';
    end if;
  end if;

  -- ── Resolve the new accompanying occupant set (named + unnamed) ─────────────
  if p_additional_guests is not null and jsonb_typeof(p_additional_guests) = 'array' then
    for elem in select * from jsonb_array_elements(p_additional_guests) loop
      if nullif(btrim(elem->>'guest_id'), '') is not null
         and nullif(btrim(elem->>'guest_id'), '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'bad_guest_id';
      end if;
      if nullif(elem->>'guest_id', '') is not null
         or coalesce(btrim(elem->>'first_name'), '') <> ''
         or coalesce(btrim(elem->>'last_name'), '') <> '' then
        g_id := public.pms_find_or_create_guest(
          p_hotel_id, nullif(elem->>'guest_id', '')::uuid, elem, false, false, false);
        if g_id = v_primary then
          if elem ? 'slot_key' then
            raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'primary_as_additional';
          end if;
        else
          v_kind := lower(coalesce(nullif(btrim(elem->>'kind'), ''), 'adult'));
          if v_kind = 'child' then
            v_ord := coalesce(nullif(btrim(elem->>'ordinal'), '')::integer, v_child_ord);
            v_slot := coalesce(nullif(btrim(elem->>'slot_key'), ''), 'child-' || v_child_ord);
            v_child_ord := greatest(v_child_ord, v_ord) + 1;
          else
            v_ord := coalesce(nullif(btrim(elem->>'ordinal'), '')::integer, v_adult_ord);
            v_slot := coalesce(nullif(btrim(elem->>'slot_key'), ''), 'adult-' || v_adult_ord);
            v_adult_ord := greatest(v_adult_ord, v_ord) + 1;
          end if;
          v_kept := v_kept || g_id;
          v_slots := v_slots || v_slot;
          -- Record the INTENDED context for this kept guest, for the locked-occupant
          -- comparison below. Deferred insert/record happens after that check so a
          -- rejected edit changes nothing.
          v_new_ctx := v_new_ctx || jsonb_build_object(g_id::text, jsonb_build_object(
            'slot_key', v_slot, 'kind', v_kind, 'ordinal', v_ord,
            'age', nullif(btrim(elem->>'age_at_checkin'), ''),
            'nationality', nullif(btrim(elem->>'nationality'), ''),
            'dob', nullif(btrim(elem->>'date_of_birth'), '')));
        end if;
      elsif elem ? 'slot_key' then
        v_slots := v_slots || (elem->>'slot_key');
      end if;
    end loop;
  end if;

  -- ── LEGAL PROTECTION: a legally-registered (COMPLETED/VERIFIED) occupant may
  -- neither be REMOVED nor RECLASSIFIED. For every locked occupant, its intended
  -- context (slot / role / kind / ordinal / age / DOB / stay-nationality) must be
  -- IDENTICAL to what is stored, and it must still be present. Any difference
  -- rejects the WHOLE edit (nothing changes) with a typed error.
  for v_lock in
    select sg.guest_id
    from public.stay_guests sg
    where sg.reservation_id = res.id
      and sg.occupant_status <> 'REMOVED'
      and exists (
        select 1 from public.guest_cards gc
        where gc.stay_guest_id = sg.id and gc.completion_status in ('COMPLETED', 'VERIFIED')
      )
  loop
    -- Removal (incl. replacement of a locked guest by another in its slot).
    if not (v_lock.guest_id = any(v_kept)) then
      raise exception 'pms_occupant_locked' using errcode = 'PT426', detail = 'occupant_locked';
    end if;
    select * into v_stored from public.reservation_occupants where reservation_id = res.id and guest_id = v_lock.guest_id;
    if v_lock.guest_id = v_primary then
      -- Locked occupant stays the primary: role/slot fixed; stay-nationality frozen.
      if v_stored.role is distinct from 'primary'
         or coalesce(v_stored.nationality, '') <> coalesce(nullif(btrim(coalesce(p_guest->>'nationality', '')), ''), '') then
        raise exception 'pms_occupant_locked' using errcode = 'PT426', detail = 'occupant_locked';
      end if;
    else
      v_new := v_new_ctx -> v_lock.guest_id::text;
      if v_new is null then
        raise exception 'pms_occupant_locked' using errcode = 'PT426', detail = 'occupant_locked';
      end if;
      if v_stored.role is distinct from 'accompanying'
         or v_stored.slot_key <> (v_new->>'slot_key')
         or v_stored.kind <> (v_new->>'kind')
         or v_stored.ordinal <> (v_new->>'ordinal')::integer
         or coalesce(v_stored.age_at_checkin, -1) <> coalesce((v_new->>'age')::integer, -1)
         or coalesce(v_stored.nationality, '') <> coalesce(v_new->>'nationality', '')
         or coalesce(v_stored.date_of_birth::text, '') <> coalesce(v_new->>'dob', '') then
        raise exception 'pms_occupant_locked' using errcode = 'PT426', detail = 'occupant_locked';
      end if;
    end if;
  end loop;

  -- ── Apply: reconcile links, occupant context, then the reservation row ─────
  -- Remove accompanying links + occupant rows no longer present (stable identity
  -- is preserved because kept slots keep their slot_key and kept guests keep their
  -- reservation_guests row).
  delete from public.reservation_guests
  where reservation_id = res.id and not (guest_id = any(v_kept));
  delete from public.reservation_occupants
  where reservation_id = res.id and role <> 'primary' and not (slot_key = any(v_slots));
  -- Soft-remove the accompanying occupants that were dropped (never a hard delete,
  -- so any DRAFT registration card is preserved via the non-cascading status
  -- change — exactly like remove_pms_reservation_guest). The primary is kept.
  update public.stay_guests
  set occupant_status = 'REMOVED'
  where reservation_id = res.id
    and role <> 'PRIMARY'
    and occupant_status <> 'REMOVED'
    and not (guest_id = any(v_kept));

  -- Insert / update the kept accompanying occupants.
  if p_additional_guests is not null and jsonb_typeof(p_additional_guests) = 'array' then
    for elem in select * from jsonb_array_elements(p_additional_guests) loop
      if nullif(elem->>'guest_id', '') is not null
         or coalesce(btrim(elem->>'first_name'), '') <> ''
         or coalesce(btrim(elem->>'last_name'), '') <> '' then
        g_id := public.pms_find_or_create_guest(
          p_hotel_id, nullif(elem->>'guest_id', '')::uuid, elem, false, false, false);
        if g_id <> v_primary then
          insert into public.reservation_guests (hotel_id, reservation_id, guest_id)
          values (p_hotel_id, res.id, g_id)
          on conflict (reservation_id, guest_id) do nothing;
          v_kind := lower(coalesce(nullif(btrim(elem->>'kind'), ''), 'adult'));
          if v_kind = 'child' then
            v_ord := coalesce(nullif(btrim(elem->>'ordinal'), '')::integer, (split_part(coalesce(nullif(btrim(elem->>'slot_key'), ''), 'child-0'), '-', 2))::integer);
            v_slot := coalesce(nullif(btrim(elem->>'slot_key'), ''), 'child-' || v_ord);
          else
            v_ord := coalesce(nullif(btrim(elem->>'ordinal'), '')::integer, (split_part(coalesce(nullif(btrim(elem->>'slot_key'), ''), 'adult-1'), '-', 2))::integer);
            v_slot := coalesce(nullif(btrim(elem->>'slot_key'), ''), 'adult-' || v_ord);
          end if;
          perform public.pms_record_occupant_context(
            p_hotel_id, res.id, g_id, elem, 'accompanying', v_kind, v_ord, v_slot);
        end if;
      elsif elem ? 'slot_key' then
        v_kind := lower(coalesce(nullif(btrim(elem->>'kind'), ''), 'adult'));
        v_ord := coalesce(nullif(btrim(elem->>'ordinal'), '')::integer, (split_part(elem->>'slot_key', '-', 2))::integer);
        perform public.pms_record_occupant_context(
          p_hotel_id, res.id, null, elem, 'accompanying', v_kind, v_ord, elem->>'slot_key');
      end if;
    end loop;
  end if;

  -- The occupant edit changes ONLY room / dates / occupancy / primary. Every
  -- OTHER reservation field (notes, reservation_type, board/rate/agency/market/
  -- segment/source/rate_plan) is PRESERVED from the locked row `res` — never taken
  -- from the (possibly stale) caller parameters — so an occupant edit can never
  -- clobber an unrelated field another workflow set. The corresponding p_* params
  -- are accepted for signature stability but ignored here.
  update public.reservations set
    room_id = p_room_id,
    primary_guest_id = v_primary,
    check_in = p_check_in,
    check_out = p_check_out,
    adults = coalesce(p_adults, 1),
    children = coalesce(p_children, 0),
    notes = res.notes,
    reservation_type = res.reservation_type,
    board_type_id = res.board_type_id,
    rate_type_id = res.rate_type_id,
    agency_id = res.agency_id,
    market_id = res.market_id,
    segment_id = res.segment_id,
    source_id = res.source_id,
    rate_plan_id = res.rate_plan_id
  where id = res.id and hotel_id = p_hotel_id;

  -- Primary occupant context (adult-0). Stay-context nationality/DOB/contact ride
  -- p_guest even for an EXISTING primary (find_or_create ignores them there).
  perform public.pms_record_occupant_context(
    p_hotel_id, res.id, v_primary, coalesce(p_guest, '{}'::jsonb), 'primary', 'adult', 0, 'adult-0');

  perform public.pms_rebuild_reservation_stay(p_hotel_id, res.id);
  return jsonb_build_object('reservation_id', res.id, 'primary_guest_id', v_primary);
end;
$function$;

do $$
begin
  execute 'revoke all on function public.update_pms_reservation_occupants(uuid, uuid, uuid, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb, timestamptz) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.update_pms_reservation_occupants(uuid, uuid, uuid, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb, timestamptz) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.update_pms_reservation_occupants(uuid, uuid, uuid, date, date, integer, integer, text, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb, timestamptz) to authenticated';
  end if;
end $$;

do $$
begin
  if to_regclass('public.application_capabilities') is not null then
    insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
      ('reservation_occupant_editing', 1, '20260726120000_reservation_occupant_update.sql')
    on conflict (capability_key) do update
      set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
          installed_at = case when excluded.capability_version > public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
          installed_by_migration = case when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;
  end if;
end $$;

commit;
