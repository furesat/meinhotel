-- ═══════════════════════════════════════════════════════════════════════════
-- Front-office authorization hardening — CORRECTIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- Follow-up to 20260721054426_front_office_role_authorization_hardening.sql.
-- Closes the remaining SECURITY-DEFINER-RPC / RLS bypasses found in review:
--
--   A. Reservation creation was gated by membership only inside the create RPC;
--      the INSERT trigger skipped role enforcement in the RPC path. Now the
--      create/edit RPCs require an exact role AND the trigger enforces the role
--      in EVERY path (direct Data API and inside the SECURITY DEFINER RPC).
--   B. Direct `insert into reservations` (authenticated) is removed — creation
--      flows only through create_pms_reservation / create_public_booking.
--   C. `transition_pms_reservation(..., 'checked_out', ...)` could bypass the
--      balance gate / override audit. Checkout now requires a transaction-local
--      marker that is set ONLY inside checkout_reservation.
--   D. `folio_entries` had a membership-wide INSERT policy (housekeeping/staff
--      could post charges). Now role-aware: charges = o/m/fo/accounting,
--      corrections = o/m/accounting.
--   E. Draft invoices / items had membership-wide INSERT/UPDATE/DELETE. Now
--      role-aware (o/m/fo/accounting for draft writes; issue/credit stay
--      o/m/accounting via the existing RPC triggers + immutability triggers).
--   F. Bulk housekeeping looped a per-room RPC → partial commits. New atomic
--      set_rooms_housekeeping_status(uuid, uuid[], text) is all-or-nothing.
--   G. Direct `update reservations` (authenticated, incl. accounting) removed;
--      edits flow only through update_pms_reservation and are gated to o/m/fo.
--   H. Capability upserts used `= excluded.version` → a re-run of an OLDER
--      migration could DOWNGRADE the version. Now monotonic via greatest().
--   I. Registers the corrections capability so the app can require it.
--
-- Idempotent. PG16/17-safe. Applied MANUALLY in the Supabase SQL editor AFTER
-- 202607170008 → 20260719133927 → 20260720102851 → 20260720142531 →
-- 20260721054426. Never applied to production as part of testing.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ═════════════════════════════════════════════════════════════════════════════
-- 0. Prerequisite fail-fast — refuse to run out of order (typed marker so the
--    app / operator sees exactly which earlier migration is missing).
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regprocedure('public.has_hotel_role(uuid, text[])') is null then
    raise exception 'migration_prerequisite_missing: has_hotel_role(uuid, text[]) — apply 20260720142531_front_office_role_authorization.sql first';
  end if;
  if to_regprocedure('public.enforce_reservation_authz()') is null then
    raise exception 'migration_prerequisite_missing: enforce_reservation_authz — apply 20260721054426_front_office_role_authorization_hardening.sql first';
  end if;
  if to_regprocedure('public.checkout_reservation(uuid, uuid, boolean, text)') is null then
    raise exception 'migration_prerequisite_missing: checkout_reservation(uuid,uuid,boolean,text) — apply 202607170008_invoice_folio_reconciliation.sql first';
  end if;
  if not exists (select 1 from pg_proc where proname = 'create_pms_reservation') then
    raise exception 'migration_prerequisite_missing: create_pms_reservation — apply 202607170002_pms_reservation_transactions.sql first';
  end if;
  if not exists (select 1 from pg_proc where proname = 'update_pms_reservation') then
    raise exception 'migration_prerequisite_missing: update_pms_reservation — apply 202607170002_pms_reservation_transactions.sql first';
  end if;
  if to_regclass('public.application_capabilities') is null then
    raise exception 'migration_prerequisite_missing: application_capabilities — apply 20260721054426_front_office_role_authorization_hardening.sql first';
  end if;
  if to_regclass('public.folio_entries') is null then
    raise exception 'migration_prerequisite_missing: folio_entries — apply 202606200010_phase_10_1_folio_ops.sql first';
  end if;
  if to_regclass('public.invoices') is null or to_regclass('public.invoice_items') is null then
    raise exception 'migration_prerequisite_missing: invoices/invoice_items — apply 202606200003_invoicing.sql first';
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- A. Reservation-create/edit role gate (defense in depth: RPC + trigger)
-- ═════════════════════════════════════════════════════════════════════════════
-- Exact role helper reused by create_pms_reservation and update_pms_reservation.
-- Trusted backend (no JWT subject: service-role / migration) is exempt, so the
-- public booking RPC (create_public_booking, run via the service-role client)
-- and system jobs keep working.
create or replace function public.pms_require_reservation_role(p_hotel_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  -- Preserve the membership rejection (PT401) for a non-member / null tenant,
  -- THEN enforce the exact create role (accounting/housekeeping/staff members
  -- are rejected here even though they are members).
  perform public.pms_require_hotel_member(p_hotel_id);
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then
    raise exception 'reservation_create_forbidden' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.pms_require_reservation_role(uuid) from public, anon;
grant execute on function public.pms_require_reservation_role(uuid) to authenticated, service_role;

-- Recreate create_pms_reservation VERBATIM (body unchanged) with the opening
-- membership check replaced by the exact role check. Everything else — guest
-- find/create, duplicate/conflict/sellability checks, stay rebuild — is byte-for
-- -byte identical to the historical definition.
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
$function$;

-- Tighten the edit RPC to the same exact role gate. update_pms_reservation is
-- recreated by replacing ONLY its opening membership check; the body is fetched
-- and re-applied unchanged below via a DO block so the SET clause never drifts.
do $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'update_pms_reservation'
  limit 1;

  -- Swap the membership-only guard for the exact role guard. If the historical
  -- guard is not present verbatim (already patched), leave the function as-is.
  if position('perform public.pms_require_hotel_member(p_hotel_id);' in v_def) > 0 then
    v_def := replace(
      v_def,
      'perform public.pms_require_hotel_member(p_hotel_id);',
      'perform public.pms_require_reservation_role(p_hotel_id);'
    );
    execute v_def;
  end if;
end $$;

-- The reservation authorization trigger, hardened:
--   * INSERT: enforce the create role in EVERY path (keyed on the real end user
--     via auth.uid()), so a direct create_pms_reservation call by a
--     housekeeping/staff member is rejected even though current_user is the
--     function owner inside the SECURITY DEFINER RPC.
--   * checked_out: only reachable through checkout_reservation, which sets a
--     transaction-local marker; a direct transition_pms_reservation('checked_out')
--     has no marker and is rejected.
--   * every other RPC-path update (lifecycle OR benign edits like notes/board)
--     requires owner/manager/front_office — accounting can no longer edit
--     reservations through the edit RPC.
create or replace function public.enforce_reservation_authz()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_lifecycle boolean;
begin
  -- Trusted backend (service-role / migration / system): no JWT subject.
  if v_uid is null then
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    -- Reservations are created ONLY through create_pms_reservation (staff) or
    -- create_public_booking (service-role → auth.uid() null → exempt above).
    -- Enforce the role in EVERY path so a direct RPC call is gated too.
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office']) then
      raise exception 'reservation_create_forbidden' using errcode = '42501';
    end if;
    return NEW;
  end if;

  -- UPDATE: did a lifecycle / security-sensitive column change?
  v_lifecycle :=
       (NEW.status is distinct from OLD.status)
    or (NEW.room_id is distinct from OLD.room_id)
    or (NEW.check_in is distinct from OLD.check_in)
    or (NEW.check_out is distinct from OLD.check_out)
    or (NEW.checked_in_at is distinct from OLD.checked_in_at)
    or (NEW.checked_out_at is distinct from OLD.checked_out_at)
    or (NEW.cancelled_at is distinct from OLD.cancelled_at)
    or (NEW.cancellation_reason_id is distinct from OLD.cancellation_reason_id)
    or (NEW.cancellation_note is distinct from OLD.cancellation_note)
    or (NEW.folio_locked is distinct from OLD.folio_locked)
    or (NEW.primary_guest_id is distinct from OLD.primary_guest_id)
    or (NEW.adults is distinct from OLD.adults)
    or (NEW.children is distinct from OLD.children);

  -- Direct Data API path: lifecycle columns are OFF LIMITS — use the RPCs.
  if current_user in ('authenticated', 'anon') then
    if v_lifecycle then
      raise exception 'direct_update_forbidden' using errcode = 'PT403';
    end if;
    return NEW; -- benign direct change (e.g. notes) still governed by RLS
  end if;

  -- RPC path (SECURITY DEFINER owner context): enforce the role for the specific
  -- mutation, keyed on the REAL user, so a direct RPC invocation is gated too.

  -- Folio lock/unlock only (no status/room/date change): owner/manager/accounting.
  if (NEW.folio_locked is distinct from OLD.folio_locked)
     and (NEW.status is not distinct from OLD.status)
     and (NEW.room_id is not distinct from OLD.room_id)
     and (NEW.check_in is not distinct from OLD.check_in)
     and (NEW.check_out is not distinct from OLD.check_out) then
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
    return NEW;
  end if;

  -- Checkout: reachable ONLY through checkout_reservation, which sets the
  -- transaction-local marker below. A direct transition_pms_reservation(...,
  -- 'checked_out', ...) has no marker → rejected. The role union is the same as
  -- before (checkout_reservation refines normal vs override internally).
  if (NEW.status is distinct from OLD.status) and NEW.status = 'checked_out' then
    if current_setting('app.checkout_via_rpc', true) is distinct from 'on' then
      raise exception 'checkout_must_use_checkout_rpc' using errcode = '42501';
    end if;
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
    return NEW;
  end if;

  -- Every other RPC-path update — lifecycle (check-in, cancel, no-show, confirm,
  -- room/date/occupancy/guest edits) OR benign edits (notes, board/rate/agency/
  -- market/segment/source/rate_plan) via update_pms_reservation: owner/manager/
  -- front_office. Accounting is intentionally excluded from reservation edits.
  if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office']) then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  return NEW;
end;
$function$;

-- ═════════════════════════════════════════════════════════════════════════════
-- B + G. Remove the direct reservation INSERT / UPDATE policies. Creation and
--        edits flow ONLY through the SECURITY DEFINER RPCs (which bypass RLS);
--        the SELECT policy is retained. Any legacy insert/update policies from
--        earlier migrations are dropped for good measure.
-- ═════════════════════════════════════════════════════════════════════════════
drop policy if exists "role members can insert reservations" on public.reservations;
drop policy if exists "role members can update reservations" on public.reservations;
drop policy if exists "members can insert reservations" on public.reservations;
drop policy if exists "members can update reservations" on public.reservations;
drop policy if exists "hotel members manage reservations" on public.reservations;

-- ═════════════════════════════════════════════════════════════════════════════
-- C. Checkout marker — set ONLY inside checkout_reservation. Recreated verbatim
--    from the hardening migration with the marker set immediately before the
--    checked-out transition and cleared immediately after.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.checkout_reservation(p_hotel_id uuid, p_reservation_id uuid, p_allow_balance_due boolean, p_override_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_res public.reservations%rowtype; v_open integer; v_currency text; v_role text; v_reason text:=nullif(btrim(coalesce(p_override_reason,'')), ''); v_result jsonb;
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'invoice_forbidden' using errcode='PT401'; end if;
  select * into v_res from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'invoice_not_found' using errcode='PT404'; end if;
  v_open := (public.calculate_reservation_balance(p_hotel_id,p_reservation_id)->>'open_cents')::integer;
  if v_open > 0 then
    if not coalesce(p_allow_balance_due,false) then raise exception 'checkout_balance_due' using errcode='PT443', detail=v_open::text; end if;
    if v_reason is null then raise exception 'checkout_override_reason_required' using errcode='PT400'; end if;
    select role into v_role from public.hotel_members where hotel_id=p_hotel_id and user_id=auth.uid();
    if v_role is null or v_role not in ('owner','manager','accounting') then raise exception 'checkout_override_forbidden' using errcode='PT403'; end if;
    select coalesce((select currency from public.invoices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and status='issued' and type='invoice' order by issued_at desc limit 1),(select currency from public.hotels where id=p_hotel_id)) into v_currency;
    if nullif(btrim(v_currency),'') is null then raise exception 'invoice_snapshot_incomplete' using errcode='PT422', detail='currency'; end if;
    insert into public.checkout_balance_overrides(hotel_id,reservation_id,open_balance_cents,currency,reason,authorized_by) values(p_hotel_id,p_reservation_id,v_open,v_currency,v_reason,auth.uid());
  else
    -- Normal checkout: owner/manager/front_office (never accounting-only).
    select role into v_role from public.hotel_members where hotel_id=p_hotel_id and user_id=auth.uid();
    if v_role is null or v_role not in ('owner','manager','front_office') then raise exception 'rpc_role_forbidden' using errcode='PT403'; end if;
  end if;
  -- Authorize the checked-out transition for THIS transaction only. The marker
  -- is local (reverts at commit/rollback) and is NEVER derived from a caller
  -- parameter — it is the sole proof the transition came through this wrapper.
  perform set_config('app.checkout_via_rpc', 'on', true);
  v_result:=public.transition_pms_reservation(p_hotel_id,p_reservation_id,'checked_out',null,null);
  perform set_config('app.checkout_via_rpc', 'off', true);
  return v_result || jsonb_build_object('open_cents',v_open);
end $function$;

-- ═════════════════════════════════════════════════════════════════════════════
-- D. Folio entries — role-aware. All folio entries are inserted directly by the
--    authenticated app (no server-side generator), so a single INSERT policy +
--    an auth.uid()-keyed trigger fully governs them. Append-only UPDATE/DELETE
--    protection is unchanged (enforce_folio_entries_append_only).
-- ═════════════════════════════════════════════════════════════════════════════
drop policy if exists "members can insert folio entries" on public.folio_entries;
drop policy if exists "role members can insert folio entries" on public.folio_entries;
create policy "role members can insert folio entries"
  on public.folio_entries for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));

