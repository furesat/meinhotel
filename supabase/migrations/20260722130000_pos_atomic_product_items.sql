-- ═══════════════════════════════════════════════════════════════════════════
-- Atomic POS catalog product-item posting
-- ═══════════════════════════════════════════════════════════════════════════
-- The Bar POS terminal today writes catalog product lines to pos_check_items
-- ONE AT A TIME (a per-line direct insert from quickAddPosItemFromProduct). A
-- failure mid-batch leaves a partially-saved order. This migration adds ONE
-- transactional, server-authoritative RPC that adds one or many catalog product
-- lines to an EXISTING OPEN check atomically — all lines or none.
--
-- Scope (intentionally narrow): only catalog product lines. Manual/custom-price
-- lines keep their existing action and are NOT routed here. No check-lifecycle,
-- settlement, void, discount, move/split/merge or RLS redesign.
--
-- Server-authoritative: the caller supplies only { product_id, quantity }.
-- Price, tax, department, revenue code, description and line totals are ALL
-- reloaded/derived from the database. Idempotency reuses the payload-bound
-- registry financial_txn_idempotency (operation_type = 'pos_add_product_items');
-- external_ref is NOT used as a replay identity.
--
-- Additive, transaction-wrapped, idempotent, capability-registered with the
-- existing anti-downgrade trigger. Applied MANUALLY in the Supabase SQL editor
-- AFTER 20260721180000 (idempotency registry) and 20260722120000. NEVER applied
-- to production as part of this work.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ── 0. Prerequisites — refuse to run out of order ────────────────────────────
do $$
begin
  if to_regclass('public.pos_checks') is null then raise exception 'migration_prerequisite_missing: pos_checks — apply 202606210003_pos.sql first'; end if;
  if to_regclass('public.pos_check_items') is null then raise exception 'migration_prerequisite_missing: pos_check_items — apply 202606210003_pos.sql first'; end if;
  if to_regclass('public.products') is null then raise exception 'migration_prerequisite_missing: products'; end if;
  if to_regclass('public.revenue_codes') is null then raise exception 'migration_prerequisite_missing: revenue_codes'; end if;
  if to_regclass('public.tax_rates') is null then raise exception 'migration_prerequisite_missing: tax_rates'; end if;
  if to_regclass('public.financial_txn_idempotency') is null then raise exception 'migration_prerequisite_missing: financial_txn_idempotency — apply 20260721180000_front_office_financial_idempotency_corrections.sql first'; end if;
  if to_regclass('public.application_capabilities') is null then raise exception 'migration_prerequisite_missing: application_capabilities — apply 20260721054426_front_office_role_authorization_hardening.sql first'; end if;
  if to_regprocedure('public.pms_valid_idem_token(text)') is null then raise exception 'migration_prerequisite_missing: pms_valid_idem_token'; end if;
  if to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is null then raise exception 'migration_prerequisite_missing: pms_txn_idem_claim'; end if;
  if to_regprocedure('public.pms_txn_idem_complete(uuid, text, text, jsonb, uuid, uuid[])') is null then raise exception 'migration_prerequisite_missing: pms_txn_idem_complete'; end if;
  if to_regprocedure('public.has_hotel_role(uuid, text[])') is null then raise exception 'migration_prerequisite_missing: has_hotel_role'; end if;
  if to_regprocedure('public.front_office_has_financial_transaction_objects()') is null then raise exception 'migration_prerequisite_missing: front_office_has_financial_transaction_objects — apply 20260721170000 first'; end if;
end $$;

