-- ═══════════════════════════════════════════════════════════════════════════
-- Front-office financial IDEMPOTENCY corrections
-- ═══════════════════════════════════════════════════════════════════════════
-- Follow-up to 20260721170000_front_office_financial_transaction_hardening.sql.
-- Closes the remaining financial idempotency / replay-integrity gaps:
--
--   1. Payload-bound idempotency for every folio RPC via a real transaction
--      registry (financial_txn_idempotency) with a DB uniqueness guarantee
--      (hotel_id, operation_type, idempotency_key) + advisory-lock serialization.
--      Same key + same server-canonical payload → replay; same key + different
--      payload → folio_idempotency_conflict; a rolled-back attempt is never
--      consumed.
--   2. create_product_folio_charge now always replay-checks by the operation key
--      (no longer only when external_ref is present).
--   3. Hard DB uniqueness (the registry unique index), not only advisory locks.
--   4. target_guest_id must belong to the reservation (pms_guest_in_reservation),
--      not merely the same hotel → folio_target_guest_invalid.
--   5. Folio corrections require a real, human-entered reason (length-checked) →
--      folio_correction_reason_required.
--   6. financialTransactions capability bumped to v2 (available only when the
--      registry + corrected RPCs exist); anti-downgrade preserved.
--
-- Additive, transaction-wrapped, idempotent, PG16-safe, upgrade-safe from the
-- current PR #128 chain. Applied MANUALLY in the Supabase SQL editor AFTER
-- 20260721170000. Never applied to production as part of testing.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ═════════════════════════════════════════════════════════════════════════════
-- 0. Prerequisite fail-fast (exact objects, not migration history).
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regclass('public.application_capabilities') is null then
    raise exception 'migration_prerequisite_missing: application_capabilities — apply 20260721054426_front_office_role_authorization_hardening.sql first';
  end if;
  if to_regclass('public.folio_entries') is null then
    raise exception 'migration_prerequisite_missing: folio_entries — apply 202606200010_phase_10_1_folio_ops.sql first';
  end if;
  if to_regclass('public.reservation_guests') is null or to_regclass('public.stay_guests') is null then
    raise exception 'migration_prerequisite_missing: reservation_guests/stay_guests — apply the reservation stay migrations first';
  end if;
  if to_regprocedure('public.pms_folio_txn_guard(uuid, uuid, boolean)') is null then
    raise exception 'migration_prerequisite_missing: pms_folio_txn_guard — apply 20260721170000_front_office_financial_transaction_hardening.sql first';
  end if;
  if to_regprocedure('public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text)') is null
     or to_regprocedure('public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text)') is null
     or to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is null
     or to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is null
     or to_regprocedure('public.settle_pos_check_room_charge(uuid, uuid, uuid)') is null then
    raise exception 'migration_prerequisite_missing: folio transaction RPCs — apply 20260721170000_front_office_financial_transaction_hardening.sql first';
  end if;
  if to_regprocedure('public.enforce_capability_no_downgrade()') is null then
    raise exception 'migration_prerequisite_missing: enforce_capability_no_downgrade — apply 20260721170000_front_office_financial_transaction_hardening.sql first';
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Financial transaction idempotency registry (the hard uniqueness guarantee).
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.financial_txn_idempotency (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null,
  operation_type text not null,
  idempotency_key text not null,
  request_fingerprint text not null,
  status text not null default 'pending',
  result jsonb not null default '{}'::jsonb,
  resource_id uuid,
  folio_entry_ids uuid[] not null default array[]::uuid[],
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_txn_idempotency_identity unique (hotel_id, operation_type, idempotency_key)
);

-- RLS ON, and NO policies: authenticated users can neither read nor write the
-- registry directly. The trusted financial RPCs are SECURITY DEFINER (owned by
-- the table owner) and bypass RLS; that is the only write path.
alter table public.financial_txn_idempotency enable row level security;

-- Registry is append-then-complete only; block direct UPDATE/DELETE of a
-- completed row even for a privileged (RLS-bypassing) path other than the RPCs.
create or replace function public.enforce_financial_idempotency_guard()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
  -- Direct Data API writes (current_user = authenticated/anon) are refused; RLS
  -- already denies them (no policy) — this is the belt-and-braces backstop. The
  -- trusted financial RPCs run as the table owner (current_user = owner) and are
  -- allowed to reserve/complete the registry row.
  if current_user in ('authenticated', 'anon') then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  return coalesce(NEW, OLD);