create or replace function public.enforce_folio_authz()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  -- Trusted backend (service-role / migration): no JWT subject.
  if v_uid is null then
    return NEW;
  end if;
  -- Corrections / adjustments (refund, discount, transfer, split, void,
  -- correction, adjustment) are accounting-grade: owner/manager/accounting.
  if coalesce(NEW.entry_type, 'charge') in ('refund','discount','transfer','split','void','correction','adjustment') then
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
      raise exception 'folio_direct_insert_forbidden' using errcode = '42501', detail = 'correction';
    end if;
  else
    -- Normal charges (and any charge-class entry): owner/manager/front_office/accounting.
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office','accounting']) then
      raise exception 'folio_direct_insert_forbidden' using errcode = '42501', detail = 'charge';
    end if;
  end if;
  return NEW;
end;
$function$;

drop trigger if exists enforce_folio_authz on public.folio_entries;
create trigger enforce_folio_authz
  before insert on public.folio_entries
  for each row execute function public.enforce_folio_authz();

-- ═════════════════════════════════════════════════════════════════════════════
-- E. Draft invoices / items — role-aware. Replaces the membership-wide
--    INSERT/UPDATE/DELETE policies with owner/manager/front_office/accounting.
--    Issue (draft→issued) and credit-note creation remain owner/manager/
--    accounting via enforce_invoice_authz; issued invoices/items remain
--    immutable via the existing immutability triggers. A typed-error trigger
--    gives a clear message on the direct-API path for low-privilege roles.
-- ═════════════════════════════════════════════════════════════════════════════
drop policy if exists "members can insert invoices" on public.invoices;
drop policy if exists "members can update invoices" on public.invoices;
drop policy if exists "members can delete invoices" on public.invoices;
drop policy if exists "role members can insert invoices" on public.invoices;
drop policy if exists "role members can update invoices" on public.invoices;
drop policy if exists "role members can delete invoices" on public.invoices;
create policy "role members can insert invoices"
  on public.invoices for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));
