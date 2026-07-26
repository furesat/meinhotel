-- PostgreSQL-side validation for modern occupant context payloads. This is an
-- additive follow-up: legacy [{"guest_id": ...}] callers remain compatible and
-- receive deterministic accompanying adult slots from create_pms_reservation.

begin;

do $$
begin
  if to_regclass('public.reservation_occupants') is null
     or to_regprocedure('public.create_pms_reservation(uuid,uuid,text,date,date,integer,integer,text,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,jsonb)') is null then
    raise exception 'migration_prerequisite_missing: occupant context RPCs — apply 20260725150000 first';
  end if;
end $$;

create or replace function public.pms_validate_occupant_payload(
  p_hotel_id uuid,
  p_primary_guest_id uuid,
  p_adults integer,
  p_children integer,
  p_check_in date,
  p_additional_guests jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  elem jsonb;
  v_modern boolean := false;
  v_slot text;
  v_kind text;
  v_ordinal_text text;
  v_ordinal integer;
  v_guest_text text;
  v_guest uuid;
  v_age_text text;
  v_dob_text text;
  v_dob date;
  v_seen_slots text[] := array[]::text[];
  v_seen_guests uuid[] := array[]::uuid[];
  v_expected text[] := array[]::text[];
  v_allowed text[] := array[
    'guest_id','slot_key','kind','ordinal','age_at_checkin','nationality','date_of_birth',
    'first_name','last_name','email','phone','gender','document_type','document_number'
  ];
  v_key text;
  i integer;
begin
  if p_additional_guests is null then return; end if;
  if jsonb_typeof(p_additional_guests) <> 'array' then
    raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = 'not_array';
  end if;

  for elem in select value from jsonb_array_elements(p_additional_guests) loop
    if jsonb_typeof(elem) <> 'object' then
      raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = 'not_object';
    end if;
    if elem ?| array['slot_key','kind','ordinal','age_at_checkin'] then v_modern := true; end if;
  end loop;
  -- Compatibility contract: guest_id-only elements keep the historic behavior.
  if not v_modern then return; end if;

  if coalesce(p_adults, 0) < 1 or coalesce(p_children, 0) < 0 then
    raise exception 'occupant_count_mismatch' using errcode = 'PT400';
  end if;
  for i in 1..greatest(p_adults - 1, 0) loop v_expected := array_append(v_expected, 'adult-' || i); end loop;
  for i in 0..greatest(p_children - 1, -1) loop v_expected := array_append(v_expected, 'child-' || i); end loop;

  if jsonb_array_length(p_additional_guests) <> cardinality(v_expected) then
    raise exception 'occupant_count_mismatch' using errcode = 'PT400';
  end if;

  for elem in select value from jsonb_array_elements(p_additional_guests) loop
    for v_key in select jsonb_object_keys(elem) loop
      if not (v_key = any(v_allowed)) then
        raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = 'unknown_field';
      end if;
    end loop;

    v_slot := nullif(btrim(coalesce(elem->>'slot_key','')), '');
    v_kind := lower(nullif(btrim(coalesce(elem->>'kind','')), ''));
    v_ordinal_text := nullif(btrim(coalesce(elem->>'ordinal','')), '');
    if v_slot is null or v_slot !~ '^(adult|child)-(0|[1-9][0-9]*)$'
       or v_kind not in ('adult','child')
       or v_ordinal_text is null or v_ordinal_text !~ '^(0|[1-9][0-9]*)$' then
      raise exception 'occupant_slot_invalid' using errcode = 'PT400', detail = coalesce(v_slot, 'missing');
    end if;
    v_ordinal := v_ordinal_text::integer;
    if split_part(v_slot, '-', 1) <> v_kind
       or split_part(v_slot, '-', 2)::integer <> v_ordinal
       or v_slot = 'adult-0'
       or not (v_slot = any(v_expected)) then
      raise exception 'occupant_slot_invalid' using errcode = 'PT400', detail = v_slot;
    end if;
    if v_slot = any(v_seen_slots) then
      raise exception 'occupant_duplicate' using errcode = 'PT400', detail = v_slot;
    end if;
    v_seen_slots := array_append(v_seen_slots, v_slot);

    v_guest_text := nullif(btrim(coalesce(elem->>'guest_id','')), '');
    if v_guest_text is not null then
      if v_guest_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = v_slot;
      end if;
      v_guest := v_guest_text::uuid;
      if v_guest = p_primary_guest_id then
        raise exception 'primary_as_additional' using errcode = 'PT400', detail = v_slot;
      end if;
      if v_guest = any(v_seen_guests) then
        raise exception 'occupant_duplicate' using errcode = 'PT400', detail = v_slot;
      end if;
      if not exists (select 1 from public.guests where id = v_guest and hotel_id = p_hotel_id) then
        raise exception 'occupant_cross_hotel' using errcode = 'PT400', detail = v_slot;
      end if;
      v_seen_guests := array_append(v_seen_guests, v_guest);
    end if;

    v_age_text := nullif(btrim(coalesce(elem->>'age_at_checkin','')), '');
    v_dob_text := nullif(btrim(coalesce(elem->>'date_of_birth','')), '');
    if v_kind = 'adult' and (v_age_text is not null or v_dob_text is not null) then
      raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = v_slot;
    end if;
    if v_age_text is not null and (v_age_text !~ '^(0|[1-9][0-9]{0,2})$' or v_age_text::integer > 130) then
      raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = v_slot;
    end if;
    if v_dob_text is not null then
      if v_dob_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = v_slot;
      end if;
      begin
        v_dob := v_dob_text::date;
      exception when others then
        raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = v_slot;
      end;
      if v_dob > p_check_in then
        raise exception 'occupant_context_invalid' using errcode = 'PT400', detail = v_slot;
      end if;
    end if;
  end loop;

  if not (v_seen_slots @> v_expected and v_expected @> v_seen_slots) then
    raise exception 'occupant_count_mismatch' using errcode = 'PT400';
  end if;
end;
$$;

revoke all on function public.pms_validate_occupant_payload(uuid,uuid,integer,integer,date,jsonb) from public, anon;

create or replace function public.create_pms_reservation(p_hotel_id uuid, p_room_id uuid, p_status text, p_check_in date, p_check_out date, p_adults integer, p_children integer, p_notes text, p_reservation_type text, p_board_type_id uuid, p_rate_type_id uuid, p_agency_id uuid, p_market_id uuid, p_segment_id uuid, p_source_id uuid, p_rate_plan_id uuid, p_primary_guest_id uuid, p_guest jsonb, p_additional_guests jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  pol jsonb;
  v_primary uuid;
  v_res uuid;
  v_blocking boolean;
  elem jsonb;
  g_id uuid;
  v_adult_ord integer := 1;  -- adult-0 is the primary; accompanying adults start at 1
  v_child_ord integer := 0;
  v_kind text;
  v_ord integer;
  v_slot text;
begin
  perform public.pms_require_reservation_role(p_hotel_id);
  perform public.pms_validate_occupant_payload(
    p_hotel_id, p_primary_guest_id, p_adults, p_children, p_check_in, p_additional_guests);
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

  -- Primary occupant context (adult-0 / primary). Stay-context nationality/DOB may
  -- ride on p_guest even for an EXISTING primary (find_or_create ignores them there,
  -- so the profile is never rewritten).
  perform public.pms_record_occupant_context(
    p_hotel_id, v_res, v_primary, coalesce(p_guest, '{}'::jsonb), 'primary', 'adult', 0, 'adult-0');

  if p_additional_guests is not null and jsonb_typeof(p_additional_guests) = 'array' then
    for elem in select * from jsonb_array_elements(p_additional_guests) loop
      g_id := null;
      -- An entirely unnamed modern slot has context but no guest entity. Named
      -- and legacy guest-id payloads keep the existing find/create behavior.
      if nullif(btrim(coalesce(elem->>'guest_id', '')), '') is not null
         or nullif(btrim(coalesce(elem->>'first_name', '')), '') is not null
         or nullif(btrim(coalesce(elem->>'last_name', '')), '') is not null then
        g_id := public.pms_find_or_create_guest(
          p_hotel_id, nullif(elem->>'guest_id', '')::uuid, elem, false, false, false);
      end if;
      if g_id is distinct from v_primary then
        if g_id is not null then
          insert into public.reservation_guests (hotel_id, reservation_id, guest_id)
          values (p_hotel_id, v_res, g_id)
          on conflict (reservation_id, guest_id) do nothing;
        end if;
        -- Deterministic default slot when the caller did not pin one.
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
        perform public.pms_record_occupant_context(
          p_hotel_id, v_res, g_id, elem, 'accompanying', v_kind, v_ord, v_slot);
      end if;
    end loop;
  end if;

  perform public.pms_rebuild_reservation_stay(p_hotel_id, v_res);
  return jsonb_build_object('reservation_id', v_res, 'primary_guest_id', v_primary);
end;
$function$;

commit;
