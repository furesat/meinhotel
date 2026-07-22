-- ═══════════════════════════════════════════════════════════════════════════
-- Front-office folio SOURCE-ALLOCATION integrity
-- ═══════════════════════════════════════════════════════════════════════════
-- Sixth-round follow-up to 20260721190000_front_office_pos_and_correction_
-- integrity.sql. Closes the remaining shared-source-allocation gap:
--
--   Round 5 gave create_folio_correction and transfer_folio_amount SEPARATE,
--   independent remaining-amount pools. A 100€ charge could therefore be
--   over-allocated (e.g. 80€ refund AND 80€ transfer = 160€ against 100€).
--
--   This migration introduces ONE canonical shared allocation helper,
--   public.pms_folio_source_consumed_cents(hotel, source), that both operations
--   consult under the SAME source-row lock. The consumed amount pools TOGETHER:
--     - refund entries,
--     - discount entries (storno is posted as a discount),
--     - transfer-out (negative) legs.
--   So the remaining allocatable amount of a source is shared: once 80€ is
--   refunded, only 20€ can still be transferred, and vice-versa.
--
--   Additional hardening:
--     - Eligible sources are restricted to genuine CHARGE entries
--       (entry_type = 'charge'); a positive transfer-in leg, a refund/discount,
--       or a payment can never be a correction/transfer source.
--     - The transfer SOURCE window/guest are derived from the original source
--       entry (authoritative); a conflicting caller-supplied value is rejected.
--     - Both operations lock the SAME original source row FOR UPDATE before the
--       shared remaining amount is computed, serializing concurrent allocations.
--     - financialTransactions capability bumped v3 -> v4 (available only when the
--       shared helper exists AND both bodies consult it); anti-downgrade kept.
--
-- Additive, transaction-wrapped, idempotent, PG16-safe, upgrade-safe from the
-- current PR #128 chain. Applied MANUALLY in the Supabase SQL editor AFTER
-- 20260721190000. Never applied to production as part of testing.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ═════════════════════════════════════════════════════════════════════════════
-- 0. Prerequisite fail-fast (exact objects from the v3 POS/correction migration).
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regprocedure('public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text)') is null then
    raise exception 'migration_prerequisite_missing: transfer_folio_amount — apply 20260721190000_front_office_pos_and_correction_integrity.sql first';
  end if;
  if to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is null
     or to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is null then
    raise exception 'migration_prerequisite_missing: folio RPCs — apply 20260721190000 first';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='folio_entries' and column_name='transfer_group_id') then
    raise exception 'migration_prerequisite_missing: folio_entries.transfer_group_id — apply 20260721190000 first';
  end if;
  if to_regclass('public.financial_txn_idempotency') is null
     or to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is null
     or to_regprocedure('public.pms_guest_in_reservation(uuid, uuid, uuid)') is null then
    raise exception 'migration_prerequisite_missing: idempotency registry / guest helper — apply 20260721180000 first';
  end if;
  if to_regprocedure('public.enforce_capability_no_downgrade()') is null then
    raise exception 'migration_prerequisite_missing: enforce_capability_no_downgrade — apply 20260721170000 first';
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Canonical shared allocation helper (internal-only).
-- ═════════════════════════════════════════════════════════════════════════════
-- The single source of truth for "how much of this charge has already been
-- allocated". Corrections (refund/discount; storno is a discount) AND transfer-
-- out legs draw from ONE pool: every entry linked by source_entry_id whose
-- amount is negative. Both amounts are non-positive on disk; their absolute
-- values are summed. Internal-only: the trusted SECURITY DEFINER RPCs invoke it
-- via ownership; a direct authenticated probe is denied.
create or replace function public.pms_folio_source_consumed_cents(p_hotel_id uuid, p_source_entry_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(sum(-e.amount_cents), 0)::integer
  from public.folio_entries e
  where e.hotel_id = p_hotel_id
    and e.source_entry_id = p_source_entry_id
    and e.amount_cents < 0
    and e.entry_type in ('refund', 'discount', 'transfer');
$$;
revoke all on function public.pms_folio_source_consumed_cents(uuid, uuid) from public, anon, authenticated;
grant execute on function public.pms_folio_source_consumed_cents(uuid, uuid) to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Folio correction — charge-only source + SHARED remaining amount (v4).
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.create_folio_correction(
  p_hotel_id uuid, p_reservation_id uuid, p_source_entry_id uuid, p_correction_type text,
  p_amount_cents integer, p_description text, p_posting_date date, p_target_window text,
  p_target_guest_id uuid, p_notes text, p_reason text, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key,''));
  v_reason text := btrim(coalesce(p_reason,''));
  v_win text := coalesce(nullif(btrim(p_target_window),''),'main');
  v_posting date := coalesce(p_posting_date, current_date);
  v_amount integer; v_fp text; v_claim jsonb; v_result jsonb; v_id uuid; v_src public.folio_entries%rowtype;
  v_consumed integer; v_remaining integer;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  -- A correction MUST carry an explicit, human-entered reason (no synthesized default).
  if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'folio_correction_reason_required' using errcode = 'PT400';
  end if;
  -- Corrections are CREDITING operations only. A transfer/split is a separate,
  -- balanced money movement (public.transfer_folio_amount) — never a one-sided
  -- positive correction row here.
  if p_correction_type not in ('refund','discount') then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='correction_type'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='amount'; end if;
  v_amount := -1 * p_amount_cents;  -- a credit is always negative

  if p_source_entry_id is not null then
    -- Lock the ORIGINAL source row so two concurrent allocations (a correction
    -- and a transfer, or two corrections) cannot both pass the shared remaining
    -- check and jointly over-allocate the same charge.
    select * into v_src from public.folio_entries
      where id = p_source_entry_id and hotel_id = p_hotel_id for update;
    if not found then raise exception 'folio_source_invalid' using errcode='PT404', detail='source_entry'; end if;
    if v_src.reservation_id is distinct from p_reservation_id then
      raise exception 'folio_source_invalid' using errcode='PT409', detail='source_reservation'; end if;
    -- Only a genuine CHARGE is an eligible source. A positive transfer-in leg, a
    -- refund/discount, a payment or another correction can never be a source →
    -- a DISTINGUISHABLE typed error (not the generic folio_source_invalid).
    if coalesce(v_src.entry_type,'') <> 'charge' or coalesce(v_src.amount_cents, 0) <= 0 then
      raise exception 'folio_source_not_allocatable' using errcode='PT422', detail='source_not_correctable'; end if;
    -- SHARED remaining = original charge − everything already allocated against it
    -- (refund + discount + transfer-out), computed under the row lock above.
    v_consumed := public.pms_folio_source_consumed_cents(p_hotel_id, p_source_entry_id);
    v_remaining := v_src.amount_cents - v_consumed;
    if p_amount_cents > v_remaining then
      raise exception 'folio_correction_exceeds_remaining' using errcode='PT409', detail = v_remaining::text; end if;
  end if;

  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_target_guest_id);
  if p_target_guest_id is not null and not public.pms_guest_in_reservation(p_hotel_id, p_reservation_id, p_target_guest_id) then
    raise exception 'folio_target_guest_invalid' using errcode = 'PT409';
  end if;

  v_fp := md5(jsonb_build_object(
    'op','folio_correction','hotel',p_hotel_id,'reservation',p_reservation_id,
    'type',p_correction_type,'amount',v_amount,'source_entry',p_source_entry_id,
    'description',nullif(btrim(p_description),''),'posting',v_posting,'window',v_win,
    'target_guest',p_target_guest_id,'reason',v_reason
  )::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'folio_correction', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, amount_cents, source_entry_id,
     posting_date, target_window, target_guest_id, notes, audit_note, source, external_ref, created_by)
  values
    (p_hotel_id, p_reservation_id, p_correction_type, p_description, v_amount, p_source_entry_id,
     v_posting, v_win, p_target_guest_id, nullif(btrim(p_notes),''), p_correction_type || ' correction: ' || v_reason,
     'front_desk', 'correction:' || v_key, auth.uid())
  returning id into v_id;
  v_result := jsonb_build_object('folio_entry_id', v_id, 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'folio_correction', v_key, v_result, v_id, array[v_id]);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text) from public, anon, service_role;