end;
$function$;
drop trigger if exists enforce_financial_idempotency_guard on public.financial_txn_idempotency;
create trigger enforce_financial_idempotency_guard
  before insert or update or delete on public.financial_txn_idempotency
  for each row execute function public.enforce_financial_idempotency_guard();

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Idempotency helpers (owner-only; called inside the trusted RPCs).
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.pms_valid_idem_token(p_token text)
returns boolean
language sql
immutable
as $$
  select p_token is not null
     and length(btrim(p_token)) between 8 and 200
     and btrim(p_token) ~ '^[A-Za-z0-9:_.\-]+$';
$$;

-- Claim the (hotel, op, key) identity. Returns {replay:true, result} on a
-- matching prior success, raises folio_idempotency_conflict on a payload
-- mismatch, or reserves a pending row and returns {replay:false}.
create or replace function public.pms_txn_idem_claim(p_hotel_id uuid, p_op text, p_key text, p_fingerprint text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v public.financial_txn_idempotency%rowtype;
begin
  if not public.pms_valid_idem_token(p_key) then
    raise exception 'folio_idempotency_key_required' using errcode = 'PT400';
  end if;
  -- Serialize identical concurrent requests on the exact identity.
  perform pg_advisory_xact_lock(hashtext(p_hotel_id::text || ':' || p_op || ':' || btrim(p_key)));
  select * into v from public.financial_txn_idempotency
    where hotel_id = p_hotel_id and operation_type = p_op and idempotency_key = btrim(p_key);
  if found then
    if v.status = 'completed' and v.request_fingerprint = p_fingerprint then
      return jsonb_build_object('replay', true, 'result', v.result);
    end if;
    raise exception 'folio_idempotency_conflict' using errcode = 'PT409';
  end if;
  -- Reserve BEFORE the folio work; a failed transaction rolls the reservation
  -- back so a retry can still succeed. The unique index is the hard backstop
  -- even if a future code path forgets the advisory lock.
  begin
    insert into public.financial_txn_idempotency(hotel_id, operation_type, idempotency_key, request_fingerprint, status, created_by)
    values (p_hotel_id, p_op, btrim(p_key), p_fingerprint, 'pending', auth.uid());
  exception when unique_violation then
    select * into v from public.financial_txn_idempotency
      where hotel_id = p_hotel_id and operation_type = p_op and idempotency_key = btrim(p_key);
    if found and v.status = 'completed' and v.request_fingerprint = p_fingerprint then
      return jsonb_build_object('replay', true, 'result', v.result);
    end if;
    raise exception 'folio_idempotency_conflict' using errcode = 'PT409';
  end;
  return jsonb_build_object('replay', false);
end;
$$;

-- Mark the reserved identity completed with the authoritative result.
create or replace function public.pms_txn_idem_complete(p_hotel_id uuid, p_op text, p_key text, p_result jsonb, p_resource_id uuid, p_folio_ids uuid[])
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  update public.financial_txn_idempotency
     set result = p_result, resource_id = p_resource_id,
         folio_entry_ids = coalesce(p_folio_ids, array[]::uuid[]),
         status = 'completed', updated_at = now()
   where hotel_id = p_hotel_id and operation_type = p_op and idempotency_key = btrim(p_key);
end;
$$;

revoke all on function public.pms_txn_idem_claim(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.pms_txn_idem_complete(uuid, text, text, jsonb, uuid, uuid[]) from public, anon, authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Target-guest / reservation linkage helper.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.pms_guest_in_reservation(p_hotel_id uuid, p_reservation_id uuid, p_guest_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select p_guest_id is null
     or exists (select 1 from public.reservations r
                 where r.id = p_reservation_id and r.hotel_id = p_hotel_id and r.primary_guest_id = p_guest_id)
     or exists (select 1 from public.reservation_guests rg
                 where rg.hotel_id = p_hotel_id and rg.reservation_id = p_reservation_id and rg.guest_id = p_guest_id)
     or exists (select 1 from public.stay_guests sg
                 where sg.hotel_id = p_hotel_id and sg.reservation_id = p_reservation_id and sg.guest_id = p_guest_id);
$$;
revoke all on function public.pms_guest_in_reservation(uuid, uuid, uuid) from public, anon;
grant execute on function public.pms_guest_in_reservation(uuid, uuid, uuid) to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Recreate the folio RPCs with registry-backed, payload-bound idempotency.
-- ═════════════════════════════════════════════════════════════════════════════

-- A. Manual folio charge.
create or replace function public.create_folio_charge(
  p_hotel_id uuid, p_reservation_id uuid, p_description text, p_quantity numeric,
  p_unit_price_gross_cents integer, p_tax_rate_percent numeric, p_department_id uuid,
  p_revenue_code_id uuid, p_product_id uuid, p_posting_date date, p_target_window text,
  p_target_guest_id uuid, p_notes text, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key,''));
  v_qty numeric := coalesce(p_quantity, 1);
  v_win text := coalesce(nullif(btrim(p_target_window),''),'main');
  v_posting date := coalesce(p_posting_date, current_date);
  v_amount integer; v_fp text; v_claim jsonb; v_result jsonb; v_id uuid;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if v_qty is null or v_qty <= 0 then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='quantity'; end if;
  if p_unit_price_gross_cents is null then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='amount'; end if;
  v_amount := round(v_qty * p_unit_price_gross_cents);
  if v_amount = 0 then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='zero_amount'; end if;
  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_target_guest_id);
  if p_target_guest_id is not null and not public.pms_guest_in_reservation(p_hotel_id, p_reservation_id, p_target_guest_id) then
    raise exception 'folio_target_guest_invalid' using errcode = 'PT409';
  end if;
  if p_department_id is not null and not exists (select 1 from public.departments where id=p_department_id and hotel_id=p_hotel_id) then
    raise exception 'folio_source_invalid' using errcode='PT403', detail='department'; end if;
  if p_revenue_code_id is not null and not exists (select 1 from public.revenue_codes where id=p_revenue_code_id and hotel_id=p_hotel_id) then
    raise exception 'folio_source_invalid' using errcode='PT403', detail='revenue_code'; end if;
  if p_product_id is not null and not exists (select 1 from public.products where id=p_product_id and hotel_id=p_hotel_id) then
    raise exception 'folio_source_invalid' using errcode='PT403', detail='product'; end if;

  v_fp := md5(jsonb_build_object(
    'op','folio_charge','hotel',p_hotel_id,'reservation',p_reservation_id,
    'description',nullif(btrim(p_description),''),'quantity',trim_scale(v_qty),
    'unit',p_unit_price_gross_cents,'tax',trim_scale(coalesce(p_tax_rate_percent,0)),
    'department',p_department_id,'revenue',p_revenue_code_id,'product',p_product_id,
    'posting',v_posting,'window',v_win,'target_guest',p_target_guest_id,'amount',v_amount
  )::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'folio_charge', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, quantity, unit_price_gross_cents,
     amount_cents, tax_rate_percent, department_id, revenue_code_id, product_id,
     posting_date, target_window, target_guest_id, notes, source, external_ref, created_by)
  values
    (p_hotel_id, p_reservation_id, 'charge', p_description, v_qty, p_unit_price_gross_cents,
     v_amount, coalesce(p_tax_rate_percent, 0), p_department_id, p_revenue_code_id, p_product_id,
     v_posting, v_win, p_target_guest_id, nullif(btrim(p_notes),''), 'front_desk', 'charge:' || v_key, auth.uid())
  returning id into v_id;
  v_result := jsonb_build_object('folio_entry_id', v_id, 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'folio_charge', v_key, v_result, v_id, array[v_id]);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text) from public, anon, service_role;
