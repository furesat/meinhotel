-- Persist unnamed reservation occupant slots without weakening the primary
-- guest requirement. Additive follow-up to the remotely uncertain occupant
-- context migration; every write remains behind reservation RPCs.

begin;

do $$
begin
  if to_regclass('public.reservation_occupants') is null then
    raise exception 'migration_prerequisite_missing: reservation_occupants — apply 20260725130000 first';
  end if;
end $$;

alter table public.reservation_occupants alter column guest_id drop not null;
alter table public.reservation_occupants drop constraint if exists reservation_occupants_unique_guest;
create unique index if not exists reservation_occupants_unique_guest_uidx
  on public.reservation_occupants (reservation_id, guest_id)
  where guest_id is not null;

create or replace function public.pms_record_occupant_context(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_guest_id uuid,
  p_ctx jsonb,
  p_default_role text,
  p_default_kind text,
  p_default_ordinal integer,
  p_default_slot text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := lower(coalesce(nullif(btrim(p_ctx->>'role'), ''), p_default_role));
  v_kind text := lower(coalesce(nullif(btrim(p_ctx->>'kind'), ''), p_default_kind));
  v_ordinal integer := coalesce(nullif(btrim(p_ctx->>'ordinal'), '')::integer, p_default_ordinal);
  v_slot text := coalesce(nullif(btrim(p_ctx->>'slot_key'), ''), p_default_slot);
  v_age integer := nullif(btrim(coalesce(p_ctx->>'age_at_checkin', '')), '')::integer;
  v_nat text := nullif(btrim(coalesce(p_ctx->>'nationality', '')), '');
  v_dob date := nullif(btrim(coalesce(p_ctx->>'date_of_birth', '')), '')::date;
  v_phone text := nullif(btrim(coalesce(p_ctx->>'stay_phone', '')), '');
  v_email text := nullif(btrim(coalesce(p_ctx->>'stay_email', '')), '');
begin
  if v_role not in ('primary','accompanying') then v_role := p_default_role; end if;
  if v_kind not in ('adult','child') then v_kind := p_default_kind; end if;
  if v_ordinal is null or v_ordinal < 0 then v_ordinal := p_default_ordinal; end if;
  if v_role = 'primary' then
    if p_guest_id is null then raise exception 'occupant_primary_guest_required' using errcode = 'PT400'; end if;
    v_kind := 'adult'; v_ordinal := 0; v_slot := 'adult-0';
  end if;
  if v_kind <> 'child' then v_age := null; end if;

  insert into public.reservation_occupants (
    hotel_id, reservation_id, guest_id, role, kind, ordinal, slot_key, age_at_checkin, nationality, date_of_birth, phone, email
  ) values (
    p_hotel_id, p_reservation_id, p_guest_id, v_role, v_kind, v_ordinal, v_slot, v_age, v_nat, v_dob, v_phone, v_email
  )
  on conflict (reservation_id, slot_key) do update
    set guest_id = excluded.guest_id,
        role = excluded.role,
        kind = excluded.kind,
        ordinal = excluded.ordinal,
        age_at_checkin = excluded.age_at_checkin,
        nationality = excluded.nationality,
        date_of_birth = excluded.date_of_birth,
        phone = excluded.phone,
        email = excluded.email;
end;
$$;

revoke all on function public.pms_record_occupant_context(uuid, uuid, uuid, jsonb, text, text, integer, text) from public, anon;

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