grant execute on function public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Net-zero transfer — charge-only source, source-anchored, SHARED pool (v4).
-- ═════════════════════════════════════════════════════════════════════════════
-- The source window/guest are DERIVED from the original charge; a conflicting
-- caller-supplied value is rejected (the source side is not caller-controlled).
create or replace function public.transfer_folio_amount(
  p_hotel_id uuid, p_reservation_id uuid, p_source_entry_id uuid, p_amount_cents integer,
  p_from_window text, p_to_window text, p_from_guest_id uuid, p_to_guest_id uuid,
  p_reason text, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key,''));
  v_reason text := btrim(coalesce(p_reason,''));
  v_posting date := current_date;
  v_src public.folio_entries%rowtype;
  v_from_win text; v_to_win text;
  v_consumed integer; v_remaining integer;
  v_group uuid := gen_random_uuid();
  v_fp text; v_claim jsonb; v_result jsonb; v_desc text;
  v_from_id uuid; v_to_id uuid;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'folio_correction_reason_required' using errcode = 'PT400';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'folio_transfer_invalid' using errcode='PT422', detail='amount'; end if;

  -- Lock the ORIGINAL source charge to serialize concurrent allocations out of it.
  select * into v_src from public.folio_entries
    where id = p_source_entry_id and hotel_id = p_hotel_id for update;
  if not found then raise exception 'folio_transfer_invalid' using errcode='PT404', detail='source_entry'; end if;
  if v_src.reservation_id is distinct from p_reservation_id then
    raise exception 'folio_transfer_invalid' using errcode='PT409', detail='source_reservation'; end if;
  -- Only a genuine CHARGE is transferable; a transfer-in leg / refund / discount
  -- / payment / another correction can never be a transfer source → a
  -- DISTINGUISHABLE typed error (not the generic folio_transfer_invalid).
  if coalesce(v_src.entry_type,'') <> 'charge' or coalesce(v_src.amount_cents, 0) <= 0 then
    raise exception 'folio_source_not_allocatable' using errcode='PT422', detail='source_not_transferable'; end if;

  -- Source window/guest are AUTHORITATIVE from the original charge; a caller that
  -- supplies a conflicting value is rejected (folio_transfer_source_mismatch),
  -- never silently overridden.
  v_from_win := coalesce(nullif(btrim(v_src.target_window),''), 'main');
  if nullif(btrim(p_from_window),'') is not null and btrim(p_from_window) <> v_from_win then
    raise exception 'folio_transfer_source_mismatch' using errcode='PT409', detail='source_window'; end if;
  if p_from_guest_id is not null and p_from_guest_id is distinct from v_src.target_guest_id then
    raise exception 'folio_transfer_source_mismatch' using errcode='PT409', detail='source_guest'; end if;

  v_to_win := coalesce(nullif(btrim(p_to_window),''), 'main');
  -- Source and destination must differ in window OR guest.
  if v_from_win = v_to_win and v_src.target_guest_id is not distinct from p_to_guest_id then
    raise exception 'folio_transfer_same_target' using errcode='PT409'; end if;

  -- The destination guest (when given) must belong to the reservation.
  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_to_guest_id);
  if p_to_guest_id is not null and not public.pms_guest_in_reservation(p_hotel_id, p_reservation_id, p_to_guest_id) then
    raise exception 'folio_transfer_invalid' using errcode='PT409', detail='to_guest'; end if;

  -- SHARED remaining = original charge − everything already allocated against it
  -- (refund + discount + transfer-out), computed under the row lock above.
  v_consumed := public.pms_folio_source_consumed_cents(p_hotel_id, p_source_entry_id);
  v_remaining := v_src.amount_cents - v_consumed;
  if p_amount_cents > v_remaining then
    raise exception 'folio_transfer_exceeds_remaining' using errcode='PT409', detail = v_remaining::text; end if;

  v_fp := md5(jsonb_build_object(
    'op','folio_transfer','hotel',p_hotel_id,'reservation',p_reservation_id,'source',p_source_entry_id,
    'amount',p_amount_cents,'from_window',v_from_win,'to_window',v_to_win,
    'from_guest',v_src.target_guest_id,'to_guest',p_to_guest_id,'reason',v_reason
  )::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'folio_transfer', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  v_desc := coalesce(nullif(btrim(v_src.description),''), 'Transfer');

  -- Source leg: remove the amount from the source window/guest (from the charge).
  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, amount_cents, source_entry_id,
     posting_date, target_window, target_guest_id, audit_note, source, external_ref, transfer_group_id, created_by)
  values
    (p_hotel_id, p_reservation_id, 'transfer', v_desc, -p_amount_cents, p_source_entry_id,
     v_posting, v_from_win, v_src.target_guest_id, 'transfer out: ' || v_reason, 'front_desk', 'transfer:' || v_key || ':out', v_group, auth.uid())
  returning id into v_from_id;

  -- Destination leg: add the amount to the destination window/guest.
  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, amount_cents, source_entry_id,
     posting_date, target_window, target_guest_id, audit_note, source, external_ref, transfer_group_id, created_by)
  values
    (p_hotel_id, p_reservation_id, 'transfer', v_desc, p_amount_cents, p_source_entry_id,
     v_posting, v_to_win, p_to_guest_id, 'transfer in: ' || v_reason, 'front_desk', 'transfer:' || v_key || ':in', v_group, auth.uid())
  returning id into v_to_id;

  v_result := jsonb_build_object(
    'transfer_group_id', v_group, 'from_entry_id', v_from_id, 'to_entry_id', v_to_id,
    'amount_cents', p_amount_cents, 'net_cents', 0, 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'folio_transfer', v_key, v_result, v_from_id, array[v_from_id, v_to_id]);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text) from public, anon, service_role;
