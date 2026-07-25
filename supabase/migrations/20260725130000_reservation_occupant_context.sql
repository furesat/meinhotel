-- ═══════════════════════════════════════════════════════════════════════════
-- Reservation OCCUPANT CONTEXT — persist per-occupant role / kind / order / age
-- and stay-context nationality + date of birth, so a saved reservation reloads
-- into Adult 1 (primary), Adult 2, Adult 3, Child 1, Child 2 with the right
-- guests, roles and child ages — instead of an unordered set of "accompanying
-- adult, age NULL" links.
-- ═══════════════════════════════════════════════════════════════════════════
-- Additive, forward-only. Idempotent (create-if-not-exists / guarded). PG16/17
-- safe. Applied MANUALLY in the Supabase SQL editor by the owner, AFTER
-- 202607170002 / 202607170003 (canonical create RPC) and 20260721160000 (role
-- gate). It does NOT modify any historical migration and is NOT applied to
-- production as part of testing.
--
-- Design:
--   * NEW table public.reservation_occupants is the authoritative store of
--     occupant CONTEXT (role primary/accompanying, kind adult/child, ordinal,
--     stable slot key, child age-at-check-in, and stay-context nationality/DOB
--     that may legitimately differ from the permanent guest PROFILE).
--   * create_pms_reservation KEEPS its 19-argument signature. Each element of
--     p_additional_guests may now carry occupant-context keys; the primary's
--     context is read from p_guest. Legacy callers ({guest_id} only, or the
--     historical additional_1..4 form) keep working unchanged.
--   * pms_rebuild_reservation_stay mirrors kind→role (CHILD) and age onto
--     stay_guests so the existing occupancy model stays consistent, WITHOUT
--     violating stay_guests_child_age_check (CHILD only when an age is known).
--   * Existing reservations are backfilled deterministically: primary → adult-0,
--     each accompanying guest → an ordered accompanying ADULT. Child ages are
--     NEVER invented — unknown historical occupants stay adults with NULL age.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. Prerequisite fail-fast — refuse to run out of order.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'create_pms_reservation') then
    raise exception 'migration_prerequisite_missing: create_pms_reservation — apply 202607170002 first';
  end if;
  if not exists (select 1 from pg_proc where proname = 'pms_rebuild_reservation_stay') then
    raise exception 'migration_prerequisite_missing: pms_rebuild_reservation_stay — apply 202607170002 first';
  end if;
  if to_regclass('public.reservation_guests') is null or to_regclass('public.stay_guests') is null then
    raise exception 'migration_prerequisite_missing: reservation_guests/stay_guests — apply 202606190003 / 202606200031 first';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Composite (hotel_id, id) unique key on guests so the same-hotel composite
--    FK from reservation_occupants has something to reference. reservations
--    already has reservations_hotel_id_id_unique (a plain unique index, valid
--    as an FK target).
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'guests_hotel_id_id_key' and conrelid = 'public.guests'::regclass
  ) then
    alter table public.guests add constraint guests_hotel_id_id_key unique (hotel_id, id);
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. The occupant-context table.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.reservation_occupants (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  guest_id uuid not null references public.guests(id),
  role text not null default 'accompanying',
  kind text not null default 'adult',
  ordinal integer not null default 0,
  slot_key text not null,
  age_at_checkin integer,
  -- Stay-context copies (NOT the permanent profile). NULL = inherit the profile.
  nationality text,
  date_of_birth date,
  -- Stay-context contact for the primary (optional). Kept here so entering it in
  -- the reservation never overwrites the guest's profile contact.
  phone text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_occupants_role_check check (role in ('primary','accompanying')),
  constraint reservation_occupants_kind_check check (kind in ('adult','child')),
  constraint reservation_occupants_ordinal_check check (ordinal >= 0),
  constraint reservation_occupants_age_check check (age_at_checkin is null or (age_at_checkin >= 0 and age_at_checkin <= 130)),
  -- A primary is always adult-0; a child is never the primary.
  constraint reservation_occupants_primary_shape_check check (role <> 'primary' or (kind = 'adult' and ordinal = 0)),
  constraint reservation_occupants_slot_format_check check (slot_key ~ '^(adult|child)-[0-9]+$'),
  -- One row per guest per reservation; one row per slot per reservation.
  constraint reservation_occupants_unique_guest unique (reservation_id, guest_id),
  constraint reservation_occupants_unique_slot unique (reservation_id, slot_key),
  -- Same-hotel composite FKs (cross-tenant safety).
  constraint reservation_occupants_reservation_same_hotel_fk
    foreign key (hotel_id, reservation_id) references public.reservations(hotel_id, id) on delete cascade,
  constraint reservation_occupants_guest_same_hotel_fk
    foreign key (hotel_id, guest_id) references public.guests(hotel_id, id)
);

