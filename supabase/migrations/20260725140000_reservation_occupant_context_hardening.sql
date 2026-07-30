-- ═══════════════════════════════════════════════════════════════════════════
-- Reservation OCCUPANT CONTEXT — integrity hardening (follow-up to
-- 20260725130000). Forward-only, additive, idempotent. Applied MANUALLY by the
-- owner in the Supabase SQL editor AFTER 20260725130000. NOT applied to
-- production by this branch.
--
-- Why a SEPARATE migration (not an edit of 20260725130000): 20260725130000 is
-- already merged to main, so it is historical and its production-applied state
-- cannot be verified (the owner applies migrations manually, which is not tracked
-- by any tooling). Editing an already-applied migration would silently diverge
-- prod from the file. This forward migration applies the same corrections whether
-- or not 20260725130000 has been run yet.
--
-- Fixes:
--   1. Lock down direct reservation_occupants writes — canonical writes flow ONLY
--      through the SECURITY DEFINER aggregate RPC; authenticated Data-API DML is
--      denied (RLS has no write policy + explicit REVOKE). Members still SELECT.
--   2. Persist UNNAMED active occupant slots — guest_id becomes NULLABLE, the
--      unique(reservation_id, guest_id) becomes a PARTIAL unique index (guest_id
--      not null), and the RPC records an unnamed slot's context (slot/kind/
--      ordinal/age/nationality/dob) with a NULL guest and no stay_guest.
--   3. Enforce slot integrity in the DATABASE — CHECK constraints (slot prefix =
--      kind, numeric suffix = ordinal, no leading zeros, accompanying is never
--      adult-0) plus RPC-level fail-closed validation for STRUCTURED (context-
--      bearing) payloads: exact legal slot set for the declared occupancy, no
--      duplicate slot/guest (incl. primary-as-additional), unknown keys rejected.
--      Legacy `{guest_id}` callers keep deterministic fallback slots.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

do $$
begin
  if to_regclass('public.reservation_occupants') is null then
    raise exception 'migration_prerequisite_missing: reservation_occupants — apply 20260725130000_reservation_occupant_context.sql first';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX 1. Direct-write lockdown. Drop the member write policies (keep SELECT) and
--        REVOKE authenticated/anon DML. The SECURITY DEFINER RPC runs as the
--        table owner and bypasses RLS, so canonical writes keep working;
--        service-role/migrations (owner) keep working.
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "members can insert reservation occupants" on public.reservation_occupants;
drop policy if exists "members can update reservation occupants" on public.reservation_occupants;
drop policy if exists "members can delete reservation occupants" on public.reservation_occupants;
-- (member SELECT policy is retained.)
revoke insert, update, delete on public.reservation_occupants from authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke insert, update, delete on public.reservation_occupants from anon;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX 2. Nullable guest_id + partial unique guest index. An unnamed active slot
--        carries a NULL guest but still holds a unique slot.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.reservation_occupants alter column guest_id drop not null;
-- The same-hotel composite FK (hotel_id, guest_id) → guests(hotel_id, id) uses
-- MATCH SIMPLE, so it is simply not enforced when guest_id is NULL, and fully
-- enforced when guest_id is present. No change needed there.
alter table public.reservation_occupants drop constraint if exists reservation_occupants_unique_guest;
create unique index if not exists reservation_occupants_unique_guest_uidx
  on public.reservation_occupants (reservation_id, guest_id) where guest_id is not null;

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX 3a. Tighter per-row CHECK constraints (fail closed on structural drift).
-- ─────────────────────────────────────────────────────────────────────────────
-- No leading zeros in the slot index (tighten the original permissive regex).
alter table public.reservation_occupants drop constraint if exists reservation_occupants_slot_format_check;
alter table public.reservation_occupants
  add constraint reservation_occupants_slot_format_check
  check (slot_key ~ '^(adult|child)-(0|[1-9][0-9]*)$');
-- The slot prefix must equal kind; the numeric suffix must equal ordinal.
alter table public.reservation_occupants drop constraint if exists reservation_occupants_slot_kind_match_check;
alter table public.reservation_occupants
  add constraint reservation_occupants_slot_kind_match_check
  check (split_part(slot_key, '-', 1) = kind);
alter table public.reservation_occupants drop constraint if exists reservation_occupants_slot_ordinal_match_check;
alter table public.reservation_occupants
  add constraint reservation_occupants_slot_ordinal_match_check
  check ((split_part(slot_key, '-', 2))::integer = ordinal);