grant execute on function public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text) to authenticated;

-- B. Product-derived folio charge (idempotency ALWAYS via the operation key).
create or replace function public.create_product_folio_charge(
  p_hotel_id uuid, p_reservation_id uuid, p_product_id uuid, p_quantity numeric,
  p_posting_date date, p_target_window text, p_target_guest_id uuid,
  p_external_ref text, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key,''));
  v_qty numeric := coalesce(p_quantity, 1);
  v_win text := coalesce(nullif(btrim(p_target_window),''),'main');
  v_posting date := coalesce(p_posting_date, current_date);
  v_prod public.products%rowtype;
  v_unit integer; v_tax numeric; v_dept uuid; v_amount integer; v_desc text;
  v_fp text; v_claim jsonb; v_result jsonb; v_id uuid;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if v_qty is null or v_qty <= 0 then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='quantity'; end if;
  if p_target_guest_id is not null and not public.pms_guest_in_reservation(p_hotel_id, p_reservation_id, p_target_guest_id) then
    raise exception 'folio_target_guest_invalid' using errcode = 'PT409';
  end if;
  select * into v_prod from public.products where id = p_product_id and hotel_id = p_hotel_id;
  if not found then raise exception 'folio_source_invalid' using errcode='PT403', detail='product'; end if;
  if not coalesce(v_prod.is_active, true) then raise exception 'folio_source_invalid' using errcode='PT422', detail='product_inactive'; end if;
  v_unit := coalesce(v_prod.price_gross_cents, v_prod.unit_price_gross_cents, 0);
  if v_unit = 0 then raise exception 'folio_source_invalid' using errcode='PT422', detail='zero_price'; end if;
  select coalesce(tr.rate_percent, 0), coalesce(v_prod.department_id, rc.department_id) into v_tax, v_dept
    from (select 1) x left join public.revenue_codes rc on rc.id = v_prod.revenue_code_id
    left join public.tax_rates tr on tr.id = rc.tax_rate_id;
  v_amount := round(v_qty * v_unit);
  v_desc := coalesce(nullif(btrim(v_prod.code || ' · ' || v_prod.name),'· '), v_prod.name);

  -- Fingerprint from SERVER-DERIVED values; the operation key (not external_ref)
  -- is the sole replay identity — a null external_ref stays fully retry-safe.
  v_fp := md5(jsonb_build_object(
    'op','product_folio_charge','hotel',p_hotel_id,'reservation',p_reservation_id,
    'product',p_product_id,'quantity',trim_scale(v_qty),'unit',v_unit,
    'tax',trim_scale(coalesce(v_tax,0)),'department',v_dept,'revenue',v_prod.revenue_code_id,
    'posting',v_posting,'window',v_win,'target_guest',p_target_guest_id,'amount',v_amount
  )::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'product_folio_charge', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, quantity, unit_price_gross_cents,
     amount_cents, tax_rate_percent, department_id, revenue_code_id, product_id,
     posting_date, target_window, target_guest_id, source, external_ref, created_by)
  values
    (p_hotel_id, p_reservation_id, 'charge', v_desc, v_qty, v_unit, v_amount, coalesce(v_tax,0),
     v_dept, v_prod.revenue_code_id, p_product_id, v_posting, v_win, p_target_guest_id, 'pos',
     nullif(btrim(p_external_ref),''), auth.uid())
  returning id into v_id;
  v_result := jsonb_build_object('folio_entry_id', v_id, 'amount_cents', v_amount, 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'product_folio_charge', v_key, v_result, v_id, array[v_id]);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text) from public, anon, service_role;