create policy "role members can update invoices"
  on public.invoices for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));
create policy "role members can delete invoices"
  on public.invoices for delete to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));

drop policy if exists "members can insert invoice items" on public.invoice_items;
drop policy if exists "members can update invoice items" on public.invoice_items;
drop policy if exists "members can delete invoice items" on public.invoice_items;
drop policy if exists "role members can insert invoice items" on public.invoice_items;
drop policy if exists "role members can update invoice items" on public.invoice_items;
drop policy if exists "role members can delete invoice items" on public.invoice_items;
create policy "role members can insert invoice items"
  on public.invoice_items for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));
create policy "role members can update invoice items"
  on public.invoice_items for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));
create policy "role members can delete invoice items"
  on public.invoice_items for delete to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));

-- Typed-error trigger for draft invoice writes on the direct-API path (the RLS
-- above is the hard gate; this yields a clear code instead of a generic RLS
-- violation). Keyed on the real user; RPC-generated writes run as the owner and
-- carry auth.uid() = the real actor, which is already o/m/accounting for
-- issue/credit, so this never blocks them.
create or replace function public.enforce_invoice_draft_role()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid(); v_hotel uuid := coalesce(NEW.hotel_id, OLD.hotel_id);
begin
  if v_uid is null then
    return coalesce(NEW, OLD);
  end if;
  if not public.has_hotel_role(v_hotel, array['owner','manager','front_office','accounting']) then
    raise exception 'invoice_draft_forbidden' using errcode = '42501';
  end if;
  return coalesce(NEW, OLD);