grant execute on function public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Capability v4 — available only when the shared allocation helper is wired.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.front_office_has_financial_transaction_objects()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select to_regprocedure('public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is not null
     and to_regprocedure('public.settle_pos_check_room_charge(uuid, uuid, uuid)') is not null
     and to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is not null
     -- v2 idempotency objects
     and to_regclass('public.financial_txn_idempotency') is not null
     and exists (select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid where t.relname='financial_txn_idempotency' and c.conname='financial_txn_idempotency_identity')
     and to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is not null
     and to_regprocedure('public.pms_guest_in_reservation(uuid, uuid, uuid)') is not null
     -- v3 integrity objects
     and to_regprocedure('public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text)') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='folio_entries' and column_name='transfer_group_id')
     and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.pms_guest_in_reservation(uuid, uuid, uuid)'), 'EXECUTE'), false)
     and pg_get_functiondef(to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)')) like '%pos_quantity_invalid%'
     -- v4 shared source-allocation objects: the helper exists, is internal-only,
     -- and BOTH the correction and transfer bodies consult it under the row lock.
     and to_regprocedure('public.pms_folio_source_consumed_cents(uuid, uuid)') is not null
     and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.pms_folio_source_consumed_cents(uuid, uuid)'), 'EXECUTE'), false)
     and pg_get_functiondef(to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)')) like '%pms_folio_source_consumed_cents%'
     and pg_get_functiondef(to_regprocedure('public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text)')) like '%pms_folio_source_consumed_cents%'
     -- the direct folio/payment INSERT policies must still be GONE (postings are RPC-only)
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='folio_entries' and p.polcmd='a')
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='payments' and p.polcmd='a');
$$;
revoke all on function public.front_office_has_financial_transaction_objects() from public, anon;
grant execute on function public.front_office_has_financial_transaction_objects() to authenticated, service_role;

-- Bump the capability to v4 (monotonic; the anti-downgrade trigger allows 3→4).
insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('financial_transaction_hardening', 4, '20260721200000_front_office_folio_source_allocation_integrity.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case when excluded.capability_version > public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
      installed_by_migration = case when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

commit;
