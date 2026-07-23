-- ═══════════════════════════════════════════════════════════════════════════
-- Atomic COMPLETE-BASKET POS save (versioned successor to add_pos_product_items)
-- ═══════════════════════════════════════════════════════════════════════════
-- add_pos_product_items (v1) makes ONLY catalog lines atomic. A real basket also
-- contains price-overridden catalog lines, arbitrary manual lines and notes,
-- which the terminal still wrote one-by-one after the catalog batch — so a
-- mid-basket failure (or a retry) could partially save or duplicate. This
-- migration adds ONE transactional RPC, save_pos_basket, that commits an ENTIRE
-- basket all-or-nothing.
--
-- The catalog-only add_pos_product_items function is KEPT as compatibility v1.
--
-- Line kinds:
--   • catalog          — real product, server price (id + quantity + note only).
--   • catalog_override — real product with an OVERRIDDEN unit price; owner/manager
--                        only. product_id retained; description/department/revenue
--                        code/tax ALL derived from the product (client overrides
--                        ONLY the unit price).
--   • manual           — arbitrary (non-catalog) product; owner/manager only.
--                        REQUIRES a revenue_code_id; tax + department are derived
--                        server-side FROM that revenue code (never a client %).
--   • note             — order-level note appended to pos_checks.notes.
--
-- Guarantees:
--   • Catalog / override accounting is fully server-derived from the product.
--   • Manual accounting is fully derived from the selected revenue code; a manual
--     line with no revenue code is rejected; a 0% manual line only happens when
--     the revenue code itself resolves to an active configured 0% tax rate (or
--     has no configured tax at all — the code's own design).
--   • ALL accounting references (product, revenue code, revenue-code fallback
--     department, configured tax rate) are re-validated same-hotel + active.
--   • Item notes go in pos_check_items.notes; the order note in pos_checks.notes
--     — never zero-priced sale lines.
--   • Every field of every line is validated (safe casts, required keys, bounds,
--     forbidden authoritative fields) BEFORE the idempotency fingerprint, so an
--     invalid cast never escapes as a raw error and the fingerprint is built from
--     a fully-validated, deterministic intent.
--   • The WHOLE basket is validated before ANY line is inserted; all lines insert
--     or none. The combined check note is length-validated (pos_check_note_too_
--     long) — user content is never silently truncated.
--   • Payload-bound idempotency (financial_txn_idempotency, operation_type
--     'save_pos_basket') keyed on the NORMALIZED complete basket intent — same
--     key + same basket replays the original result; any changed line/price/
--     note conflicts; a first-time failure rolls back the pending claim.
--
-- Additive, transaction-wrapped, capability-registered with the anti-downgrade
-- trigger. Applied MANUALLY after 20260722130000. NEVER applied to production
-- as part of this work.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.pos_checks') is null then raise exception 'migration_prerequisite_missing: pos_checks'; end if;
  if to_regclass('public.pos_check_items') is null then raise exception 'migration_prerequisite_missing: pos_check_items'; end if;
  if to_regclass('public.products') is null then raise exception 'migration_prerequisite_missing: products'; end if;
  if to_regclass('public.revenue_codes') is null then raise exception 'migration_prerequisite_missing: revenue_codes'; end if;
  if to_regclass('public.tax_rates') is null then raise exception 'migration_prerequisite_missing: tax_rates'; end if;
  if to_regclass('public.departments') is null then raise exception 'migration_prerequisite_missing: departments'; end if;
  if to_regclass('public.financial_txn_idempotency') is null then raise exception 'migration_prerequisite_missing: financial_txn_idempotency — apply 20260721180000 first'; end if;
  if to_regclass('public.application_capabilities') is null then raise exception 'migration_prerequisite_missing: application_capabilities'; end if;
  if to_regprocedure('public.pms_valid_idem_token(text)') is null then raise exception 'migration_prerequisite_missing: pms_valid_idem_token'; end if;
  if to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is null then raise exception 'migration_prerequisite_missing: pms_txn_idem_claim'; end if;
  if to_regprocedure('public.pms_txn_idem_complete(uuid, text, text, jsonb, uuid, uuid[])') is null then raise exception 'migration_prerequisite_missing: pms_txn_idem_complete'; end if;
  if to_regprocedure('public.has_hotel_role(uuid, text[])') is null then raise exception 'migration_prerequisite_missing: has_hotel_role'; end if;
  if to_regprocedure('public.front_office_has_pos_atomic_product_items_objects()') is null then raise exception 'migration_prerequisite_missing: front_office_has_pos_atomic_product_items_objects — apply 20260722130000 first'; end if;
end $$;

-- ── 1. Additive: a real per-item note column (never a zero-priced line) ───────
alter table public.pos_check_items add column if not exists notes text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pos_check_items_notes_len' and conrelid = 'public.pos_check_items'::regclass) then
    alter table public.pos_check_items add constraint pos_check_items_notes_len check (notes is null or char_length(notes) <= 300);
  end if;
end $$;

-- ── 2. Complete-basket RPC ───────────────────────────────────────────────────
create or replace function public.save_pos_basket(
  p_hotel_id uuid, p_check_id uuid, p_lines jsonb, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key            text := btrim(coalesce(p_idempotency_key, ''));
  v_max_lines      constant integer := 200;          -- total array length
  v_max_sale       constant integer := 100;          -- catalog/override/manual
  v_max_qty        constant numeric := 100000;
  v_max_cents      constant bigint  := 1000000000;   -- 1e9, well under int4 max
  v_item_note_max  constant integer := 300;          -- per-item note
  v_order_note_max constant integer := 500;          -- one note-kind line
  v_desc_max       constant integer := 300;          -- manual description
  v_check_note_max constant integer := 2000;         -- combined check note
  v_is_manager     boolean := public.has_hotel_role(p_hotel_id, array['owner','manager']);
  v_check          public.pos_checks%rowtype;
  v_outlet         public.pos_outlets%rowtype;
  v_elem           jsonb;
  v_kind           text;
  v_intent         jsonb;
  v_sale_count     integer := 0;
  v_qty            numeric;
  v_prod           public.products%rowtype;
  v_rc             public.revenue_codes%rowtype;
  v_taxrow         public.tax_rates%rowtype;
  v_deptrow        public.departments%rowtype;
  v_tmp_uuid       uuid;
  v_unit           integer;
  v_tax            numeric;
  v_dept           uuid;
  v_rc_id          uuid;
  v_out_product    uuid;
  v_desc           text;
  v_note           text;
  v_line           bigint;
  v_line_tax       bigint;
  v_gross          bigint := 0;
  v_taxtotal       bigint := 0;
  v_existing       bigint;
  v_check_gross    bigint;
  v_check_tax      bigint;
  v_check_note     text := '';
  v_merged_note    text;
  v_resolved       jsonb := '[]'::jsonb;
  v_items          jsonb := '[]'::jsonb;
  v_created        uuid[] := array[]::uuid[];
  v_id             uuid;
  v_fp             text;
  v_claim          jsonb;
  v_result         jsonb;
begin
  -- ── Authenticate + authorize (operational POS role) ────────────────────────
  if auth.uid() is null then raise exception 'financial_transaction_forbidden' using errcode = '42501'; end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting','staff']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;

  -- ═════════════════════════════════════════════════════════════════════════
  -- STRUCTURAL validation of EVERY field of EVERY line — STABLE (no DB reads),
  -- runs BEFORE the fingerprint so an invalid cast never escapes as a raw error
  -- and the idempotency intent is always built from fully-validated input.
  -- ═════════════════════════════════════════════════════════════════════════
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
  if jsonb_array_length(p_lines) = 0 then raise exception 'pos_basket_empty' using errcode = 'PT422'; end if;
  if jsonb_array_length(p_lines) > v_max_lines then raise exception 'pos_basket_too_many' using errcode = 'PT422'; end if;

  for v_elem in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_elem) <> 'object' then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
    v_kind := v_elem->>'kind';
    if v_kind is null or v_kind not in ('catalog','catalog_override','manual','note') then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;

    if v_kind = 'catalog' then
      -- No client accounting overrides on a plain catalog line.
      if v_elem ?| array['unit_price_gross_cents','tax_rate_id','tax_rate_percent','department_id','revenue_code_id','description'] then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
      begin v_tmp_uuid := (v_elem->>'product_id')::uuid; exception when others then raise exception 'pos_line_malformed' using errcode = 'PT422'; end;
      if v_tmp_uuid is null then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
      begin v_qty := (v_elem->>'quantity')::numeric; exception when others then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end;
      if v_qty is null or not (v_qty > 0) or v_qty > v_max_qty then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end if;
      v_note := nullif(btrim(coalesce(v_elem->>'note','')), '');
      if v_note is not null and char_length(v_note) > v_item_note_max then raise exception 'pos_note_too_long' using errcode = 'PT422'; end if;
      v_sale_count := v_sale_count + 1;

    elsif v_kind = 'catalog_override' then
      -- A price override is a privileged action; client overrides ONLY the price.
      if not v_is_manager then raise exception 'pos_manual_forbidden' using errcode = '42501'; end if;
      if v_elem ?| array['tax_rate_id','tax_rate_percent','department_id','revenue_code_id','description'] then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
      begin v_tmp_uuid := (v_elem->>'product_id')::uuid; exception when others then raise exception 'pos_line_malformed' using errcode = 'PT422'; end;
      if v_tmp_uuid is null then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
      begin v_qty := (v_elem->>'quantity')::numeric; exception when others then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end;
      if v_qty is null or not (v_qty > 0) or v_qty > v_max_qty then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end if;
      begin v_unit := (v_elem->>'unit_price_gross_cents')::integer; exception when others then raise exception 'pos_override_price_invalid' using errcode = 'PT422'; end;
      if v_unit is null or v_unit <= 0 or v_unit > v_max_cents then raise exception 'pos_override_price_invalid' using errcode = 'PT422'; end if;
      v_note := nullif(btrim(coalesce(v_elem->>'note','')), '');
      if v_note is not null and char_length(v_note) > v_item_note_max then raise exception 'pos_note_too_long' using errcode = 'PT422'; end if;
      v_sale_count := v_sale_count + 1;

    elsif v_kind = 'manual' then
      -- Arbitrary product: privileged, and MUST route through a revenue code.
      if not v_is_manager then raise exception 'pos_manual_forbidden' using errcode = '42501'; end if;
      -- Client may not set tax/department/product directly — routing is by RC.
      if v_elem ?| array['tax_rate_id','tax_rate_percent','department_id','product_id'] then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
      v_desc := btrim(coalesce(v_elem->>'description', ''));
      if v_desc = '' or char_length(v_desc) > v_desc_max then raise exception 'pos_manual_malformed' using errcode = 'PT422'; end if;
      begin v_qty := (v_elem->>'quantity')::numeric; exception when others then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end;
      if v_qty is null or not (v_qty > 0) or v_qty > v_max_qty then raise exception 'pos_quantity_invalid' using errcode = 'PT422'; end if;
      begin v_unit := (v_elem->>'unit_price_gross_cents')::integer; exception when others then raise exception 'pos_manual_price_invalid' using errcode = 'PT422'; end;
      if v_unit is null or v_unit <= 0 or v_unit > v_max_cents then raise exception 'pos_manual_price_invalid' using errcode = 'PT422'; end if;
      if nullif(btrim(coalesce(v_elem->>'revenue_code_id','')), '') is null then raise exception 'pos_manual_revenue_required' using errcode = 'PT422'; end if;
      begin v_tmp_uuid := (v_elem->>'revenue_code_id')::uuid; exception when others then raise exception 'pos_manual_malformed' using errcode = 'PT422'; end;
      v_note := nullif(btrim(coalesce(v_elem->>'note','')), '');
      if v_note is not null and char_length(v_note) > v_item_note_max then raise exception 'pos_note_too_long' using errcode = 'PT422'; end if;
      v_sale_count := v_sale_count + 1;

    else -- note
      if v_elem ?| array['product_id','unit_price_gross_cents','tax_rate_id','tax_rate_percent','department_id','revenue_code_id','quantity','note'] then raise exception 'pos_line_malformed' using errcode = 'PT422'; end if;
      v_note := btrim(coalesce(v_elem->>'description', ''));
      if v_note = '' or char_length(v_note) > v_order_note_max then raise exception 'pos_note_too_long' using errcode = 'PT422'; end if;
    end if;
  end loop;
  if v_sale_count > v_max_sale then raise exception 'pos_basket_too_many' using errcode = 'PT422'; end if;

  -- ── Normalize the COMPLETE basket intent deterministically ─────────────────
  -- Canonical per-kind objects, ordered by their canonical text so the
  -- fingerprint is stable and independent of mutable server price/tax. Any
  -- changed line/price/description/note/quantity changes the fingerprint.
  select jsonb_agg(line order by line::text) into v_intent from (
    select case t.elem->>'kind'
      when 'catalog' then jsonb_build_object('kind','catalog','product_id', t.elem->>'product_id', 'quantity', trim_scale((t.elem->>'quantity')::numeric), 'note', nullif(btrim(t.elem->>'note'), ''))
      when 'catalog_override' then jsonb_build_object('kind','catalog_override','product_id', t.elem->>'product_id', 'quantity', trim_scale((t.elem->>'quantity')::numeric), 'unit', (t.elem->>'unit_price_gross_cents')::numeric, 'note', nullif(btrim(t.elem->>'note'), ''))
      when 'manual'  then jsonb_build_object('kind','manual','description', btrim(t.elem->>'description'), 'quantity', trim_scale((t.elem->>'quantity')::numeric), 'unit', (t.elem->>'unit_price_gross_cents')::numeric, 'revenue_code_id', t.elem->>'revenue_code_id', 'note', nullif(btrim(t.elem->>'note'), ''))
      else                jsonb_build_object('kind','note','description', btrim(t.elem->>'description'))
    end as line
    from jsonb_array_elements(p_lines) as t(elem)
  ) s;
  v_fp := md5(jsonb_build_object('op','save_pos_basket','hotel',p_hotel_id,'check',p_check_id,'lines',v_intent)::text);

  -- ── Claim / replay BEFORE any mutable business-state validation ────────────
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'save_pos_basket', v_key, v_fp);
  if (v_claim->>'replay')::boolean then
    return (v_claim->'result') || jsonb_build_object('idempotent_replay', true);
  end if;

  -- ── First-time: lock + validate check + outlet ─────────────────────────────
  select * into v_check from public.pos_checks where id = p_check_id and hotel_id = p_hotel_id for update;
  if not found then raise exception 'pos_check_invalid' using errcode = 'PT404'; end if;
  if v_check.status <> 'open' then raise exception 'pos_check_not_open' using errcode = 'PT409'; end if;
  select * into v_outlet from public.pos_outlets where id = v_check.outlet_id and hotel_id = p_hotel_id;
  if not found then raise exception 'pos_outlet_invalid' using errcode = 'PT403'; end if;
  if not coalesce(v_outlet.active, true) then raise exception 'pos_outlet_invalid' using errcode = 'PT422'; end if;

  -- ── Resolve EVERY line against business state (in input order). No inserts. ─
  for v_elem in select value from jsonb_array_elements(p_lines) loop
    v_kind := v_elem->>'kind';

    if v_kind = 'note' then
      v_note := btrim(coalesce(v_elem->>'description', ''));
      v_check_note := case when v_check_note = '' then v_note else v_check_note || E'\n' || v_note end;

    elsif v_kind in ('catalog','catalog_override') then
      v_qty := (v_elem->>'quantity')::numeric;
      select * into v_prod from public.products where id = (v_elem->>'product_id')::uuid and hotel_id = p_hotel_id;
      if not found then raise exception 'pos_product_invalid' using errcode = 'PT403'; end if;
      if not coalesce(v_prod.is_active, true) then raise exception 'pos_product_inactive' using errcode = 'PT422'; end if;
      if v_kind = 'catalog' then
        v_unit := coalesce(v_prod.price_gross_cents, v_prod.unit_price_gross_cents, 0);
        if v_unit <= 0 then raise exception 'pos_product_zero_price' using errcode = 'PT422'; end if;
      else
        v_unit := (v_elem->>'unit_price_gross_cents')::integer;  -- override; validated > 0
      end if;
      -- Revenue code / department / tax ALL derived from the product, same-hotel.
      v_rc_id := v_prod.revenue_code_id; v_tax := 0; v_dept := v_prod.department_id;
      if v_rc_id is not null then
        select * into v_rc from public.revenue_codes where id = v_rc_id and hotel_id = p_hotel_id;
        if not found or not coalesce(v_rc.is_active, false) or not coalesce(v_rc.posts_to_folio, false) then raise exception 'pos_revenue_code_unavailable' using errcode = 'PT422'; end if;
        v_dept := coalesce(v_prod.department_id, v_rc.department_id);
        if v_rc.tax_rate_id is not null then
          select * into v_taxrow from public.tax_rates where id = v_rc.tax_rate_id and hotel_id = p_hotel_id;
          if not found or not coalesce(v_taxrow.is_active, false) then raise exception 'pos_tax_rate_invalid' using errcode = 'PT403'; end if;
          v_tax := coalesce(v_taxrow.rate_percent, 0);
        end if;
      end if;
      if v_dept is not null then
        select * into v_deptrow from public.departments where id = v_dept and hotel_id = p_hotel_id;
        if not found or not coalesce(v_deptrow.is_active, true) then raise exception 'pos_department_invalid' using errcode = 'PT403'; end if;
      end if;
      v_desc := coalesce(nullif(btrim(v_prod.code || ' · ' || v_prod.name), '· '), v_prod.name);
      v_note := nullif(btrim(coalesce(v_elem->>'note','')), '');
      v_out_product := v_prod.id;  -- product identity retained for catalog + override

    else -- manual
      v_desc := btrim(coalesce(v_elem->>'description', ''));
      v_qty := (v_elem->>'quantity')::numeric;
      v_unit := (v_elem->>'unit_price_gross_cents')::integer;
      -- Routing is by the SELECTED revenue code (required). No client tax %.
      v_rc_id := (v_elem->>'revenue_code_id')::uuid;
      select * into v_rc from public.revenue_codes where id = v_rc_id and hotel_id = p_hotel_id;
      if not found or not coalesce(v_rc.is_active, false) or not coalesce(v_rc.posts_to_folio, false) then raise exception 'pos_manual_revenue_invalid' using errcode = 'PT403'; end if;
      v_dept := v_rc.department_id;
      v_tax := 0;
      -- 0% only when the revenue code intentionally resolves to an active
      -- configured 0% rate — a configured-but-invalid tax reference is REJECTED.
      if v_rc.tax_rate_id is not null then
        select * into v_taxrow from public.tax_rates where id = v_rc.tax_rate_id and hotel_id = p_hotel_id;
        if not found or not coalesce(v_taxrow.is_active, false) then raise exception 'pos_manual_tax_invalid' using errcode = 'PT403'; end if;
        v_tax := coalesce(v_taxrow.rate_percent, 0);
      end if;
      if v_dept is not null then
        select * into v_deptrow from public.departments where id = v_dept and hotel_id = p_hotel_id;
        if not found or not coalesce(v_deptrow.is_active, true) then raise exception 'pos_manual_department_invalid' using errcode = 'PT403'; end if;
      end if;
      v_note := nullif(btrim(coalesce(v_elem->>'note','')), '');
      v_out_product := null;  -- manual line has no catalog product
    end if;

    if v_kind <> 'note' then
      v_line := round(v_qty * v_unit);
      if v_line <= 0 or v_line > v_max_cents then raise exception 'pos_amount_overflow' using errcode = 'PT422'; end if;
      v_line_tax := case when v_tax > 0 then v_line - round(v_line / (1 + v_tax / 100)) else 0 end;
      v_gross := v_gross + v_line; v_taxtotal := v_taxtotal + v_line_tax;
      if v_gross > v_max_cents then raise exception 'pos_amount_overflow' using errcode = 'PT422'; end if;
      v_resolved := v_resolved || jsonb_build_object('product_id', v_out_product, 'department_id', v_dept, 'revenue_code_id', v_rc_id, 'description', v_desc, 'quantity', v_qty, 'unit', v_unit, 'tax', v_tax, 'line_gross', v_line, 'note', v_note);
    end if;
  end loop;

  -- ── Combined check-note length validated BEFORE any write (no truncation) ───
  if v_check_note <> '' then
    v_merged_note := case when coalesce(btrim(v_check.notes), '') = '' then v_check_note else btrim(v_check.notes) || E'\n' || v_check_note end;
    if char_length(v_merged_note) > v_check_note_max then raise exception 'pos_check_note_too_long' using errcode = 'PT422'; end if;
  end if;

  -- The RESULTING check total must stay in range.
  select coalesce(sum(line_gross_cents), 0) into v_existing from public.pos_check_items where check_id = p_check_id and hotel_id = p_hotel_id;
  if v_existing + v_gross > v_max_cents then raise exception 'pos_amount_overflow' using errcode = 'PT422'; end if;

  -- ── Insert all sale lines (all-or-nothing) ─────────────────────────────────
  for v_elem in select value as line from jsonb_array_elements(v_resolved) loop
    insert into public.pos_check_items
      (hotel_id, check_id, product_id, department_id, revenue_code_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents, notes)
    values
      (p_hotel_id, p_check_id, nullif(v_elem->>'product_id','')::uuid, nullif(v_elem->>'department_id','')::uuid, nullif(v_elem->>'revenue_code_id','')::uuid,
       v_elem->>'description', (v_elem->>'quantity')::numeric, (v_elem->>'unit')::integer, (v_elem->>'tax')::numeric, (v_elem->>'line_gross')::integer, nullif(v_elem->>'note',''))
    returning id into v_id;
    v_created := v_created || v_id;
    v_items := v_items || jsonb_build_object('id', v_id, 'product_id', nullif(v_elem->>'product_id','')::uuid, 'description', v_elem->>'description', 'quantity', (v_elem->>'quantity')::numeric, 'unit_price_gross_cents', (v_elem->>'unit')::integer, 'tax_rate_percent', (v_elem->>'tax')::numeric, 'line_gross_cents', (v_elem->>'line_gross')::integer, 'notes', nullif(v_elem->>'note',''));
  end loop;

  -- ── Order-level note → the CHECK (validated above; never truncated) ─────────
  if v_check_note <> '' then
    update public.pos_checks set notes = v_merged_note where id = p_check_id and hotel_id = p_hotel_id;
  end if;

  -- Authoritative FULL-check totals from ALL current items.
  select coalesce(sum(line_gross_cents), 0),
         coalesce(sum(case when tax_rate_percent > 0 then line_gross_cents - round(line_gross_cents / (1 + tax_rate_percent / 100)) else 0 end), 0)
    into v_check_gross, v_check_tax
    from public.pos_check_items where check_id = p_check_id and hotel_id = p_hotel_id;

  v_result := jsonb_build_object(
    'check_id', p_check_id, 'created_item_ids', to_jsonb(v_created), 'items', v_items,
    'check_note', (select notes from public.pos_checks where id = p_check_id),
    'batch_gross_total_cents', v_gross, 'batch_tax_total_cents', v_taxtotal,
    'check_gross_total_cents', v_check_gross, 'check_tax_total_cents', v_check_tax,
    'gross_total_cents', v_check_gross, 'tax_total_cents', v_check_tax
  );
  perform public.pms_txn_idem_complete(p_hotel_id, 'save_pos_basket', v_key, v_result, p_check_id, v_created);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;