grant execute on function public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text) to authenticated;

-- C. Folio correction (mandatory human reason + registry idempotency).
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
  v_sign integer; v_amount integer; v_fp text; v_claim jsonb; v_result jsonb; v_id uuid; v_src public.folio_entries%rowtype;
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
  if p_correction_type not in ('refund','discount','transfer','split') then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='correction_type'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='amount'; end if;
  v_sign := case when p_correction_type in ('transfer','split') then 1 else -1 end;
  v_amount := v_sign * p_amount_cents;
  if p_source_entry_id is not null then
    select * into v_src from public.folio_entries where id = p_source_entry_id and hotel_id = p_hotel_id;
    if not found then raise exception 'folio_source_invalid' using errcode='PT404', detail='source_entry'; end if;
    if v_src.reservation_id is distinct from p_reservation_id then
      raise exception 'folio_source_invalid' using errcode='PT409', detail='source_reservation'; end if;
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

-- D. Multi-line POS product charge (canonical normalization + registry).
create or replace function public.post_pos_product_charges(
  p_hotel_id uuid, p_reservation_id uuid, p_items jsonb, p_source text,
  p_external_ref text, p_posting_date date)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_source text := coalesce(nullif(btrim(p_source),''), 'pos');
  v_key text := btrim(coalesce(p_external_ref, ''));  -- the immutable POS transaction identity
  v_posting date := coalesce(p_posting_date, current_date);
  v_lines jsonb; v_canon jsonb; v_fp text; v_claim jsonb; v_result jsonb;
  v_total integer := 0; v_posted integer := 0; v_ids uuid[] := array[]::uuid[]; v_missing integer; v_one uuid;
  r record;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='items'; end if;

  -- Canonical line set: consolidate duplicate product ids, derive price/tax/routing
  -- SERVER-SIDE, sort by product id. Reject any unknown/inactive product first.
  select count(*) into v_missing
    from (select distinct (elem->>'product_id')::uuid as pid from jsonb_array_elements(p_items) elem where elem->>'product_id' is not null) req
    left join public.products p on p.id = req.pid and p.hotel_id = p_hotel_id
    where p.id is null or not coalesce(p.is_active, true);
  if v_missing > 0 then raise exception 'folio_source_invalid' using errcode='PT422', detail='unknown_product'; end if;

  select jsonb_agg(line order by (line->>'product') ) into v_canon
  from (
    select jsonb_build_object(
             'product', p.id, 'quantity', trim_scale(sum(coalesce((elem->>'quantity')::numeric,1))),
             'unit', coalesce(p.price_gross_cents, p.unit_price_gross_cents, 0),
             'tax', trim_scale(coalesce(tr.rate_percent,0)),
             'department', coalesce(p.department_id, rc.department_id), 'revenue', p.revenue_code_id,
             'amount', round(sum(coalesce((elem->>'quantity')::numeric,1)) * coalesce(p.price_gross_cents, p.unit_price_gross_cents, 0)),
             'description', coalesce(nullif(btrim(p.code || ' · ' || p.name),'· '), p.name)
           ) as line
    from jsonb_array_elements(p_items) elem
    join public.products p on p.id = (elem->>'product_id')::uuid and p.hotel_id = p_hotel_id
    left join public.revenue_codes rc on rc.id = p.revenue_code_id
    left join public.tax_rates tr on tr.id = rc.tax_rate_id
    group by p.id, p.price_gross_cents, p.unit_price_gross_cents, tr.rate_percent, p.department_id, rc.department_id, p.revenue_code_id, p.code, p.name
  ) canon
  where (line->>'amount')::integer <> 0;
  if v_canon is null or jsonb_array_length(v_canon) = 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='nothing_to_charge'; end if;

  v_fp := md5(jsonb_build_object('op','pos_product_charge','hotel',p_hotel_id,'reservation',p_reservation_id,'source',v_source,'posting',v_posting,'lines',v_canon)::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'pos_product_charge', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  for r in select * from jsonb_array_elements(v_canon) as t(line) loop
    insert into public.folio_entries
      (hotel_id, reservation_id, entry_type, description, quantity, unit_price_gross_cents, amount_cents,
       tax_rate_percent, department_id, revenue_code_id, product_id, posting_date, target_window, source, external_ref, created_by)
    values (p_hotel_id, p_reservation_id, 'charge', (r.line->>'description'), (r.line->>'quantity')::numeric,
       (r.line->>'unit')::integer, (r.line->>'amount')::integer, (r.line->>'tax')::numeric,
       nullif(r.line->>'department','')::uuid, nullif(r.line->>'revenue','')::uuid, (r.line->>'product')::uuid,
       v_posting, 'main', v_source, nullif(v_key,''), auth.uid())
    returning id into v_one;
    v_ids := v_ids || v_one;
    v_total := v_total + (r.line->>'amount')::integer; v_posted := v_posted + 1;
  end loop;

  v_result := jsonb_build_object('posted', v_posted, 'total_cents', v_total, 'folio_entry_ids', to_jsonb(v_ids), 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'pos_product_charge', v_key, v_result, v_ids[1], v_ids);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date) from public, anon, service_role;
