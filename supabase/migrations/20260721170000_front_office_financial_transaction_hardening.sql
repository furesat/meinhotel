-- ═══════════════════════════════════════════════════════════════════════════
-- Front-office FINANCIAL TRANSACTION hardening
-- ═══════════════════════════════════════════════════════════════════════════
-- Final review follow-up to 20260721160000_front_office_authz_hardening_corrections.
-- Closes the remaining financial-transaction bypasses:
--
--   1. Direct folio_entries INSERT (authorized roles could bypass the safe folio
--      business transaction) → removed; all folio postings flow through scoped
--      SECURITY DEFINER RPCs (charge / product charge / correction / POS).
--   2. Invoice issue + credit-note creation could be forged by a direct table
--      write from an authorized financial role → gated behind transaction-local
--      markers set ONLY inside issue_invoice / create_credit_note.
--   3. Direct payments INSERT bypassing create_pms_payment → the payments table
--      keeps NO authenticated INSERT policy, and create_pms_payment now enforces
--      the exact role by type INTERNALLY (not only via the trigger).
--   4. Capability runtime checks were weaker than registration → exact-object
--      helper functions shared by registration, runtime and tests.
--   5. An older migration rerun could still direct-downgrade a capability version
--      → a table-level anti-downgrade trigger on application_capabilities.
--   6. SQL↔TypeScript reconciliation used a hand fixture → a migration-owned
--      front_office_permission_roles table now backs front_office_authz_manifest().
--
-- Additive, transaction-wrapped, idempotent, upgrade-safe from the current PR
-- #128 state. Applied MANUALLY in the Supabase SQL editor AFTER
-- 20260721160000. Never applied to production as part of testing.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ═════════════════════════════════════════════════════════════════════════════
-- 0. Prerequisite fail-fast — refuse to run out of order.
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regclass('public.application_capabilities') is null then
    raise exception 'migration_prerequisite_missing: application_capabilities — apply 20260721054426_front_office_role_authorization_hardening.sql first';
  end if;
  if to_regclass('public.folio_entries') is null then
    raise exception 'migration_prerequisite_missing: folio_entries — apply 202606200010_phase_10_1_folio_ops.sql first';
  end if;
  if to_regclass('public.payments') is null then
    raise exception 'migration_prerequisite_missing: payments — apply 202606200004_payments_fiscalization.sql first';
  end if;
  if to_regclass('public.invoices') is null or to_regclass('public.invoice_items') is null then
    raise exception 'migration_prerequisite_missing: invoices/invoice_items — apply 202606200003_invoicing.sql first';
  end if;
  if to_regprocedure('public.create_pms_payment(uuid, uuid, uuid, text, text, integer, text, text, text)') is null then
    raise exception 'migration_prerequisite_missing: create_pms_payment — apply 202607170005_payment_recording_and_fiscalization_state_machine.sql first';
  end if;
  if to_regprocedure('public.issue_invoice(uuid, text)') is null then
    raise exception 'migration_prerequisite_missing: issue_invoice(uuid,text) — apply 202607170008_invoice_folio_reconciliation.sql first';
  end if;
  if to_regprocedure('public.create_credit_note(uuid, text)') is null then
    raise exception 'migration_prerequisite_missing: create_credit_note(uuid,text) — apply 202607170008_invoice_folio_reconciliation.sql first';
  end if;
  if to_regprocedure('public.checkout_reservation(uuid, uuid, boolean, text)') is null then
    raise exception 'migration_prerequisite_missing: checkout_reservation(4-arg) — apply 202607170008_invoice_folio_reconciliation.sql first';
  end if;
  if to_regprocedure('public.enforce_invoice_authz()') is null or to_regprocedure('public.enforce_payment_authz()') is null then
    raise exception 'migration_prerequisite_missing: enforce_invoice_authz/enforce_payment_authz — apply 20260721054426_front_office_role_authorization_hardening.sql first';
  end if;
  if to_regprocedure('public.has_hotel_role(uuid, text[])') is null then
    raise exception 'migration_prerequisite_missing: has_hotel_role — apply 20260720142531_front_office_role_authorization.sql first';
  end if;
  if to_regprocedure('public.front_office_authz_manifest()') is null then
    raise exception 'migration_prerequisite_missing: front_office_authz_manifest — apply 20260721160000_front_office_authz_hardening_corrections.sql first';
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Scoped folio transaction RPCs (the ONLY way to post a folio entry)
-- ═════════════════════════════════════════════════════════════════════════════

-- Shared guard: authenticated caller, same-hotel reservation locked FOR UPDATE,
-- folio-lock respected. Returns the reservation row.
create or replace function public.pms_folio_txn_guard(p_hotel_id uuid, p_reservation_id uuid, p_allow_locked boolean)
returns public.reservations
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_res public.reservations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  select * into v_res from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id for update;
  if not found then
    raise exception 'folio_source_invalid' using errcode = 'PT404', detail = 'reservation';
  end if;
  if v_res.status in ('cancelled','no_show') then
    raise exception 'folio_source_invalid' using errcode = 'PT409', detail = 'reservation_status';
  end if;
  if v_res.folio_locked and not p_allow_locked then
    raise exception 'folio_locked' using errcode = 'PT423';
  end if;
  return v_res;