end;
$function$;

drop trigger if exists enforce_invoice_draft_role on public.invoices;
create trigger enforce_invoice_draft_role
  before insert or update or delete on public.invoices
  for each row execute function public.enforce_invoice_draft_role();

create or replace function public.enforce_invoice_item_role()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid(); v_hotel uuid := coalesce(NEW.hotel_id, OLD.hotel_id);
begin
  if v_uid is null then
    return coalesce(NEW, OLD);
  end if;
  if not public.has_hotel_role(v_hotel, array['owner','manager','front_office','accounting']) then
    raise exception 'invoice_item_forbidden' using errcode = '42501';
  end if;
  return coalesce(NEW, OLD);
end;
$function$;

drop trigger if exists enforce_invoice_item_role on public.invoice_items;
create trigger enforce_invoice_item_role
  before insert or update or delete on public.invoice_items
  for each row execute function public.enforce_invoice_item_role();

-- ═════════════════════════════════════════════════════════════════════════════
-- F. Atomic batch housekeeping — one transaction, all-or-nothing. Replaces the
--    per-room loop in the app. Rejects null/empty, dedupes, validates the status
--    once, verifies EVERY room belongs to the hotel, locks deterministically,
--    updates in one statement, and returns the exact updated ids + count.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.set_rooms_housekeeping_status(p_hotel_id uuid, p_room_ids uuid[], p_status text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ids uuid[];
  v_expected integer;
  v_found integer;
  v_updated uuid[];
begin
  if auth.uid() is null then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','housekeeping']) then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  if p_status not in ('clean','dirty','inspected','out_of_order') then
    raise exception 'room_field_update_forbidden' using errcode = 'PT400', detail = 'invalid_status';
  end if;
  if p_room_ids is null or array_length(p_room_ids, 1) is null then
    raise exception 'batch_housekeeping_failed' using errcode = 'PT400', detail = 'empty';
  end if;

  -- Dedupe while dropping nulls; count what the caller actually asked for.
  select array_agg(distinct rid) into v_ids
  from unnest(p_room_ids) as t(rid)
  where rid is not null;
  if v_ids is null or array_length(v_ids, 1) is null then
    raise exception 'batch_housekeeping_failed' using errcode = 'PT400', detail = 'empty';
  end if;
  v_expected := array_length(v_ids, 1);

  -- Lock the target rows deterministically (by id) to avoid deadlocks under
  -- concurrent batches, and confirm EVERY requested room exists in this hotel.
  select count(*) into v_found
  from (
    select id from public.rooms
    where hotel_id = p_hotel_id and id = any(v_ids)
    order by id
    for update
  ) locked;
  if v_found <> v_expected then
    -- At least one room is foreign to this hotel or does not exist → roll back
    -- the WHOLE batch (nothing is updated).
    raise exception 'batch_housekeeping_failed' using errcode = 'PT404', detail = 'unknown_or_foreign_room';
  end if;

  -- Single all-or-nothing update (column-safe: only the housekeeping status).
  with upd as (
    update public.rooms
       set housekeeping_status = p_status
     where hotel_id = p_hotel_id and id = any(v_ids)
    returning id
  )
  select array_agg(id) into v_updated from upd;

  return jsonb_build_object(
    'updated', coalesce(array_length(v_updated, 1), 0),
    'room_ids', coalesce(to_jsonb(v_updated), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.set_rooms_housekeeping_status(uuid, uuid[], text) from public, anon;
grant execute on function public.set_rooms_housekeeping_status(uuid, uuid[], text) to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- H. Capability monotonicity — never downgrade. Re-register this migration's
--    capability rows with greatest() so re-running an OLDER migration afterwards
--    cannot lower the version; metadata (installed_at / migration) is only
--    advanced when the version actually increases.
-- ═════════════════════════════════════════════════════════════════════════════

-- Bump the hardening capability to 2 (corrections applied) — monotonic.
insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('front_office_role_authorization_hardening', 2, '20260721160000_front_office_authz_hardening_corrections.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case
        when excluded.capability_version > public.application_capabilities.capability_version then now()
        else public.application_capabilities.installed_at end,
      installed_by_migration = case
        when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration
        else public.application_capabilities.installed_by_migration end;

-- Register the corrections capability itself (monotonic).
insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('front_office_authz_hardening_corrections', 1, '20260721160000_front_office_authz_hardening_corrections.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case
        when excluded.capability_version > public.application_capabilities.capability_version then now()
        else public.application_capabilities.installed_at end,
      installed_by_migration = case
        when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration
        else public.application_capabilities.installed_by_migration end;

-- ═════════════════════════════════════════════════════════════════════════════
-- I. Capability probe — roleAuthorization advances to v3 ONLY when the
--    corrective objects EXIST (verified by exact signature/schema, not name):
--      * pms_require_reservation_role(uuid)
--      * set_rooms_housekeeping_status(uuid, uuid[], text)
--      * the enforce_folio_authz trigger on folio_entries
--      * the corrections capability row (>= 1)
--    Availability is verified against the ACTUAL objects; the version is read
--    from the registry (0 if absent).
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.front_office_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with v as (select capability_key, capability_version from public.application_capabilities)
  select jsonb_build_object(
    'reservationCommands', jsonb_build_object('available', true, 'version', 1),
    'roleAuthorization', jsonb_build_object(
      'available',
        exists (select 1 from pg_proc where proname='has_hotel_role')
        and exists (select 1 from pg_proc where proname='delete_pristine_reservation')
        and exists (select 1 from pg_proc where proname='enforce_reservation_authz')
        -- corrective objects, verified by exact signature/attachment:
        and to_regprocedure('public.pms_require_reservation_role(uuid)') is not null
        and to_regprocedure('public.set_rooms_housekeeping_status(uuid, uuid[], text)') is not null
        and exists (
          select 1 from pg_trigger t
          where t.tgrelid = 'public.folio_entries'::regclass
            and t.tgname = 'enforce_folio_authz' and not t.tgisinternal
        ),
      'version', case
        when exists (select 1 from v where capability_key='front_office_authz_hardening_corrections') then 3
        when exists (select 1 from v where capability_key='front_office_role_authorization_hardening') then 2
        else coalesce((select capability_version from v where capability_key='front_office_role_authorization'), 0)
      end
    ),
    'checkoutBalanceOverride', jsonb_build_object(
      'available',
        (to_regclass('public.checkout_balance_overrides') is not null)
        and exists (select 1 from pg_proc where proname='checkout_reservation' and pronargs=4),
      'version', coalesce((select capability_version from v where capability_key='checkout_balance_override'), 0)
    ),
    'invoiceReconciliationV2', jsonb_build_object(
      'available',
        exists (select 1 from pg_proc where proname='issue_invoice')
        and exists (select 1 from pg_proc where proname='create_credit_note')
        and (to_regclass('public.invoice_items') is not null)
        and exists (select 1 from pg_attribute where attrelid='public.invoices'::regclass and attname='stay_check_in' and not attisdropped),
      'version', coalesce((select capability_version from v where capability_key='invoice_folio_reconciliation'), 0)
    ),
    'viewProfilesPersistence', jsonb_build_object(
      'available', (to_regclass('public.user_view_profiles') is not null),
      'version', coalesce((select capability_version from v where capability_key='view_profiles'), 0)
    )
  );
$$;

revoke all on function public.front_office_capabilities() from public, anon;
grant execute on function public.front_office_capabilities() to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- Migration-owned authorization manifest. This is the SINGLE SQL-side source of
-- the role set the database enforces for each sensitive permission (the same
-- hardcoded arrays the triggers/RPCs use). A DB-backed test reads this and
-- asserts it equals the canonical TypeScript PERMISSION_MATRIX, so a change to
-- EITHER layer that is not mirrored in the other FAILS — no silent drift.
create or replace function public.front_office_authz_manifest()
returns jsonb
language sql
immutable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'reservation.create',        jsonb_build_array('owner','manager','front_office'),
    'reservation.edit',          jsonb_build_array('owner','manager','front_office'),
    'reservation.check_in',      jsonb_build_array('owner','manager','front_office'),
    'reservation.check_out',     jsonb_build_array('owner','manager','front_office'),
    'reservation.cancel',        jsonb_build_array('owner','manager','front_office'),
    'reservation.no_show',       jsonb_build_array('owner','manager','front_office'),
    'reservation.hard_delete',   jsonb_build_array('owner','manager'),
    'room.update_housekeeping',  jsonb_build_array('owner','manager','front_office','housekeeping'),
    'folio.add_charge',          jsonb_build_array('owner','manager','front_office','accounting'),
    'folio.lock',                jsonb_build_array('owner','manager','accounting'),
    'folio.unlock',              jsonb_build_array('owner','manager','accounting'),
    'payment.create',            jsonb_build_array('owner','manager','front_office','accounting'),
    'payment.refund',            jsonb_build_array('owner','manager','accounting'),
    'invoice.create_draft',      jsonb_build_array('owner','manager','front_office','accounting'),
    'invoice.edit_draft',        jsonb_build_array('owner','manager','front_office','accounting'),
    'invoice.issue',             jsonb_build_array('owner','manager','accounting'),
    'invoice.credit',            jsonb_build_array('owner','manager','accounting'),
    'checkout.override_balance', jsonb_build_array('owner','manager','accounting'),
    'view_profile.hotel_manage', jsonb_build_array('owner','manager')
  );
$$;

revoke all on function public.front_office_authz_manifest() from public, anon;
grant execute on function public.front_office_authz_manifest() to authenticated, service_role;

commit;