-- Idempotency: add the stay-context contact columns on a re-run against an
-- already-created table (create-if-not-exists above is a no-op then).
alter table public.reservation_occupants add column if not exists phone text;
alter table public.reservation_occupants add column if not exists email text;

-- Exactly one PRIMARY occupant per reservation.
create unique index if not exists reservation_occupants_one_primary_uidx
  on public.reservation_occupants (reservation_id) where role = 'primary';

create index if not exists reservation_occupants_hotel_idx on public.reservation_occupants(hotel_id);
create index if not exists reservation_occupants_reservation_idx on public.reservation_occupants(reservation_id);
create index if not exists reservation_occupants_guest_idx on public.reservation_occupants(guest_id);

drop trigger if exists set_reservation_occupants_updated_at on public.reservation_occupants;
create trigger set_reservation_occupants_updated_at
  before update on public.reservation_occupants
  for each row execute function public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. RLS — mirror reservation_guests (member read/write); the canonical writes
--    still flow through the SECURITY DEFINER RPC, which validates the actor.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.reservation_occupants enable row level security;
drop policy if exists "members can select reservation occupants" on public.reservation_occupants;
create policy "members can select reservation occupants" on public.reservation_occupants
  for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "members can insert reservation occupants" on public.reservation_occupants;
create policy "members can insert reservation occupants" on public.reservation_occupants
  for insert to authenticated with check (public.is_hotel_member(hotel_id));
drop policy if exists "members can update reservation occupants" on public.reservation_occupants;
create policy "members can update reservation occupants" on public.reservation_occupants
  for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
drop policy if exists "members can delete reservation occupants" on public.reservation_occupants;
create policy "members can delete reservation occupants" on public.reservation_occupants
  for delete to authenticated using (public.is_hotel_member(hotel_id));

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Helper: record ONE occupant's context (upsert by (reservation_id,guest_id)).
--    Reads context keys off a jsonb element, falling back to the supplied
--    defaults. NEVER fabricates a child age. SECURITY DEFINER + internal-only.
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
  -- A child is never the primary; a primary is always adult-0.
  if v_role = 'primary' then v_kind := 'adult'; v_ordinal := 0; v_slot := 'adult-0'; end if;
  -- Age only makes sense for a child; drop a stray adult age.
  if v_kind <> 'child' then v_age := null; end if;

  insert into public.reservation_occupants (
    hotel_id, reservation_id, guest_id, role, kind, ordinal, slot_key, age_at_checkin, nationality, date_of_birth, phone, email
  ) values (
    p_hotel_id, p_reservation_id, p_guest_id, v_role, v_kind, v_ordinal, v_slot, v_age, v_nat, v_dob, v_phone, v_email
  )
  on conflict (reservation_id, guest_id) do update
    set role = excluded.role,
        kind = excluded.kind,
        ordinal = excluded.ordinal,
        slot_key = excluded.slot_key,
        age_at_checkin = excluded.age_at_checkin,
        nationality = excluded.nationality,
        date_of_birth = excluded.date_of_birth,
        phone = excluded.phone,
        email = excluded.email;
end;
$$;