end;
$$;
revoke all on function public.pms_folio_txn_guard(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- A. Manual folio charge. Roles: owner/manager/front_office/accounting.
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
  v_key text := nullif(btrim(coalesce(p_idempotency_key,'')), '');
  v_qty numeric := coalesce(p_quantity, 1);
  v_amount integer;
  v_ref text;
  v_id uuid;
  v_existing uuid;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if v_key is null then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if v_qty is null or v_qty <= 0 then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='quantity'; end if;
  if p_unit_price_gross_cents is null then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='amount'; end if;
  v_amount := round(v_qty * p_unit_price_gross_cents);
  if v_amount = 0 then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='zero_amount'; end if;
  -- Same-hotel references (guest via the shared helper; the rest inline).
  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_target_guest_id);
  if p_department_id is not null and not exists (select 1 from public.departments where id=p_department_id and hotel_id=p_hotel_id) then
    raise exception 'folio_source_invalid' using errcode='PT403', detail='department'; end if;
  if p_revenue_code_id is not null and not exists (select 1 from public.revenue_codes where id=p_revenue_code_id and hotel_id=p_hotel_id) then
    raise exception 'folio_source_invalid' using errcode='PT403', detail='revenue_code'; end if;
  if p_product_id is not null and not exists (select 1 from public.products where id=p_product_id and hotel_id=p_hotel_id) then
    raise exception 'folio_source_invalid' using errcode='PT403', detail='product'; end if;

  -- Idempotency: one posting per (hotel, source='front_desk', external_ref=key).
  perform pg_advisory_xact_lock(hashtext(p_hotel_id::text || ':folio:' || v_key));
  select id into v_existing from public.folio_entries
    where hotel_id = p_hotel_id and source = 'front_desk' and external_ref = 'charge:' || v_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('folio_entry_id', v_existing, 'created', false, 'idempotent_replay', true);
  end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, quantity, unit_price_gross_cents,
     amount_cents, tax_rate_percent, department_id, revenue_code_id, product_id,
     posting_date, target_window, target_guest_id, notes, source, external_ref, created_by)
  values
    (p_hotel_id, p_reservation_id, 'charge', p_description, v_qty, p_unit_price_gross_cents,
     v_amount, coalesce(p_tax_rate_percent, 0), p_department_id, p_revenue_code_id, p_product_id,
     coalesce(p_posting_date, current_date), coalesce(nullif(btrim(p_target_window),''),'main'),
     p_target_guest_id, nullif(btrim(p_notes),''), 'front_desk', 'charge:' || v_key, auth.uid())
  returning id into v_id;
  return jsonb_build_object('folio_entry_id', v_id, 'created', true, 'idempotent_replay', false);
end;
$$;
revoke all on function public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text) from public, anon, service_role;
grant execute on function public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text) to authenticated;

-- B. Product-derived folio charge (price/tax/routing derived from the product).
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
  v_key text := nullif(btrim(coalesce(p_idempotency_key,'')), '');
  v_qty numeric := coalesce(p_quantity, 1);
  v_prod public.products%rowtype;
  v_unit integer; v_tax numeric; v_dept uuid; v_amount integer; v_desc text; v_id uuid; v_existing uuid;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if v_key is null then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if v_qty is null or v_qty <= 0 then raise exception 'folio_source_invalid' using errcode = 'PT422', detail='quantity'; end if;
  select * into v_prod from public.products where id = p_product_id and hotel_id = p_hotel_id;
  if not found then raise exception 'folio_source_invalid' using errcode='PT403', detail='product'; end if;
  if not coalesce(v_prod.is_active, true) then raise exception 'folio_source_invalid' using errcode='PT422', detail='product_inactive'; end if;
  v_unit := coalesce(v_prod.price_gross_cents, v_prod.unit_price_gross_cents, 0);
  if v_unit = 0 then raise exception 'folio_source_invalid' using errcode='PT422', detail='zero_price'; end if;
  select coalesce(tr.rate_percent, 0), coalesce(v_prod.department_id, rc.department_id)
    into v_tax, v_dept
    from (select 1) x
    left join public.revenue_codes rc on rc.id = v_prod.revenue_code_id
    left join public.tax_rates tr on tr.id = rc.tax_rate_id;
  v_amount := round(v_qty * v_unit);
  v_desc := coalesce(nullif(btrim(v_prod.code || ' · ' || v_prod.name),'· '), v_prod.name);

  perform pg_advisory_xact_lock(hashtext(p_hotel_id::text || ':pospc:' || coalesce(nullif(btrim(p_external_ref),''), v_key)));
  if nullif(btrim(p_external_ref),'') is not null then
    select id into v_existing from public.folio_entries
      where hotel_id = p_hotel_id and source = 'pos' and external_ref = p_external_ref and product_id = p_product_id limit 1;
    if v_existing is not null then
      return jsonb_build_object('folio_entry_id', v_existing, 'created', false, 'idempotent_replay', true);
    end if;
  end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, quantity, unit_price_gross_cents,
     amount_cents, tax_rate_percent, department_id, revenue_code_id, product_id,
     posting_date, target_window, target_guest_id, source, external_ref, created_by)
  values
    (p_hotel_id, p_reservation_id, 'charge', v_desc, v_qty, v_unit, v_amount, coalesce(v_tax,0),
     v_dept, v_prod.revenue_code_id, p_product_id, coalesce(p_posting_date, current_date),
     coalesce(nullif(btrim(p_target_window),''),'main'), p_target_guest_id, 'pos',
     nullif(btrim(p_external_ref),''), auth.uid())
  returning id into v_id;
  return jsonb_build_object('folio_entry_id', v_id, 'amount_cents', v_amount, 'created', true, 'idempotent_replay', false);
end;
$$;
revoke all on function public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text) from public, anon, service_role;
grant execute on function public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text) to authenticated;

-- B2. Multi-line product-derived POS charge (external POS route), atomic +
--     idempotent on (hotel, source, external_ref). Amounts derived from products.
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
  v_ref text := nullif(btrim(p_external_ref), '');
  v_posting date := coalesce(p_posting_date, current_date);
  v_item jsonb; v_prod public.products%rowtype; v_qty numeric; v_unit integer; v_tax numeric; v_dept uuid;
  v_amount integer; v_desc text; v_total integer := 0; v_posted integer := 0; v_existing integer; v_missing text[] := array[]::text[];
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='items'; end if;

  -- Idempotency: prior posting for (hotel, source, external_ref) → return it.
  if v_ref is not null then
    perform pg_advisory_xact_lock(hashtext(p_hotel_id::text || ':posbatch:' || v_source || ':' || v_ref));
    select count(*), coalesce(sum(amount_cents),0) into v_existing, v_total from public.folio_entries
      where hotel_id=p_hotel_id and source=v_source and external_ref=v_ref;
    if v_existing > 0 then
      return jsonb_build_object('posted', v_existing, 'total_cents', v_total, 'idempotent_replay', true);
    end if;
    v_total := 0;
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::numeric, 1);
    select * into v_prod from public.products where id = (v_item->>'product_id')::uuid and hotel_id = p_hotel_id;
    if not found or not coalesce(v_prod.is_active, true) then
      v_missing := v_missing || coalesce(v_item->>'product_id',''); continue; end if;
    v_unit := coalesce(v_prod.price_gross_cents, v_prod.unit_price_gross_cents, 0);
    v_amount := round(v_qty * v_unit);
    if v_amount = 0 then continue; end if;
    select coalesce(tr.rate_percent, 0), coalesce(v_prod.department_id, rc.department_id) into v_tax, v_dept
      from (select 1) x left join public.revenue_codes rc on rc.id=v_prod.revenue_code_id left join public.tax_rates tr on tr.id=rc.tax_rate_id;
    v_desc := coalesce(nullif(btrim(v_prod.code || ' · ' || v_prod.name),'· '), v_prod.name);
    insert into public.folio_entries
      (hotel_id, reservation_id, entry_type, description, quantity, unit_price_gross_cents, amount_cents,
       tax_rate_percent, department_id, revenue_code_id, product_id, posting_date, target_window, source, external_ref, created_by)
    values (p_hotel_id, p_reservation_id, 'charge', v_desc, v_qty, v_unit, v_amount, coalesce(v_tax,0),
       v_dept, v_prod.revenue_code_id, v_prod.id, v_posting, 'main', v_source, v_ref, auth.uid());
    v_total := v_total + v_amount; v_posted := v_posted + 1;
  end loop;

  if array_length(v_missing, 1) is not null then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='unknown_product'; end if;
  if v_posted = 0 then raise exception 'folio_source_invalid' using errcode='PT422', detail='nothing_to_charge'; end if;
  return jsonb_build_object('posted', v_posted, 'total_cents', v_total, 'idempotent_replay', false);