-- ── 1. Atomic product-item RPC ───────────────────────────────────────────────
-- Roles: operational POS roles (owner/manager/front_office/accounting/staff) —
-- housekeeping is excluded from POS financial writes. SECURITY DEFINER + fixed
-- search_path; the registry idempotency serialises identical concurrent calls.
create or replace function public.add_pos_product_items(
  p_hotel_id uuid, p_check_id uuid, p_items jsonb, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key           text := btrim(coalesce(p_idempotency_key, ''));
  v_max_lines     constant integer := 100;
  v_max_qty       constant numeric := 100000;      -- documented per-line quantity cap
  v_max_cents     constant bigint  := 1000000000;  -- 1e9, well under int4 max (2,147,483,647)
  v_check         public.pos_checks%rowtype;
  v_outlet        public.pos_outlets%rowtype;
  v_elem          jsonb;
  v_intent        jsonb;
  v_qty           numeric;
  v_rec           record;
  v_prod_id       uuid;
  v_prod          public.products%rowtype;
  v_rc            public.revenue_codes%rowtype;
  v_taxrow        public.tax_rates%rowtype;
  v_deptrow       public.departments%rowtype;
  v_unit          integer;
  v_tax           numeric;
  v_dept          uuid;
  v_rc_id         uuid;
  v_desc          text;
  v_line          bigint;
  v_line_tax      bigint;
  v_gross         bigint := 0;
  v_taxtotal      bigint := 0;
  v_existing      bigint;
  v_check_gross   bigint;
  v_check_tax     bigint;
  v_resolved      jsonb := '[]'::jsonb;
  v_items         jsonb := '[]'::jsonb;
  v_created       uuid[] := array[]::uuid[];
  v_id            uuid;
  v_fp            text;
  v_claim         jsonb;
  v_result        jsonb;
begin
  -- Authenticated + allowed operational POS role.
  if auth.uid() is null then raise exception 'financial_transaction_forbidden' using errcode = '42501'; end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting','staff']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;

  -- ── Basic input shape (STABLE — safe to check before the idempotency claim) ─
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'pos_item_malformed' using errcode = 'PT422'; end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'pos_items_empty' using errcode = 'PT422'; end if;
  if jsonb_array_length(p_items) > v_max_lines then raise exception 'pos_items_too_many' using errcode = 'PT422'; end if;

  -- Per-element shape + quantity guard (typed, never a raw cast error).
  for v_elem in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_elem) <> 'object' then raise exception 'pos_item_malformed' using errcode = 'PT422'; end if;
    begin
      perform (v_elem->>'product_id')::uuid;
      v_qty := (v_elem->>'quantity')::numeric;
    exception when others then
      raise exception 'pos_item_malformed' using errcode = 'PT422';
    end;
    if v_qty is null or v_qty <= 0 then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end if;
    if v_qty > v_max_qty then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end if;
  end loop;

  -- ── Normalize the client INTENT deterministically ──────────────────────────
  -- Combine duplicate product ids (quantities summed), ordered by product_id.
  -- The idempotency fingerprint is built from THIS stable intent — NOT from
  -- mutable server price/tax/department or the check's current total — so a valid
  -- retry after the price changed or the check was settled still REPLAYS instead
  -- of failing.
  select jsonb_agg(jsonb_build_object('product_id', product_id, 'quantity', trim_scale(quantity)) order by product_id)
    into v_intent
    from (
      select (t.elem->>'product_id')::uuid as product_id, sum((t.elem->>'quantity')::numeric) as quantity
      from jsonb_array_elements(p_items) as t(elem)
      group by (t.elem->>'product_id')::uuid
    ) s;
  v_fp := md5(jsonb_build_object('op','pos_add_product_items','hotel',p_hotel_id,'check',p_check_id,'lines',v_intent)::text);

  -- ── Claim / replay BEFORE any mutable business-state validation ─────────────
  -- A completed matching request returns its ORIGINAL result immediately (no
  -- re-check of the check status, current catalog price or overflow). A changed
  -- normalized payload under the same key conflicts. A first-time failure below
  -- rolls back this pending claim with the transaction, so a retry can succeed.
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'pos_add_product_items', v_key, v_fp);
  if (v_claim->>'replay')::boolean then
    return (v_claim->'result') || jsonb_build_object('idempotent_replay', true);
  end if;

  -- ── First-time request: lock + validate mutable state, then insert ──────────
  select * into v_check from public.pos_checks where id = p_check_id and hotel_id = p_hotel_id for update;
  if not found then raise exception 'pos_check_invalid' using errcode = 'PT404'; end if;
  if v_check.status <> 'open' then raise exception 'pos_check_not_open' using errcode = 'PT409'; end if;

  -- The check's OUTLET must exist, be same-hotel and active (the FK alone is not
  -- a same-hotel guarantee).
  select * into v_outlet from public.pos_outlets where id = v_check.outlet_id and hotel_id = p_hotel_id;
  if not found then raise exception 'pos_outlet_invalid' using errcode = 'PT403'; end if;
  if not coalesce(v_outlet.active, true) then raise exception 'pos_outlet_invalid' using errcode = 'PT422'; end if;

  -- Resolve every line from the normalized intent, FULLY hotel-scoping the
  -- product AND all of its accounting references. Nothing is inserted yet.
  for v_rec in select value as line from jsonb_array_elements(v_intent) loop
    v_prod_id := (v_rec.line->>'product_id')::uuid;
    v_qty := (v_rec.line->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > v_max_qty then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end if;

    select * into v_prod from public.products where id = v_prod_id and hotel_id = p_hotel_id;
    if not found then raise exception 'pos_product_invalid' using errcode = 'PT403'; end if;
    if not coalesce(v_prod.is_active, true) then raise exception 'pos_product_inactive' using errcode = 'PT422'; end if;

    v_unit := coalesce(v_prod.price_gross_cents, v_prod.unit_price_gross_cents, 0);
    if v_unit <= 0 then raise exception 'pos_product_zero_price' using errcode = 'PT422'; end if;

    -- Revenue routing: when the product carries a revenue code it MUST be
    -- same-hotel, active and folio-postable; a product with no revenue code posts
    -- with null routing (consistent with create_product_folio_charge).
    v_rc_id := v_prod.revenue_code_id;
    v_tax := 0;
    v_dept := v_prod.department_id;
    if v_rc_id is not null then
      select * into v_rc from public.revenue_codes where id = v_rc_id and hotel_id = p_hotel_id;
      if not found or not coalesce(v_rc.is_active, false) or not coalesce(v_rc.posts_to_folio, false) then
        raise exception 'pos_revenue_code_unavailable' using errcode = 'PT422';
      end if;
      -- Department: the product's when set, otherwise the revenue code's fallback.
      v_dept := coalesce(v_prod.department_id, v_rc.department_id);
      -- Tax rate: resolved by (id, hotel) — NEVER by id alone — and must be
      -- active. A configured-but-invalid reference is REJECTED, never silently 0.
      if v_rc.tax_rate_id is not null then
        select * into v_taxrow from public.tax_rates where id = v_rc.tax_rate_id and hotel_id = p_hotel_id;
        if not found or not coalesce(v_taxrow.is_active, false) then
          raise exception 'pos_tax_rate_invalid' using errcode = 'PT403';
        end if;
        v_tax := coalesce(v_taxrow.rate_percent, 0);
      end if;
    end if;
    -- The resolved department (product's or revenue-code fallback) must itself be
    -- same-hotel and active.
    if v_dept is not null then
      select * into v_deptrow from public.departments where id = v_dept and hotel_id = p_hotel_id;
      if not found or not coalesce(v_deptrow.is_active, true) then
        raise exception 'pos_department_invalid' using errcode = 'PT403';
      end if;
    end if;
    v_tax := coalesce(v_tax, 0);

    -- Same derivation as create_product_folio_charge: a null code collapses the
    -- concatenation to NULL, so the description falls back to the product name.
    v_desc := coalesce(nullif(btrim(v_prod.code || ' · ' || v_prod.name), '· '), v_prod.name);
    v_line := round(v_qty * v_unit);
    if v_line <= 0 or v_line > v_max_cents then raise exception 'pos_amount_overflow' using errcode = 'PT422'; end if;
    v_line_tax := case when v_tax > 0 then v_line - round(v_line / (1 + v_tax / 100)) else 0 end;

    v_gross := v_gross + v_line;
    v_taxtotal := v_taxtotal + v_line_tax;
    if v_gross > v_max_cents then raise exception 'pos_amount_overflow' using errcode = 'PT422'; end if;

    v_resolved := v_resolved || jsonb_build_object(
      'product_id', v_prod.id, 'quantity', v_qty, 'unit', v_unit, 'tax', v_tax,
      'department_id', v_dept, 'revenue_code_id', v_rc_id, 'description', v_desc, 'line_gross', v_line
    );
  end loop;

  -- The RESULTING check total must also stay in range.
  select coalesce(sum(line_gross_cents), 0) into v_existing from public.pos_check_items where check_id = p_check_id and hotel_id = p_hotel_id;
  if v_existing + v_gross > v_max_cents then raise exception 'pos_amount_overflow' using errcode = 'PT422'; end if;

  -- Insert all lines in this ONE transaction (all-or-nothing).
  for v_rec in select value as line from jsonb_array_elements(v_resolved) loop
    insert into public.pos_check_items
      (hotel_id, check_id, product_id, department_id, revenue_code_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents)
    values
      (p_hotel_id, p_check_id, (v_rec.line->>'product_id')::uuid,
       nullif(v_rec.line->>'department_id','')::uuid, nullif(v_rec.line->>'revenue_code_id','')::uuid,
       v_rec.line->>'description', (v_rec.line->>'quantity')::numeric,
       (v_rec.line->>'unit')::integer, (v_rec.line->>'tax')::numeric, (v_rec.line->>'line_gross')::integer)
    returning id into v_id;
    v_created := v_created || v_id;
    v_items := v_items || jsonb_build_object(
      'id', v_id, 'product_id', (v_rec.line->>'product_id')::uuid, 'quantity', (v_rec.line->>'quantity')::numeric,
      'unit_price_gross_cents', (v_rec.line->>'unit')::integer, 'tax_rate_percent', (v_rec.line->>'tax')::numeric,
      'line_gross_cents', (v_rec.line->>'line_gross')::integer, 'description', v_rec.line->>'description'
    );
  end loop;

  -- Authoritative FULL-check totals, recomputed from ALL current items post-insert.
  select coalesce(sum(line_gross_cents), 0),
         coalesce(sum(case when tax_rate_percent > 0 then line_gross_cents - round(line_gross_cents / (1 + tax_rate_percent / 100)) else 0 end), 0)
    into v_check_gross, v_check_tax
    from public.pos_check_items where check_id = p_check_id and hotel_id = p_hotel_id;

  v_result := jsonb_build_object(
    'check_id', p_check_id, 'created_item_ids', to_jsonb(v_created), 'items', v_items,
    -- Batch = only the lines added by THIS request.
    'batch_gross_total_cents', v_gross, 'batch_tax_total_cents', v_taxtotal,
    -- Check = the full authoritative check total after this insert.
    'check_gross_total_cents', v_check_gross, 'check_tax_total_cents', v_check_tax,
    -- Transitional aliases resolve to the FULL check totals (never the batch).
    'gross_total_cents', v_check_gross, 'tax_total_cents', v_check_tax
  );
  -- Complete the registry ONLY after every insert succeeded. The stored result is
  -- what a later exact-payload replay returns verbatim.
  perform public.pms_txn_idem_complete(p_hotel_id, 'pos_add_product_items', v_key, v_result, p_check_id, v_created);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;

revoke all on function public.add_pos_product_items(uuid, uuid, jsonb, text) from public, anon, service_role;
grant execute on function public.add_pos_product_items(uuid, uuid, jsonb, text) to authenticated;

-- ── 2. Capability registration (monotonic; anti-downgrade trigger applies) ────
create or replace function public.front_office_has_pos_atomic_product_items_objects()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select to_regprocedure('public.add_pos_product_items(uuid, uuid, jsonb, text)') is not null;
$$;
revoke all on function public.front_office_has_pos_atomic_product_items_objects() from public, anon;
grant execute on function public.front_office_has_pos_atomic_product_items_objects() to authenticated, service_role;

insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('pos_atomic_product_items', 1, '20260722130000_pos_atomic_product_items.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case when excluded.capability_version > public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
      installed_by_migration = case when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

-- ── 3. Capability probe — re-create WITH the new key appended (all others kept) ─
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
    ),
    'posAtomicProductItems', jsonb_build_object(
      'available', public.front_office_has_pos_atomic_product_items_objects(),
      'version', coalesce((select capability_version from v where capability_key='pos_atomic_product_items'), 0)
    )
  );
$$;
revoke all on function public.front_office_capabilities() from public, anon;
grant execute on function public.front_office_capabilities() to authenticated, service_role;

commit;