revoke all on function public.pms_record_occupant_context(uuid, uuid, uuid, jsonb, text, text, integer, text) from public, anon;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Recreate create_pms_reservation — SAME 19-arg signature. Verbatim from
--    20260721160000 (role gate + policy) with occupant-context persistence added:
--    the primary's context (from p_guest) and each accompanying element's context
--    are recorded into reservation_occupants. An accompanying element with no
--    explicit ordinal/slot gets a deterministic sequential adult/child slot.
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
      g_id := public.pms_find_or_create_guest(
        p_hotel_id, nullif(elem->>'guest_id', '')::uuid, elem, false, false, false);
      if g_id <> v_primary then
        insert into public.reservation_guests (hotel_id, reservation_id, guest_id)
        values (p_hotel_id, v_res, g_id)
        on conflict (reservation_id, guest_id) do nothing;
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

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Recreate pms_rebuild_reservation_stay — VERBATIM from 202607170004 (the
--    authoritative version with registration-lock / DRAFT-card / archive logic)
--    plus a final pass that mirrors reservation_occupants.kind/age onto
--    stay_guests: a child WITH a known age becomes role='CHILD' (age set); an
--    ageless child or an adult stays ACCOMPANYING (so stay_guests_child_age_check
--    never trips). Do NOT rebase this on an older definition.
-- ─────────────────────────────────────────────────────────────────────────────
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
      -- COMPLETED/VERIFIED archived history must never be reactivated or
      -- rewritten automatically.
      if exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status in ('COMPLETED', 'VERIFIED')
      ) then
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'reactivate';
      end if;
      update public.room_stays set status = v_rs_status where id = v_active;
      -- Restore the matching REMOVED occupants IN PLACE (one per current guest,
      -- preferring the row that carries a guest card) so existing DRAFT cards
      -- stay attached with stable ids instead of being orphaned by a duplicate
      -- stay_guest. Roles/payer/status are set here; the reconciliation below is
      -- then a no-op for them.
      with wanted as (
        select res.primary_guest_id as guest_id
        union
        select rg.guest_id from public.reservation_guests rg where rg.reservation_id = res.id
      ),
      ranked as (
        select sg.id,
               row_number() over (
                 partition by sg.guest_id
                 order by (case when exists (
                                  select 1 from public.guest_cards gc where gc.stay_guest_id = sg.id
                                ) then 0 else 1 end),
                          sg.created_at desc, sg.id
               ) as rn
        from public.stay_guests sg
        join wanted w on w.guest_id = sg.guest_id
        where sg.room_stay_id = v_active and sg.occupant_status = 'REMOVED'
      )
      update public.stay_guests sg
      set occupant_status = v_occ_status,
          role = case when sg.guest_id = res.primary_guest_id then 'PRIMARY' else 'ACCOMPANYING' end,
          is_payer = (sg.guest_id = res.primary_guest_id),
          arrival_date = res.check_in,
          departure_date = res.check_out
      from ranked
      where sg.id = ranked.id and ranked.rn = 1;
    else
      insert into public.room_stays (hotel_id, reservation_id, room_id, check_in, check_out, status)
      values (p_hotel_id, res.id, res.room_id, res.check_in, res.check_out, v_rs_status)
      returning id into v_active;
    end if;
  else
    -- A date change that would invalidate a COMPLETED/VERIFIED card is rejected.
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
    -- A room change on a stay that holds COMPLETED/VERIFIED registration would
    -- silently rewrite the historical room of legal records → reject. (A move
    -- that keeps the same room, or a stay with only DRAFT cards, is allowed.)
    if (v_active_room is distinct from res.room_id) then
      if exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status in ('COMPLETED', 'VERIFIED')
      ) then
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'room_change';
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

  -- Mirror occupant CONTEXT (kind/age) from reservation_occupants onto the active
  -- accompanying occupants: a child WITH a known age becomes CHILD (age set);
  -- an ageless child or an adult stays ACCOMPANYING (so the child-age constraint
  -- never trips). The primary is left as PRIMARY.
  update public.stay_guests sg
  set role = case when ro.kind = 'child' and ro.age_at_checkin is not null then 'CHILD' else 'ACCOMPANYING' end,
      age_at_checkin = ro.age_at_checkin
  from public.reservation_occupants ro
  where ro.reservation_id = res.id
    and ro.guest_id = sg.guest_id
    and ro.role <> 'primary'
    and sg.room_stay_id = v_active
    and sg.occupant_status <> 'REMOVED'
    and sg.role <> 'PRIMARY';

end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Deterministic backfill for existing reservations. Primary → adult-0.
--    Each accompanying guest → an ordered accompanying ADULT (child ages are
--    NEVER invented). Only fills gaps; never overwrites an existing context row.
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.reservation_occupants (hotel_id, reservation_id, guest_id, role, kind, ordinal, slot_key)
select r.hotel_id, r.id, r.primary_guest_id, 'primary', 'adult', 0, 'adult-0'
from public.reservations r
where not exists (
  select 1 from public.reservation_occupants ro
  where ro.reservation_id = r.id and ro.guest_id = r.primary_guest_id
)
on conflict (reservation_id, guest_id) do nothing;

insert into public.reservation_occupants (hotel_id, reservation_id, guest_id, role, kind, ordinal, slot_key)
select x.hotel_id, x.reservation_id, x.guest_id, 'accompanying', 'adult', x.ord, 'adult-' || x.ord
from (
  select rg.hotel_id, rg.reservation_id, rg.guest_id,
         row_number() over (partition by rg.reservation_id order by rg.id) as ord
  from public.reservation_guests rg
) x
where not exists (
  select 1 from public.reservation_occupants ro
  where ro.reservation_id = x.reservation_id and ro.guest_id = x.guest_id
)
  and not exists (
  select 1 from public.reservation_occupants ro2
  where ro2.reservation_id = x.reservation_id and ro2.slot_key = 'adult-' || x.ord
)
on conflict do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Capability registration + probe (monotonic; verified by real objects).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.has_reservation_occupant_context()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (to_regclass('public.reservation_occupants') is not null)
     and (to_regprocedure('public.pms_record_occupant_context(uuid, uuid, uuid, jsonb, text, text, integer, text)') is not null);
$$;
revoke all on function public.has_reservation_occupant_context() from public, anon;
grant execute on function public.has_reservation_occupant_context() to authenticated, service_role;

do $$
begin
  if to_regclass('public.application_capabilities') is not null then
    insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
      ('reservation_occupant_context', 1, '20260725130000_reservation_occupant_context.sql')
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