end;
$$;
revoke all on function public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date) from public, anon, service_role;
grant execute on function public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date) to authenticated;

-- C. Folio correction. Roles: owner/manager/accounting. Compensating entry only.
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
  v_key text := nullif(btrim(coalesce(p_idempotency_key,'')), '');
  v_reason text := nullif(btrim(coalesce(p_reason,'')), '');
  v_sign integer;
  v_amount integer;
  v_id uuid; v_existing uuid; v_src public.folio_entries%rowtype;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if v_key is null then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if v_reason is null then raise exception 'folio_source_invalid' using errcode='PT400', detail='reason'; end if;
  -- Only schema-supported correction entry types.
  if p_correction_type not in ('refund','discount','transfer','split') then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='correction_type'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='amount'; end if;
  -- transfer/split net positive; refund/discount reduce the folio (negative).
  v_sign := case when p_correction_type in ('transfer','split') then 1 else -1 end;
  v_amount := v_sign * p_amount_cents;
  if p_source_entry_id is not null then
    select * into v_src from public.folio_entries where id = p_source_entry_id and hotel_id = p_hotel_id;
    if not found then raise exception 'folio_source_invalid' using errcode='PT404', detail='source_entry'; end if;
    if v_src.reservation_id is distinct from p_reservation_id then
      raise exception 'folio_source_invalid' using errcode='PT409', detail='source_reservation'; end if;
  end if;
  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_target_guest_id);

  perform pg_advisory_xact_lock(hashtext(p_hotel_id::text || ':folcorr:' || v_key));
  select id into v_existing from public.folio_entries
    where hotel_id = p_hotel_id and source = 'front_desk' and external_ref = 'correction:' || v_key limit 1;
  if v_existing is not null then
    return jsonb_build_object('folio_entry_id', v_existing, 'created', false, 'idempotent_replay', true);
  end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, amount_cents, source_entry_id,
     posting_date, target_window, target_guest_id, notes, audit_note, source, external_ref, created_by)
  values
    (p_hotel_id, p_reservation_id, p_correction_type, p_description, v_amount, p_source_entry_id,
     coalesce(p_posting_date, current_date), coalesce(nullif(btrim(p_target_window),''),'main'),
     p_target_guest_id, nullif(btrim(p_notes),''), p_correction_type || ' correction: ' || v_reason,
     'front_desk', 'correction:' || v_key, auth.uid())
  returning id into v_id;
  return jsonb_build_object('folio_entry_id', v_id, 'created', true, 'idempotent_replay', false);
end;
$$;
revoke all on function public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text) from public, anon, service_role;
grant execute on function public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text) to authenticated;

-- D. POS check → room folio, atomic (claim + post together from the FROZEN
--    pos_check_items; never client-supplied amounts). Roles o/m/fo/accounting.
create or replace function public.settle_pos_check_room_charge(p_hotel_id uuid, p_check_id uuid, p_reservation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_chk public.pos_checks%rowtype; v_posted integer := 0; v_existing integer;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  select * into v_chk from public.pos_checks where id = p_check_id and hotel_id = p_hotel_id for update;
  if not found then raise exception 'folio_source_invalid' using errcode='PT404', detail='pos_check'; end if;

  -- Idempotency: already posted for this check → return prior result.
  select count(*) into v_existing from public.folio_entries where hotel_id=p_hotel_id and source='pos' and external_ref=p_check_id::text;
  if v_existing > 0 then
    update public.pos_checks set status='settled', settlement_method='room', settled_at=coalesce(settled_at, now()), reservation_id=p_reservation_id
      where id=p_check_id and hotel_id=p_hotel_id and status<>'settled';
    return jsonb_build_object('reservation_id', p_reservation_id, 'posted', v_existing, 'idempotent_replay', true);
  end if;

  -- Claim the check (open → settled) atomically with the posting below.
  update public.pos_checks set status='settled', settlement_method='room', settled_at=now(), reservation_id=p_reservation_id
    where id=p_check_id and hotel_id=p_hotel_id and status='open';
  if not found then raise exception 'folio_source_invalid' using errcode='PT409', detail='check_not_open'; end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, source, external_ref, product_id, revenue_code_id,
     department_id, description, quantity, unit_price_gross_cents, amount_cents, tax_rate_percent,
     posting_date, target_window, created_by)
  select p_hotel_id, p_reservation_id, 'charge', 'pos', p_check_id::text, it.product_id, it.revenue_code_id,
     it.department_id, it.description, it.quantity, it.unit_price_gross_cents,
     round(coalesce(it.line_gross_cents, it.unit_price_gross_cents * it.quantity)), coalesce(it.tax_rate_percent,0),
     current_date, 'main', auth.uid()
  from public.pos_check_items it
  where it.check_id = p_check_id and it.hotel_id = p_hotel_id
    and round(coalesce(it.line_gross_cents, it.unit_price_gross_cents * it.quantity)) <> 0;
  get diagnostics v_posted = row_count;
  if v_posted = 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='nothing_to_charge';
  end if;
  return jsonb_build_object('reservation_id', p_reservation_id, 'posted', v_posted, 'idempotent_replay', false);