revoke all on function public.save_pos_basket(uuid, uuid, jsonb, text) from public, anon, service_role;
grant execute on function public.save_pos_basket(uuid, uuid, jsonb, text) to authenticated;

-- ── 3. Capability registration + probe (adds posAtomicBasket) ────────────────
create or replace function public.front_office_has_pos_atomic_basket_objects()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select to_regprocedure('public.save_pos_basket(uuid, uuid, jsonb, text)') is not null
     and exists (select 1 from pg_attribute where attrelid = 'public.pos_check_items'::regclass and attname = 'notes' and not attisdropped);
$$;
revoke all on function public.front_office_has_pos_atomic_basket_objects() from public, anon;
grant execute on function public.front_office_has_pos_atomic_basket_objects() to authenticated, service_role;

insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('pos_atomic_basket', 1, '20260722140000_pos_atomic_basket.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case when excluded.capability_version > public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
      installed_by_migration = case when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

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
    ),
    'posAtomicBasket', jsonb_build_object(
      'available', public.front_office_has_pos_atomic_basket_objects(),
      'version', coalesce((select capability_version from v where capability_key='pos_atomic_basket'), 0)
    )
  );
$$;
revoke all on function public.front_office_capabilities() from public, anon;
grant execute on function public.front_office_capabilities() to authenticated, service_role;

commit;