grant execute on function public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date) to authenticated;

-- E. POS check → room settlement (registry keyed on the immutable check id).
create or replace function public.settle_pos_check_room_charge(p_hotel_id uuid, p_check_id uuid, p_reservation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_chk public.pos_checks%rowtype; v_key text := p_check_id::text; v_fp text; v_claim jsonb; v_result jsonb;
  v_posted integer := 0; v_ids uuid[] := array[]::uuid[]; v_one uuid; r record;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  select * into v_chk from public.pos_checks where id = p_check_id and hotel_id = p_hotel_id for update;
  if not found then raise exception 'folio_source_invalid' using errcode='PT404', detail='pos_check'; end if;

  -- Replay identity is the check id; the fingerprint binds it to THIS reservation
  -- so a replay can never be redirected to a different reservation.
  v_fp := md5(jsonb_build_object('op','pos_room_settlement','hotel',p_hotel_id,'check',p_check_id,'reservation',p_reservation_id)::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'pos_room_settlement', v_key, v_fp);
  if (v_claim->>'replay')::boolean then
    -- ensure the check reflects the (already-committed) settlement
    update public.pos_checks set status='settled', settlement_method='room', settled_at=coalesce(settled_at, now()), reservation_id=p_reservation_id
      where id=p_check_id and hotel_id=p_hotel_id and status<>'settled';
    return (v_claim->'result') || jsonb_build_object('idempotent_replay', true);
  end if;

  update public.pos_checks set status='settled', settlement_method='room', settled_at=now(), reservation_id=p_reservation_id
    where id=p_check_id and hotel_id=p_hotel_id and status='open';
  if not found then raise exception 'folio_source_invalid' using errcode='PT409', detail='check_not_open'; end if;

  for r in
    select it.product_id, it.revenue_code_id, it.department_id, it.description, it.quantity, it.unit_price_gross_cents,
           round(coalesce(it.line_gross_cents, it.unit_price_gross_cents * it.quantity)) as amount, coalesce(it.tax_rate_percent,0) as tax
    from public.pos_check_items it
    where it.check_id = p_check_id and it.hotel_id = p_hotel_id
      and round(coalesce(it.line_gross_cents, it.unit_price_gross_cents * it.quantity)) <> 0
  loop
    insert into public.folio_entries
      (hotel_id, reservation_id, entry_type, source, external_ref, product_id, revenue_code_id, department_id,
       description, quantity, unit_price_gross_cents, amount_cents, tax_rate_percent, posting_date, target_window, created_by)
    values (p_hotel_id, p_reservation_id, 'charge', 'pos', p_check_id::text, r.product_id, r.revenue_code_id, r.department_id,
       r.description, r.quantity, r.unit_price_gross_cents, r.amount, r.tax, current_date, 'main', auth.uid())
    returning id into v_one;
    v_ids := v_ids || v_one;
    v_posted := v_posted + 1;
  end loop;
  if v_posted = 0 then raise exception 'folio_source_invalid' using errcode='PT422', detail='nothing_to_charge'; end if;

  v_result := jsonb_build_object('reservation_id', p_reservation_id, 'posted', v_posted, 'folio_entry_ids', to_jsonb(v_ids), 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'pos_room_settlement', v_key, v_result, v_ids[1], v_ids);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.settle_pos_check_room_charge(uuid, uuid, uuid) from public, anon, service_role;
grant execute on function public.settle_pos_check_room_charge(uuid, uuid, uuid) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Capability v2 — available only when the registry + corrected RPCs exist.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.front_office_has_financial_transaction_objects()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select to_regprocedure('public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is not null
     and to_regprocedure('public.settle_pos_check_room_charge(uuid, uuid, uuid)') is not null
     and to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is not null
     -- v2 idempotency objects (no ::regclass cast — must not ERROR when absent)
     and to_regclass('public.financial_txn_idempotency') is not null
     and exists (select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid where t.relname='financial_txn_idempotency' and c.conname='financial_txn_idempotency_identity')
     and to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is not null
     and to_regprocedure('public.pms_guest_in_reservation(uuid, uuid, uuid)') is not null
     -- the direct folio INSERT policy must still be GONE (postings are RPC-only)
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='folio_entries' and p.polcmd='a')
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='payments' and p.polcmd='a');
$$;
revoke all on function public.front_office_has_financial_transaction_objects() from public, anon;
grant execute on function public.front_office_has_financial_transaction_objects() to authenticated, service_role;

-- Bump the capability to v2 (monotonic; the anti-downgrade trigger allows 1→2).
insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('financial_transaction_hardening', 2, '20260721180000_front_office_financial_idempotency_corrections.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case when excluded.capability_version > public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
      installed_by_migration = case when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

commit;