end;
$$;
revoke all on function public.settle_pos_check_room_charge(uuid, uuid, uuid) from public, anon, service_role;
grant execute on function public.settle_pos_check_room_charge(uuid, uuid, uuid) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Remove the direct folio INSERT policy — postings are RPC-only now. Keep
--    SELECT + append-only. No UPDATE/DELETE policy.
-- ═════════════════════════════════════════════════════════════════════════════
drop policy if exists "members can insert folio entries" on public.folio_entries;
drop policy if exists "role members can insert folio entries" on public.folio_entries;
-- enforce_folio_authz stays as a defense-in-depth role backstop on the RPC path.

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Payments — no authenticated INSERT policy (kept), exact role INSIDE the RPC.
-- ═════════════════════════════════════════════════════════════════════════════
drop policy if exists "members can insert payments" on public.payments;
drop policy if exists "role members can insert payments" on public.payments;

create or replace function public.create_pms_payment(p_hotel_id uuid, p_reservation_id uuid, p_invoice_id uuid, p_type text, p_method text, p_amount_cents integer, p_reference text, p_notes text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_res public.reservations%rowtype; v_inv public.invoices%rowtype; v_currency text;
  v_status text; v_provider text; v_fingerprint text; v_existing public.payments%rowtype; v_id uuid := gen_random_uuid();
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'payment_forbidden' using errcode = 'PT401'; end if;
  -- Exact role INSIDE the function (not only the INSERT trigger): a normal
  -- payment is owner/manager/front_office/accounting; a refund is owner/manager/
  -- accounting. auth.uid() null (trusted backend) is exempt.
  if auth.uid() is not null then
    if p_type = 'refund' then
      if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
        raise exception 'financial_transaction_forbidden' using errcode = '42501'; end if;
    else
      if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
        raise exception 'financial_transaction_forbidden' using errcode = '42501'; end if;
    end if;
  end if;
  if v_key is null then raise exception 'payment_idempotency_key_required' using errcode = 'PT400'; end if;
  if p_type not in ('charge','refund') or p_method not in ('cash','card','bank_transfer','online') or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_payment_target' using errcode = 'PT422'; end if;
  if p_reservation_id is null and p_invoice_id is null then raise exception 'invalid_payment_target' using errcode = 'PT422'; end if;
  if p_invoice_id is not null then
    select * into v_inv from public.invoices where id = p_invoice_id and hotel_id = p_hotel_id for update;
    if not found then raise exception 'payment_not_found' using errcode = 'PT404'; end if;
    if p_reservation_id is null then p_reservation_id := v_inv.reservation_id;
    elsif v_inv.reservation_id is not null and v_inv.reservation_id <> p_reservation_id then
      raise exception 'invoice_reservation_mismatch' using errcode = 'PT409'; end if;
    v_currency := v_inv.currency;
  end if;
  if p_reservation_id is not null then
    select * into v_res from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id for update;
    if not found then raise exception 'payment_not_found' using errcode = 'PT404'; end if;
    if v_res.folio_locked then raise exception 'folio_locked' using errcode = 'PT423'; end if;
  end if;
  if v_currency is null then select currency into v_currency from public.hotels where id = p_hotel_id; end if;
  select case when p_method <> 'cash' then 'not_required'
              when coalesce(settings->>'fiscalization_mode','none') = 'provider' then 'pending'
              else 'not_fiscalized' end,
         nullif(btrim(coalesce(settings->>'fiscal_provider_name','')), '')
    into v_status, v_provider from public.hotels where id = p_hotel_id for share;
  if p_method = 'cash' and coalesce((select settings->>'cash_handling_enabled' from public.hotels where id=p_hotel_id), 'true') = 'false' then
    raise exception 'cash_disabled' using errcode = 'PT422'; end if;
  v_fingerprint := md5(jsonb_build_object('hotel',p_hotel_id,'reservation',p_reservation_id,'invoice',p_invoice_id,'type',p_type,'method',p_method,'amount',p_amount_cents,'currency',v_currency,'reference',nullif(btrim(coalesce(p_reference,'')),''),'notes',nullif(btrim(coalesce(p_notes,'')),''))::text);

  select * into v_existing from public.payments where hotel_id=p_hotel_id and idempotency_key=v_key;
  if found then
    if v_existing.request_fingerprint <> v_fingerprint then raise exception 'payment_idempotency_conflict' using errcode = 'PT431'; end if;
    return jsonb_build_object('payment_id',v_existing.id,'created',false,'idempotent_replay',true,'fiscal_status',v_existing.fiscal_status,'needs_fiscalization',v_existing.fiscal_status='pending');
  end if;

  begin
    insert into public.payments (id,hotel_id,reservation_id,invoice_id,type,method,amount_cents,currency,reference,notes,idempotency_key,request_fingerprint,created_by,fiscal_status,fiscal_provider,fiscal_provider_request_key)
    values (v_id,p_hotel_id,p_reservation_id,p_invoice_id,p_type,p_method,p_amount_cents,v_currency,nullif(btrim(coalesce(p_reference,'')),''),nullif(btrim(coalesce(p_notes,'')),''),v_key,v_fingerprint,auth.uid(),v_status,v_provider,'payment:' || p_hotel_id::text || ':' || v_id::text);
  exception when unique_violation then
    select * into v_existing from public.payments where hotel_id=p_hotel_id and idempotency_key=v_key;
    if not found then raise; end if;
    if v_existing.request_fingerprint <> v_fingerprint then raise exception 'payment_idempotency_conflict' using errcode = 'PT431'; end if;
    return jsonb_build_object('payment_id',v_existing.id,'created',false,'idempotent_replay',true,'fiscal_status',v_existing.fiscal_status,'needs_fiscalization',v_existing.fiscal_status='pending');
  end;
  return jsonb_build_object('payment_id',v_id,'created',true,'idempotent_replay',false,'fiscal_status',v_status,'needs_fiscalization',v_status='pending');
end $function$;
revoke all on function public.create_pms_payment(uuid, uuid, uuid, text, text, integer, text, text, text) from public, anon, service_role;
grant execute on function public.create_pms_payment(uuid, uuid, uuid, text, text, integer, text, text, text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Invoice issue / credit-note transaction markers + hardened authz trigger
-- ═════════════════════════════════════════════════════════════════════════════

-- issue_invoice: set the issue marker only around the draft→issued mutation.
create or replace function public.issue_invoice(p_invoice_id uuid, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v public.invoices%rowtype; h public.hotels%rowtype; x public.invoices%rowtype; k text:=nullif(btrim(coalesce(p_idempotency_key,'')), ''); fp text; n text; net integer; tax integer; gross integer;
  v_stay_guest_name text:=null; v_stay_check_in date:=null; v_stay_check_out date:=null; v_stay_room_number text:=null; v_constraint_name text;
begin
  if k is null then raise exception 'invoice_idempotency_key_required' using errcode='PT400'; end if;
  select * into v from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'invoice_not_found' using errcode='PT404'; end if;
  if not public.is_hotel_member(v.hotel_id) then raise exception 'invoice_forbidden' using errcode='PT401'; end if;
  -- Accounting-grade role INSIDE the RPC (the trigger also enforces it).
  if auth.uid() is not null and not public.has_hotel_role(v.hotel_id, array['owner','manager','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode='42501'; end if;
  if v.type<>'invoice' then raise exception 'invalid_invoice_state' using errcode='PT409', detail='not_an_invoice'; end if;
  select md5(coalesce(v.reservation_id::text,'')||'|'||coalesce(v.bill_to_name,'')||'|'||coalesce(v.bill_to_address,'')||'|'||coalesce(v.bill_to_tax_id,'')||'|'||v.currency||'|'||coalesce(string_agg(it.kind||':'||it.quantity||':'||it.unit_price_gross_cents||':'||it.tax_rate_percent||':'||it.description,'|' order by it.sort_order,it.id),'')) into fp from public.invoice_items it where it.invoice_id=v.id;
  select * into x from public.invoices where hotel_id=v.hotel_id and issue_idempotency_key=k;
  if found and x.id<>v.id then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
  if v.status<>'draft' then
    if v.issue_idempotency_key=k and v.issue_request_fingerprint=fp then return jsonb_build_object('invoice_id',v.id,'invoice_number',v.invoice_number,'status',v.status,'created',false,'idempotent_replay',true); end if;
    if v.issue_idempotency_key=k then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
    raise exception 'invoice_already_issued' using errcode='PT409';
  end if;
  select * into h from public.hotels where id=v.hotel_id;
  if nullif(btrim(coalesce(h.name,h.legal_name,'')),'') is null or nullif(btrim(coalesce(h.legal_address,h.address_street)),'') is null or nullif(btrim(h.country),'') is null or nullif(btrim(v.bill_to_name),'') is null then raise exception 'invoice_snapshot_incomplete' using errcode='PT422'; end if;
  if v.reservation_id is not null then
    select rr.check_in,rr.check_out,rm.number,btrim(coalesce(g.company_name,btrim(coalesce(g.first_name,'')||' '||coalesce(g.last_name,''))))
      into v_stay_check_in,v_stay_check_out,v_stay_room_number,v_stay_guest_name
      from public.reservations rr left join public.rooms rm on rm.id=rr.room_id left join public.guests g on g.id=rr.primary_guest_id
      where rr.id=v.reservation_id and rr.hotel_id=v.hotel_id;
  end if;
  select s.subtotal_net_cents,s.tax_total_cents,s.total_gross_cents into net,tax,gross from public.invoice_amount_snapshot(v.id) s;
  n:=public.next_invoice_number(v.hotel_id,extract(year from now())::integer);
  -- The draft→issued mutation is authorized for THIS transaction only.
  perform set_config('app.invoice_issue_via_rpc','on',true);
  begin
    update public.invoices set invoice_number=n,status='issued',issued_at=now(),issued_by=auth.uid(),subtotal_net_cents=net,tax_total_cents=tax,total_gross_cents=gross,issue_idempotency_key=k,issue_request_fingerprint=fp,seller_name=h.name,seller_legal_name=h.legal_name,seller_address=coalesce(h.legal_address,h.address_street),seller_postal_code=h.address_zip,seller_city=h.address_city,seller_country=h.country,seller_vat_id=h.tax_id,seller_iban=h.iban,seller_bic=h.bic,seller_email=h.contact_email,seller_phone=h.contact_phone,seller_footer=h.invoice_footer,stay_guest_name=nullif(v_stay_guest_name,''),stay_check_in=v_stay_check_in,stay_check_out=v_stay_check_out,stay_room_number=v_stay_room_number,stay_reservation_ref=case when v.reservation_id is null then null else left(v.reservation_id::text,8) end where id=v.id;
  exception when unique_violation then
    perform set_config('app.invoice_issue_via_rpc','off',true);
    get stacked diagnostics v_constraint_name = constraint_name;
    if v_constraint_name='invoices_hotel_issue_key_unique' then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
    raise;
  end;
  perform set_config('app.invoice_issue_via_rpc','off',true);
  return jsonb_build_object('invoice_id',v.id,'invoice_number',n,'status','issued','created',true,'idempotent_replay',false);
end $function$;
revoke all on function public.issue_invoice(uuid, text) from public, anon, service_role;
grant execute on function public.issue_invoice(uuid, text) to authenticated;

-- create_credit_note: set the credit-note marker around the whole controlled
-- mutation (credit-note INSERT + reversed items + totals + original→cancelled).
create or replace function public.create_credit_note(p_invoice_id uuid, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare o public.invoices%rowtype; e public.invoices%rowtype; k text:=nullif(btrim(coalesce(p_idempotency_key,'')), ''); v_note_id uuid; n text; net integer; tax integer; gross integer; v_constraint_name text;
begin
  if k is null then raise exception 'credit_idempotency_key_required' using errcode='PT400'; end if;
  select * into o from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'invoice_not_found' using errcode='PT404'; end if;
  if not public.is_hotel_member(o.hotel_id) then raise exception 'invoice_forbidden' using errcode='PT401'; end if;
  if auth.uid() is not null and not public.has_hotel_role(o.hotel_id, array['owner','manager','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode='42501'; end if;
  select * into e from public.invoices where hotel_id=o.hotel_id and issue_idempotency_key=k;
  if found and (e.type<>'credit_note' or e.cancels_invoice_id<>o.id) then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
  if found then return jsonb_build_object('credit_note_id',e.id,'invoice_number',e.invoice_number,'original_invoice_id',o.id,'created',false,'idempotent_replay',true); end if;
  select * into e from public.invoices where hotel_id=o.hotel_id and type='credit_note' and cancels_invoice_id=o.id;
  if found then raise exception 'invoice_already_credited' using errcode='PT409'; end if;
  if o.type<>'invoice' or o.status<>'issued' then raise exception 'invalid_invoice_state' using errcode='PT409'; end if;
  if nullif(btrim(coalesce(o.seller_name,o.seller_legal_name,'')),'') is null or nullif(btrim(o.seller_address),'') is null or nullif(btrim(o.seller_country),'') is null or nullif(btrim(o.bill_to_name),'') is null then raise exception 'legacy_invoice_snapshot_missing' using errcode='PT422'; end if;
  n:=public.next_invoice_number(o.hotel_id,extract(year from now())::integer);
  -- Everything below is the controlled credit-note transaction.
  perform set_config('app.credit_note_via_rpc','on',true);
  begin insert into public.invoices(hotel_id,reservation_id,type,cancels_invoice_id,status,invoice_number,issued_at,issued_by,bill_to_name,bill_to_address,bill_to_tax_id,currency,notes,issue_idempotency_key,issue_request_fingerprint,seller_name,seller_legal_name,seller_address,seller_postal_code,seller_city,seller_country,seller_vat_id,seller_iban,seller_bic,seller_email,seller_phone,seller_footer,stay_guest_name,stay_check_in,stay_check_out,stay_room_number,stay_reservation_ref) values(o.hotel_id,o.reservation_id,'credit_note',o.id,'issued',n,now(),auth.uid(),o.bill_to_name,o.bill_to_address,o.bill_to_tax_id,o.currency,o.notes,k,'credit:'||o.id::text,o.seller_name,o.seller_legal_name,o.seller_address,o.seller_postal_code,o.seller_city,o.seller_country,o.seller_vat_id,o.seller_iban,o.seller_bic,o.seller_email,o.seller_phone,o.seller_footer,o.stay_guest_name,o.stay_check_in,o.stay_check_out,o.stay_room_number,o.stay_reservation_ref) returning id into v_note_id;
  exception when unique_violation then
    perform set_config('app.credit_note_via_rpc','off',true);
    get stacked diagnostics v_constraint_name = constraint_name;
    if v_constraint_name='invoices_one_credit_note_per_original' then
      select * into e from public.invoices where hotel_id=o.hotel_id and type='credit_note' and cancels_invoice_id=o.id;
      if found and e.issue_idempotency_key=k then return jsonb_build_object('credit_note_id',e.id,'invoice_number',e.invoice_number,'original_invoice_id',o.id,'created',false,'idempotent_replay',true); end if;
      raise exception 'invoice_already_credited' using errcode='PT409';
    end if;
    if v_constraint_name='invoices_hotel_issue_key_unique' then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
    raise;
  end;
  insert into public.invoice_items(invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) select v_note_id,hotel_id,description,kind,quantity,-unit_price_gross_cents,tax_rate_percent,-line_gross_cents,sort_order from public.invoice_items where invoice_id=o.id;
  select s.subtotal_net_cents,s.tax_total_cents,s.total_gross_cents into net,tax,gross from public.invoice_amount_snapshot(v_note_id) s;
  perform set_config('app.bypass_invoice_immutability','on',true); update public.invoices set subtotal_net_cents=net,tax_total_cents=tax,total_gross_cents=gross where public.invoices.id=v_note_id; update public.invoices set status='cancelled' where id=o.id; perform set_config('app.bypass_invoice_immutability','off',true);
  perform set_config('app.credit_note_via_rpc','off',true);
  return jsonb_build_object('credit_note_id',v_note_id,'invoice_number',n,'original_invoice_id',o.id,'created',true,'idempotent_replay',false);
end $function$;
revoke all on function public.create_credit_note(uuid, text) from public, anon, service_role;
grant execute on function public.create_credit_note(uuid, text) to authenticated;

-- Hardened invoice authorization trigger: fiscal transitions require the RPC
-- markers; direct writes may only touch safe draft fields.
create or replace function public.enforce_invoice_authz()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_issue boolean := coalesce(current_setting('app.invoice_issue_via_rpc', true), '') = 'on';
  v_credit boolean := coalesce(current_setting('app.credit_note_via_rpc', true), '') = 'on';
  v_cancel boolean := coalesce(current_setting('app.invoice_cancel_via_rpc', true), '') = 'on';
  -- The existing immutability-bypass marker (set only inside RPCs / migrations,
  -- never settable by a Data API caller) is also a trusted mutation signal.
  v_bypass boolean := coalesce(current_setting('app.bypass_invoice_immutability', true), '') = 'on';
  v_fiscal_changed boolean;
begin
  if v_uid is null then return NEW; end if; -- trusted backend

  if TG_OP = 'INSERT' then
    if NEW.type = 'credit_note' then
      -- Credit notes ONLY through create_credit_note (marker) + accounting-grade.
      if not v_credit then raise exception 'credit_note_rpc_required' using errcode = '42501'; end if;
      if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
        raise exception 'rpc_role_forbidden' using errcode = '42501'; end if;
      return NEW;
    end if;
    -- Draft creation: owner/manager/front_office/accounting.
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office','accounting']) then
      raise exception 'invoice_draft_forbidden' using errcode = '42501';
    end if;
    -- A directly created invoice must be a CLEAN draft; forging an issued invoice
    -- via INSERT (number/issued_at/status) is blocked without the RPC markers.
    if not (v_issue or v_credit) then
      if coalesce(NEW.status,'draft') is distinct from 'draft'
         or NEW.invoice_number is not null or NEW.issued_at is not null
         or NEW.issued_by is not null or NEW.cancels_invoice_id is not null then
        raise exception 'invoice_fiscal_field_forbidden' using errcode = '42501';
      end if;
    end if;
    return NEW;
  end if;

  if TG_OP = 'DELETE' then
    -- Only a draft with no credit-note relationship may be deleted; an issued or
    -- cancelled document (and anything a credit note references) is immutable.
    if not v_bypass and (
         OLD.status is distinct from 'draft'
         or exists (select 1 from public.invoices c where c.cancels_invoice_id = OLD.id)
       ) then
      raise exception 'invoice_fiscal_field_forbidden' using errcode = '42501';
    end if;
    return OLD;
  end if;

  -- UPDATE.
  v_fiscal_changed :=
       (NEW.status is distinct from OLD.status)
    or (NEW.type is distinct from OLD.type)
    or (NEW.cancels_invoice_id is distinct from OLD.cancels_invoice_id)
    or (NEW.invoice_number is distinct from OLD.invoice_number)
    or (NEW.issued_at is distinct from OLD.issued_at)
    or (NEW.issued_by is distinct from OLD.issued_by)
    or (NEW.issue_idempotency_key is distinct from OLD.issue_idempotency_key)
    or (NEW.issue_request_fingerprint is distinct from OLD.issue_request_fingerprint)
    or (NEW.subtotal_net_cents is distinct from OLD.subtotal_net_cents)
    or (NEW.tax_total_cents is distinct from OLD.tax_total_cents)
    or (NEW.total_gross_cents is distinct from OLD.total_gross_cents)
    or (NEW.seller_name is distinct from OLD.seller_name)
    or (NEW.seller_legal_name is distinct from OLD.seller_legal_name)
    or (NEW.seller_address is distinct from OLD.seller_address)
    or (NEW.seller_vat_id is distinct from OLD.seller_vat_id)
    or (NEW.stay_guest_name is distinct from OLD.stay_guest_name)
    or (NEW.stay_check_in is distinct from OLD.stay_check_in)
    or (NEW.stay_check_out is distinct from OLD.stay_check_out)
    or (NEW.stay_room_number is distinct from OLD.stay_room_number);

  -- Issue (draft → issued): only through issue_invoice (marker) + accounting-grade.
  if OLD.status = 'draft' and NEW.status = 'issued' then
    if not v_issue then raise exception 'invoice_issue_rpc_required' using errcode = '42501'; end if;
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501'; end if;
    return NEW;
  end if;

  -- Issued → cancelled: only through the credit-note / cancel transaction.
  if OLD.status = 'issued' and NEW.status = 'cancelled' then
    if not (v_credit or v_cancel or v_bypass) then
      raise exception 'invoice_fiscal_field_forbidden' using errcode = '42501'; end if;
    return NEW;
  end if;

  -- Any other change to a fiscal-controlled field requires an RPC / bypass
  -- marker; safe draft fields (recipient, currency, notes, reservation link)
  -- pass through for a draft-edit role.
  if v_fiscal_changed and not (v_issue or v_credit or v_cancel or v_bypass) then
    raise exception 'invoice_fiscal_field_forbidden' using errcode = '42501';
  end if;
  return NEW;
end;
$function$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Hardened invoice-item trigger: parent-draft, same-hotel, value validation;
--    credit-note item generation only inside the marker'd RPC.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.enforce_invoice_item_role()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_hotel uuid := coalesce(NEW.hotel_id, OLD.hotel_id);
  v_inv_id uuid := coalesce(NEW.invoice_id, OLD.invoice_id);
  v_inv public.invoices%rowtype;
  v_credit boolean := coalesce(current_setting('app.credit_note_via_rpc', true), '') = 'on';
  v_bypass boolean := coalesce(current_setting('app.bypass_invoice_immutability', true), '') = 'on';
begin
  if v_uid is null then return coalesce(NEW, OLD); end if;
  if not public.has_hotel_role(v_hotel, array['owner','manager','front_office','accounting']) then
    raise exception 'invoice_item_forbidden' using errcode = '42501';
  end if;
  select * into v_inv from public.invoices where id = v_inv_id;
  if not found then raise exception 'invoice_item_forbidden' using errcode = '42501', detail='no_parent'; end if;
  if v_inv.hotel_id is distinct from v_hotel then
    raise exception 'invoice_item_forbidden' using errcode = '42501', detail='cross_hotel'; end if;
  -- Parent must be draft for direct edits; issued-parent item writes are allowed
  -- only inside create_credit_note (marker) — never a browser write.
  if v_inv.status is distinct from 'draft' and not (v_credit or v_bypass) then
    raise exception 'invoice_item_forbidden' using errcode = '42501', detail='parent_not_draft';
  end if;
  if TG_OP in ('INSERT','UPDATE') then
    if NEW.quantity is null or NEW.quantity <= 0 then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='quantity'; end if;
    if NEW.unit_price_gross_cents is null or NEW.line_gross_cents is null then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='amount'; end if;
    if NEW.tax_rate_percent is null or NEW.tax_rate_percent < 0 then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='tax'; end if;
    if nullif(btrim(coalesce(NEW.kind,'')),'') is null then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='kind'; end if;
  end if;
  return coalesce(NEW, OLD);
end;
$function$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Migration-owned authorization metadata: front_office_permission_roles is
--    the SINGLE SQL-side source. front_office_authz_manifest() reads from it.
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.front_office_permission_roles (
  permission_key text not null,
  role text not null,
  primary key (permission_key, role)
);
alter table public.front_office_permission_roles enable row level security;
drop policy if exists "members read permission roles" on public.front_office_permission_roles;
create policy "members read permission roles"
  on public.front_office_permission_roles for select to authenticated using (true);

-- Refresh the canonical rows (migration-owned; delete+insert keeps it idempotent).
delete from public.front_office_permission_roles;
insert into public.front_office_permission_roles(permission_key, role) values
  ('reservation.create','owner'),('reservation.create','manager'),('reservation.create','front_office'),
  ('reservation.edit','owner'),('reservation.edit','manager'),('reservation.edit','front_office'),
  ('reservation.check_in','owner'),('reservation.check_in','manager'),('reservation.check_in','front_office'),
  ('reservation.check_out','owner'),('reservation.check_out','manager'),('reservation.check_out','front_office'),
  ('reservation.cancel','owner'),('reservation.cancel','manager'),('reservation.cancel','front_office'),
  ('reservation.no_show','owner'),('reservation.no_show','manager'),('reservation.no_show','front_office'),
  ('reservation.hard_delete','owner'),('reservation.hard_delete','manager'),
  ('room.update_housekeeping','owner'),('room.update_housekeeping','manager'),('room.update_housekeeping','front_office'),('room.update_housekeeping','housekeeping'),
  ('folio.add_charge','owner'),('folio.add_charge','manager'),('folio.add_charge','front_office'),('folio.add_charge','accounting'),
  ('folio.lock','owner'),('folio.lock','manager'),('folio.lock','accounting'),
  ('folio.unlock','owner'),('folio.unlock','manager'),('folio.unlock','accounting'),
  ('payment.create','owner'),('payment.create','manager'),('payment.create','front_office'),('payment.create','accounting'),
  ('payment.refund','owner'),('payment.refund','manager'),('payment.refund','accounting'),
  ('invoice.create_draft','owner'),('invoice.create_draft','manager'),('invoice.create_draft','front_office'),('invoice.create_draft','accounting'),
  ('invoice.edit_draft','owner'),('invoice.edit_draft','manager'),('invoice.edit_draft','front_office'),('invoice.edit_draft','accounting'),
  ('invoice.issue','owner'),('invoice.issue','manager'),('invoice.issue','accounting'),
  ('invoice.credit','owner'),('invoice.credit','manager'),('invoice.credit','accounting'),
  ('checkout.override_balance','owner'),('checkout.override_balance','manager'),('checkout.override_balance','accounting'),
  ('view_profile.hotel_manage','owner'),('view_profile.hotel_manage','manager');

create or replace function public.front_office_authz_manifest()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_object_agg(permission_key, roles), '{}'::jsonb)
  from (
    select permission_key, jsonb_agg(role order by role) as roles
    from public.front_office_permission_roles
    group by permission_key
  ) m;
$$;
revoke all on function public.front_office_authz_manifest() from public, anon;
grant execute on function public.front_office_authz_manifest() to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Exact capability-object helper functions (shared by registration + runtime).
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.front_office_has_checkout_v2_objects()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select to_regprocedure('public.checkout_reservation(uuid, uuid, boolean, text)') is not null
     and to_regclass('public.checkout_balance_overrides') is not null
     and exists (select 1 from pg_trigger t where t.tgrelid='public.checkout_balance_overrides'::regclass and t.tgname='enforce_checkout_balance_overrides_append_only' and not t.tgisinternal)
     and exists (select 1 from pg_attribute where attrelid='public.checkout_balance_overrides'::regclass and attname='open_balance_cents' and not attisdropped)
     and exists (select 1 from pg_attribute where attrelid='public.checkout_balance_overrides'::regclass and attname='authorized_by' and not attisdropped);
$$;

create or replace function public.front_office_has_invoice_reconciliation_v2_objects()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select to_regprocedure('public.issue_invoice(uuid, text)') is not null
     and to_regprocedure('public.create_credit_note(uuid, text)') is not null
     and to_regclass('public.invoice_items') is not null
     and exists (select 1 from pg_attribute where attrelid='public.invoices'::regclass and attname='seller_name' and not attisdropped)
     and exists (select 1 from pg_attribute where attrelid='public.invoices'::regclass and attname='stay_check_in' and not attisdropped)
     and exists (select 1 from pg_attribute where attrelid='public.invoices'::regclass and attname='issue_idempotency_key' and not attisdropped)
     and to_regclass('public.invoices_one_credit_note_per_original') is not null
     and to_regclass('public.invoices_hotel_issue_key_unique') is not null
     and exists (select 1 from pg_trigger t where t.tgrelid='public.invoices'::regclass and t.tgname='enforce_invoice_immutability' and not t.tgisinternal);
$$;

create or replace function public.front_office_has_role_authorization_v3_objects()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select to_regprocedure('public.has_hotel_role(uuid, text[])') is not null
     and to_regprocedure('public.delete_pristine_reservation(uuid, uuid, text)') is not null
     and to_regprocedure('public.enforce_reservation_authz()') is not null
     and to_regprocedure('public.pms_require_reservation_role(uuid)') is not null
     and to_regprocedure('public.set_rooms_housekeeping_status(uuid, uuid[], text)') is not null
     and exists (select 1 from pg_trigger t where t.tgrelid='public.folio_entries'::regclass and t.tgname='enforce_folio_authz' and not t.tgisinternal);
$$;

create or replace function public.front_office_has_financial_transaction_objects()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select to_regprocedure('public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is not null
     and to_regprocedure('public.settle_pos_check_room_charge(uuid, uuid, uuid)') is not null
     and to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is not null
     -- the direct folio INSERT policy must be GONE (postings are RPC-only)
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='folio_entries' and p.polcmd='a')
     -- and payments must have NO authenticated INSERT policy
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='payments' and p.polcmd='a');
$$;

revoke all on function public.front_office_has_checkout_v2_objects() from public, anon;
revoke all on function public.front_office_has_invoice_reconciliation_v2_objects() from public, anon;
revoke all on function public.front_office_has_role_authorization_v3_objects() from public, anon;
revoke all on function public.front_office_has_financial_transaction_objects() from public, anon;
grant execute on function public.front_office_has_checkout_v2_objects() to authenticated, service_role;
grant execute on function public.front_office_has_invoice_reconciliation_v2_objects() to authenticated, service_role;
grant execute on function public.front_office_has_role_authorization_v3_objects() to authenticated, service_role;
grant execute on function public.front_office_has_financial_transaction_objects() to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. Capability registry — anti-downgrade trigger + register this capability.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.enforce_capability_no_downgrade()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
  if TG_OP = 'UPDATE' and NEW.capability_version < OLD.capability_version then
    raise exception 'capability_version_downgrade' using errcode = '42501',
      detail = OLD.capability_key || ': ' || OLD.capability_version || ' -> ' || NEW.capability_version;
  end if;
  return NEW;
end;
$function$;
drop trigger if exists enforce_capability_no_downgrade on public.application_capabilities;
create trigger enforce_capability_no_downgrade
  before update on public.application_capabilities
  for each row execute function public.enforce_capability_no_downgrade();

-- Register the financial-transaction-hardening capability (monotonic).
insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('financial_transaction_hardening', 1, '20260721170000_front_office_financial_transaction_hardening.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case when excluded.capability_version > public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
      installed_by_migration = case when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

-- ═════════════════════════════════════════════════════════════════════════════
-- 9. Capability probe — availability via the EXACT-object helpers (registration
--    and runtime now share the same conditions). Adds financialTransactions.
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
      'available', public.front_office_has_role_authorization_v3_objects(),
      'version', case
        when exists (select 1 from v where capability_key='front_office_authz_hardening_corrections') then 3
        when exists (select 1 from v where capability_key='front_office_role_authorization_hardening') then 2
        else coalesce((select capability_version from v where capability_key='front_office_role_authorization'), 0)
      end
    ),
    'checkoutBalanceOverride', jsonb_build_object(
      'available', public.front_office_has_checkout_v2_objects(),
      'version', coalesce((select capability_version from v where capability_key='checkout_balance_override'), 0)
    ),
    'invoiceReconciliationV2', jsonb_build_object(
      'available', public.front_office_has_invoice_reconciliation_v2_objects(),
      'version', coalesce((select capability_version from v where capability_key='invoice_folio_reconciliation'), 0)
    ),
    'viewProfilesPersistence', jsonb_build_object(
      'available', (to_regclass('public.user_view_profiles') is not null),
      'version', coalesce((select capability_version from v where capability_key='view_profiles'), 0)
    ),
    'financialTransactions', jsonb_build_object(
      'available', public.front_office_has_financial_transaction_objects(),
      'version', coalesce((select capability_version from v where capability_key='financial_transaction_hardening'), 0)
    )
  );
$$;
revoke all on function public.front_office_capabilities() from public, anon;
grant execute on function public.front_office_capabilities() to authenticated, service_role;

commit;