-- adult-0 is the primary slot; an accompanying occupant is never adult-0.
alter table public.reservation_occupants drop constraint if exists reservation_occupants_accompanying_not_adult0_check;
alter table public.reservation_occupants
  add constraint reservation_occupants_accompanying_not_adult0_check
  check (role = 'primary' or slot_key <> 'adult-0');

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX 2 (cont). Record context — accepts a NULL guest and upserts on the STABLE
--        SLOT key (an unnamed slot has no guest to key on). A structured
--        payload's slot/kind/ordinal are validated upstream and re-checked by the
--        CHECK constraints, so this never silently rescues an invalid contract.
-- ─────────────────────────────────────────────────────────────────────────────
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
  if v_role = 'primary' then v_kind := 'adult'; v_ordinal := 0; v_slot := 'adult-0'; end if;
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

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX 3b. STRUCTURED-payload validator — fail closed. A payload is "structured"
--        (context-bearing) when EVERY element carries a slot_key; then the exact
--        legal slot set, key allow-list, slot format, kind/ordinal agreement,
--        no-adult-0, no duplicate slot/guest and id-based primary-as-additional
--        are all enforced. If ANY element lacks slot_key the payload is LEGACY
--        and skipped here (deterministic fallback slots apply in the RPC).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.pms_assert_structured_occupants(
  p_adults integer,
  p_children integer,
  p_additional_guests jsonb,
  p_primary_guest_id uuid
)
returns void
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  elem jsonb;
  k text;
  sk text;
  v_kind text;
  v_total integer := 0;
  v_with_slot integer := 0;
  v_expected text[];
  v_seen text[] := '{}';
  v_guests uuid[] := '{}';
  v_gid uuid;
  v_gid_txt text;
  v_ord_txt text;
  v_age_txt text;
  v_dob_txt text;
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  allowed text[] := array['guest_id','slot_key','kind','ordinal','age_at_checkin','nationality','date_of_birth','first_name','last_name'];
begin
  if p_additional_guests is null or jsonb_typeof(p_additional_guests) <> 'array' then return; end if;
  -- Classify: all-legacy (no slot_key), all-structured (every slot_key), or a
  -- MIXED payload — which is rejected (never disable structured validation just
  -- because one legacy entry was added).
  for elem in select * from jsonb_array_elements(p_additional_guests) loop
    v_total := v_total + 1;
    if elem ? 'slot_key' then v_with_slot := v_with_slot + 1; end if;
  end loop;
  if v_total = 0 or v_with_slot = 0 then return; end if;  -- empty or pure legacy
  if v_with_slot <> v_total then
    raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'mixed_payload';
  end if;

  -- Exact legal accompanying set for the declared occupancy.
  select coalesce(array_agg('adult-' || g), '{}')
    into v_expected
  from generate_series(1, greatest(coalesce(p_adults, 1) - 1, 0)) g;
  for i in 0 .. coalesce(p_children, 0) - 1 loop
    v_expected := v_expected || ('child-' || i);
  end loop;

  for elem in select * from jsonb_array_elements(p_additional_guests) loop
    for k in select jsonb_object_keys(elem) loop
      if not (k = any(allowed)) then
        raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'unknown_key';
      end if;
    end loop;

    -- Validate the raw text of every castable field BEFORE PostgreSQL casts it,
    -- so a malformed value returns a controlled PT430 instead of a raw 22P02 /
    -- 22007 / range error.
    v_gid_txt := nullif(btrim(elem->>'guest_id'), '');
    if v_gid_txt is not null and v_gid_txt !~* uuid_re then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'bad_guest_id';
    end if;
    v_ord_txt := nullif(btrim(elem->>'ordinal'), '');
    if v_ord_txt is not null and v_ord_txt !~ '^[0-9]+$' then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'bad_ordinal';
    end if;
    v_age_txt := nullif(btrim(elem->>'age_at_checkin'), '');
    if v_age_txt is not null then
      if v_age_txt !~ '^[0-9]+$' or v_age_txt::integer > 130 then
        raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'bad_age';
      end if;
    end if;
    v_dob_txt := nullif(btrim(elem->>'date_of_birth'), '');
    if v_dob_txt is not null then
      if v_dob_txt !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'bad_dob';
      end if;
      -- Format is well-formed; confirm it is a REAL calendar date (rejects
      -- 2018-02-30 / 2018-13-01) without leaking a raw datetime error.
      begin
        perform v_dob_txt::date;
      exception when others then
        raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'bad_dob';
      end;
    end if;

    sk := elem->>'slot_key';
    if sk is null or sk !~ '^(adult|child)-(0|[1-9][0-9]*)$' then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'slot_format';
    end if;
    v_kind := nullif(btrim(elem->>'kind'), '');
    if v_kind is not null and split_part(sk, '-', 1) <> lower(v_kind) then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'kind_mismatch';
    end if;
    if v_ord_txt is not null and v_ord_txt::integer <> (split_part(sk, '-', 2))::integer then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'ordinal_mismatch';
    end if;
    if sk = 'adult-0' then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'adult0';
    end if;
    if not (sk = any(v_expected)) then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'slot_invalid';
    end if;
    if sk = any(v_seen) then
      raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'duplicate_slot';
    end if;
    v_seen := v_seen || sk;
    v_gid := v_gid_txt::uuid;
    if v_gid is not null then
      if v_gid = any(v_guests) then
        raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'duplicate_guest';
      end if;
      if p_primary_guest_id is not null and v_gid = p_primary_guest_id then
        raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'primary_as_additional';
      end if;
      v_guests := v_guests || v_gid;
    end if;
  end loop;

  if coalesce(array_length(v_seen, 1), 0) <> coalesce(array_length(v_expected, 1), 0) then
    raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'count_mismatch';
  end if;
end;
$$;
revoke all on function public.pms_assert_structured_occupants(integer, integer, jsonb, uuid) from public, anon;

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX 2 + 3 (cont). Recreate create_pms_reservation (SAME 19-arg signature).
-- Validate structured payloads upfront (fail closed); persist named AND unnamed
-- accompanying slots; reject primary-as-additional for structured payloads.
-- ─────────────────────────────────────────────────────────────────────────────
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
  -- Fail CLOSED on a malformed structured occupant contract before any write.
  perform public.pms_assert_structured_occupants(coalesce(p_adults, 1), coalesce(p_children, 0), p_additional_guests, p_primary_guest_id);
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
  -- ride on p_guest even for an EXISTING primary (find_or_create ignores them there).
  perform public.pms_record_occupant_context(
    p_hotel_id, v_res, v_primary, coalesce(p_guest, '{}'::jsonb), 'primary', 'adult', 0, 'adult-0');

  if p_additional_guests is not null and jsonb_typeof(p_additional_guests) = 'array' then
    for elem in select * from jsonb_array_elements(p_additional_guests) loop
      -- Controlled guest_id format check before ANY cast (structured payloads are
      -- already validated; this also shields the legacy path from a raw 22P02).
      if nullif(btrim(elem->>'guest_id'), '') is not null
         and nullif(btrim(elem->>'guest_id'), '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'pms_occupant_context_invalid' using errcode = 'PT430', detail = 'bad_guest_id';
      end if;
      if nullif(elem->>'guest_id', '') is not null
         or coalesce(btrim(elem->>'first_name'), '') <> ''
         or coalesce(btrim(elem->>'last_name'), '') <> '' then
        -- NAMED occupant (existing id or new profile).
        g_id := public.pms_find_or_create_guest(
          p_hotel_id, nullif(elem->>'guest_id', '')::uuid, elem, false, false, false);
        if g_id = v_primary then
          -- Primary is never also an accompanying occupant. A structured
          -- (context-bearing) payload FAILS CLOSED; a legacy caller skips.
          if elem ? 'slot_key' then
            raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'primary_as_additional';
          end if;
        else
          insert into public.reservation_guests (hotel_id, reservation_id, guest_id)
          values (p_hotel_id, v_res, g_id)
          on conflict (reservation_id, guest_id) do nothing;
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
      elsif elem ? 'slot_key' then
        -- UNNAMED structured slot: persist context with a NULL guest and NO
        -- stay_guest (there is no guest to place). Slot identity is preserved.
        v_kind := lower(coalesce(nullif(btrim(elem->>'kind'), ''), 'adult'));
        v_ord := coalesce(nullif(btrim(elem->>'ordinal'), '')::integer, (split_part(elem->>'slot_key', '-', 2))::integer);
        v_slot := elem->>'slot_key';
        perform public.pms_record_occupant_context(
          p_hotel_id, v_res, null, elem, 'accompanying', v_kind, v_ord, v_slot);
      end if;
      -- else: a legacy empty element carries nothing → ignored.
    end loop;
  end if;

  perform public.pms_rebuild_reservation_stay(p_hotel_id, v_res);
  return jsonb_build_object('reservation_id', v_res, 'primary_guest_id', v_primary);
end;
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Capability bump (monotonic).
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.application_capabilities') is not null then
    insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
      ('reservation_occupant_context', 2, '20260725140000_reservation_occupant_context_hardening.sql')
    on conflict (capability_key) do update
      set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
          installed_at = case
            when excluded.capability_version > public.application_capabilities.capability_version then now()
            else public.application_capabilities.installed_at end,
          installed_by_migration = case
            when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration
            else public.application_capabilities.installed_by_migration end;
  end if;
end $$;

commit;
