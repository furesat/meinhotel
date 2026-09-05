-- Atomic Bar POS product-item posting — real database proof on the disposable
-- harness (bootstrap + every migration + seed), under ON_ERROR_STOP=1 so any
-- failed assertion or unexpected raise aborts the suite. Covers add_pos_product_items:
-- atomicity, server-authoritative resolution, eligibility, quantity/overflow
-- bounds, role gating and registry idempotency. Concurrency (QP-ATOMIC 19) is
-- driven from tests/pos-atomic-product-items-db.test.ts with two parallel psql
-- connections.

-- ── Setup ────────────────────────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('88888888-0000-0000-0000-000000000008','staff@a.example'),
  ('66666666-0000-0000-0000-000000000006','house@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','66666666-0000-0000-0000-000000000006','housekeeping')
on conflict do nothing;

insert into public.pos_outlets (id, hotel_id, code, name, active) values
  ('0a000001-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar A', true),
  ('0a000002-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-00000000000b','BAR','Bar B', true);

insert into public.tax_rates (id, hotel_id, name, rate_percent, kind, is_active) values
  ('e1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','USt 20', 20, 'other', true);
insert into public.departments (id, hotel_id, code, name, type) values
  ('de000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar','revenue');
insert into public.revenue_codes (id, hotel_id, code, name, kind, department_id, tax_rate_id, is_active, posts_to_folio) values
  ('c1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar Satış','beverage','de000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', true,  true),
  ('c1000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','OLD','Pasif','beverage','de000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', false, true),
  ('c1000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','INFO','Bilgi','beverage','de000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', true,  false);
insert into public.products (id, hotel_id, code, name, kind, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, is_active) values
  ('a2000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BEER','Efes','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),
  ('a2000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','WINE','Şarap','extra',500,500,'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),
  ('a2000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','OLDP','Pasif Ürün','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', false),
  ('a2000004-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-00000000000a','BADRC','Kötü RC','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000002-0000-0000-0000-000000000002', true),
  ('a2000005-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-00000000000a','NOPOST','Post yok','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000003-0000-0000-0000-000000000003', true),
  ('a2000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','EXP','Pahalı','extra',20000,20000,'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),
  ('ab000001-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-00000000000b','BBEER','B Efes','extra',600,600, null, null, true);

-- Create each check as its hotel's owner; closed fixtures use the real lifecycle.
begin;
select set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001',true);
insert into public.pos_checks (id, hotel_id, outlet_id, status) values
  ('fc000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-00000000000a','open'),
  ('fc000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-00000000000a','open');
select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002',
  '[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'fixture-closed-check');
update public.pos_checks set status='settled',settlement_method='cash'
  where id='fc000002-0000-0000-0000-000000000002';
select set_config('request.jwt.claim.sub','22222222-0000-0000-0000-000000000002',true);
insert into public.pos_checks (id, hotel_id, outlet_id, status) values
  ('fc000003-0000-0000-0000-000000000003','bbbbbbbb-0000-0000-0000-00000000000b','0a000002-0000-0000-0000-00000000000b','open');
commit;

-- Convenience: assert a call raises the given SQLSTATE and leaves the open check unchanged.
create or replace function pg_temp.qp_expect(p_sql text, p_state text, p_label text) returns void language plpgsql as $$
declare n_before int; n_after int; ok boolean := false;
begin
  select count(*) into n_before from public.pos_check_items where check_id='fc000001-0000-0000-0000-000000000001';
  begin execute p_sql; exception when others then if SQLSTATE = p_state then ok := true; else raise; end if; end;
  select count(*) into n_after from public.pos_check_items where check_id='fc000001-0000-0000-0000-000000000001';
  assert ok, p_label || ' — expected SQLSTATE ' || p_state;
  assert n_before = n_after, p_label || ' — rollback: open-check item count must be unchanged';
end $$;

-- ── 1/3/4: atomic multi-item add; server price/tax used; client extras ignored ─
do $$
declare r jsonb; it jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- The item carries a bogus unit_price + tax the RPC must IGNORE.
  r := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":2,"unit_price_gross_cents":1,"tax_rate_percent":99},
          {"product_id":"a2000002-0000-0000-0000-000000000002","quantity":1}]'::jsonb, 'atk-scenario1');
  assert jsonb_array_length(r->'created_item_ids') = 2, 'QP-ATOMIC1 two items inserted atomically';
  -- ck_open was empty, so batch total == full-check total == 1700.
  assert (r->>'batch_gross_total_cents')::int = 1700, 'QP-ATOMIC1 batch gross 600*2 + 500';
  assert (r->>'check_gross_total_cents')::int = 1700, 'QP-ATOMIC1 full-check gross';
  assert (r->>'gross_total_cents')::int = 1700, 'QP-ATOMIC1 alias == full-check gross';
  -- Server price + tax (not the client-supplied 1/99).
  it := (select value from jsonb_array_elements(r->'items') where value->>'product_id'='a2000001-0000-0000-0000-000000000001');
  assert (it->>'unit_price_gross_cents')::int = 600, 'QP-ATOMIC3/4 server product price used (600, not client 1)';
  assert (it->>'tax_rate_percent')::numeric = 20, 'QP-ATOMIC3 server tax used (20, not client 99)';
  raise notice 'PASS QP-ATOMIC1/3/4 atomic add, server-authoritative price+tax';
end $$;

-- ── 2: invalid second product rolls back the first ───────────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.qp_expect(
    $q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},
          {"product_id":"a2000003-0000-0000-0000-000000000003","quantity":1}]'::jsonb, 'atk-scenario2') $q$,
    'PT422', 'QP-ATOMIC2 invalid 2nd product (inactive) rolls back the batch');
  raise notice 'PASS QP-ATOMIC2 rollback on invalid second line';
end $$;

-- ── 5–16: rejection matrix (each leaves the open check unchanged) ─────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- 5 inactive product
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000003-0000-0000-0000-000000000003","quantity":1}]'::jsonb,'atk-reject05') $q$,'PT422','QP-ATOMIC5 inactive product');
  -- 6 cross-hotel product
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"ab000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-reject06') $q$,'PT403','QP-ATOMIC6 cross-hotel product');
  -- 7 inactive revenue code
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000004-0000-0000-0000-000000000004","quantity":1}]'::jsonb,'atk-reject07') $q$,'PT422','QP-ATOMIC7 inactive revenue code');
  -- 8 posts_to_folio=false
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000005-0000-0000-0000-000000000005","quantity":1}]'::jsonb,'atk-reject08') $q$,'PT422','QP-ATOMIC8 non-postable revenue code');
  -- 9 closed check
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-reject09') $q$,'PT409','QP-ATOMIC9 settled check');
  -- 10 cross-hotel check
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000003-0000-0000-0000-000000000003','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-reject10') $q$,'PT404','QP-ATOMIC10 cross-hotel check');
  -- 11 zero quantity
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":0}]'::jsonb,'atk-reject11') $q$,'PT422','QP-ATOMIC11 zero quantity');
  -- 12 negative quantity
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":-1}]'::jsonb,'atk-reject12') $q$,'PT422','QP-ATOMIC12 negative quantity');
  -- 13 excessive quantity
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":100001}]'::jsonb,'atk-reject13') $q$,'PT422','QP-ATOMIC13 excessive quantity');
  -- 14 empty batch
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[]'::jsonb,'atk-reject14') $q$,'PT422','QP-ATOMIC14 empty batch');
  -- 15 excessive line count (>100)
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',(select jsonb_agg(jsonb_build_object('product_id','a2000001-0000-0000-0000-000000000001','quantity',1)) from generate_series(1,101)),'atk-reject15') $q$,'PT422','QP-ATOMIC15 too many lines');
  -- 16 overflow (20000 * 100000 = 2e9 > 1e9)
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000006-0000-0000-0000-000000000006","quantity":100000}]'::jsonb,'atk-reject16') $q$,'PT422','QP-ATOMIC16 amount overflow');
  raise notice 'PASS QP-ATOMIC5..16 rejection matrix (each rolled back)';
end $$;

-- ── 17: same key + same payload → insert once, replay ids ────────────────────
do $$
declare a jsonb; b jsonb; n_reg int; n_before int; n_after int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  select count(*) into n_before from public.pos_check_items where check_id='fc000001-0000-0000-0000-000000000001';
  a := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-idem');
  b := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-idem');
  select count(*) into n_after from public.pos_check_items where check_id='fc000001-0000-0000-0000-000000000001';
  assert (a->'created_item_ids') = (b->'created_item_ids'), 'QP-ATOMIC17 replay returns the original ids';
  assert (b->>'idempotent_replay')::boolean, 'QP-ATOMIC17 replay flagged';
  assert n_after = n_before + 1, 'QP-ATOMIC17 inserted exactly once';
  select count(*) into n_reg from public.financial_txn_idempotency where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and operation_type='pos_add_product_items' and idempotency_key='atk-idem';
  assert n_reg = 1, 'QP-ATOMIC17 one registry row for the shared key';
  raise notice 'PASS QP-ATOMIC17 same key + same payload → one insert, replay ids';
end $$;

-- ── 18: same key + changed payload → conflict ────────────────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":2}]'::jsonb,'atk-idem') $q$,'PT409','QP-ATOMIC18 same key + changed payload conflicts');
  raise notice 'PASS QP-ATOMIC18 same key + changed payload → conflict';
end $$;

-- ── 20: unauthorized role (housekeeping) rejected ────────────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','66666666-0000-0000-0000-000000000006', true); -- housekeeping
  perform pg_temp.qp_expect($q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-reject20') $q$,'42501','QP-ATOMIC20 housekeeping forbidden');
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff CAN
  perform public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-20-staff');
  raise notice 'PASS QP-ATOMIC20 housekeeping rejected, staff allowed';
end $$;

-- ── 21: registry completed ONLY after success (failed key not consumed) ──────
do $$
declare n int; r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- A failing batch under a fresh key must NOT leave a registry row (rolled back).
  begin
    perform public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000003-0000-0000-0000-000000000003","quantity":1}]'::jsonb,'atk-retry');
  exception when others then null; end;
  select count(*) into n from public.financial_txn_idempotency where operation_type='pos_add_product_items' and idempotency_key='atk-retry';
  assert n = 0, 'QP-ATOMIC21 failed batch does not consume the key';
  -- The same key now succeeds with a valid payload.
  r := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-retry');
  assert (r->>'idempotent_replay')::boolean = false and jsonb_array_length(r->'created_item_ids') = 1, 'QP-ATOMIC21 retry with same key succeeds';
  select count(*) into n from public.financial_txn_idempotency where operation_type='pos_add_product_items' and idempotency_key='atk-retry' and status='completed';
  assert n = 1, 'QP-ATOMIC21 registry completed only after the successful insert';
  raise notice 'PASS QP-ATOMIC21 registry completes only after success';
end $$;

-- ═══════════════════════════════════════════════════════════════════════════
-- Corrective follow-up: full accounting hotel-scoping, outlet validation,
-- mutable-state-independent replay, and the batch-vs-check totals contract.
-- ═══════════════════════════════════════════════════════════════════════════

-- Extra setup: cross-hotel + inactive accounting references, extra outlets/checks.
insert into public.tax_rates (id, hotel_id, name, rate_percent, kind, is_active) values
  ('eb000001-0000-0000-0000-0000000000b1','bbbbbbbb-0000-0000-0000-00000000000b','B USt', 20, 'other', true),   -- cross-hotel
  ('e1000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','Pasif USt', 10, 'other', false); -- inactive
insert into public.departments (id, hotel_id, code, name, type, is_active) values
  ('db000001-0000-0000-0000-0000000000b1','bbbbbbbb-0000-0000-0000-00000000000b','BDEP','B Dept','revenue', true); -- cross-hotel
insert into public.revenue_codes (id, hotel_id, code, name, kind, department_id, tax_rate_id, is_active, posts_to_folio) values
  ('c1000004-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-00000000000a','XTAX','Cross tax','beverage','de000001-0000-0000-0000-000000000001','eb000001-0000-0000-0000-0000000000b1', true, true),  -- tax cross-hotel
  ('c1000005-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-00000000000a','ITAX','Inactive tax','beverage','de000001-0000-0000-0000-000000000001','e1000002-0000-0000-0000-000000000002', true, true),  -- tax inactive
  ('c1000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','XDEP','Cross dept','beverage','db000001-0000-0000-0000-0000000000b1','e1000001-0000-0000-0000-000000000001', true, true);  -- rc dept cross-hotel
insert into public.products (id, hotel_id, code, name, kind, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, is_active) values
  ('a2000007-0000-0000-0000-000000000007','aaaaaaaa-0000-0000-0000-00000000000a','PXTAX','Cross tax ürün','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000004-0000-0000-0000-000000000004', true),
  ('a2000008-0000-0000-0000-000000000008','aaaaaaaa-0000-0000-0000-00000000000a','PXDEP','Cross dept ürün','extra',600,600,'db000001-0000-0000-0000-0000000000b1','c1000001-0000-0000-0000-000000000001', true),
  ('a2000009-0000-0000-0000-000000000009','aaaaaaaa-0000-0000-0000-00000000000a','PITAX','Inactive tax ürün','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000005-0000-0000-0000-000000000005', true),
  ('a2000010-0000-0000-0000-000000000010','aaaaaaaa-0000-0000-0000-00000000000a','PRCDEP','RC dept fallback','extra',600,600, null,'c1000006-0000-0000-0000-000000000006', true);
-- The outlet becomes unavailable AFTER opening a valid check. This preserves
-- RPC checks for existing rows without disabling the newer INSERT guards.
insert into public.pos_outlets (id, hotel_id, code, name, active) values
  ('0a000003-0000-0000-0000-00000000000c','aaaaaaaa-0000-0000-0000-00000000000a','OFF','Pasif Outlet', true),
  ('0a000004-0000-0000-0000-00000000000d','aaaaaaaa-0000-0000-0000-00000000000a','MOVE','Moved Outlet', true);
begin;
select set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001',true);
insert into public.pos_checks (id, hotel_id, outlet_id, status) values
  ('fc000004-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-00000000000a','0a000004-0000-0000-0000-00000000000d','open'), -- outlet moves hotels below
  ('fc000005-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-00000000000a','0a000003-0000-0000-0000-00000000000c','open'), -- outlet deactivated below
  ('fc000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-00000000000a','open'), -- settle-replay
  ('fc000007-0000-0000-0000-000000000007','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-00000000000a','open'), -- price-replay
  ('fc000008-0000-0000-0000-000000000008','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-00000000000a','open'); -- totals (pre-existing item)
commit;
update public.pos_outlets set active=false where id='0a000003-0000-0000-0000-00000000000c';
update public.pos_outlets set hotel_id='bbbbbbbb-0000-0000-0000-00000000000b'
  where id='0a000004-0000-0000-0000-00000000000d';

create or replace function pg_temp.qp_expect_on(p_check uuid, p_sql text, p_state text, p_label text) returns void language plpgsql as $$
declare n_before int; n_after int; ok boolean := false;
begin
  select count(*) into n_before from public.pos_check_items where check_id = p_check;
  begin execute p_sql; exception when others then if SQLSTATE = p_state then ok := true; else raise; end if; end;
  select count(*) into n_after from public.pos_check_items where check_id = p_check;
  assert ok, p_label || ' — expected SQLSTATE ' || p_state;
  assert n_before = n_after, p_label || ' — rollback: item count unchanged';
end $$;

-- ── ATOMIC-C1..C6: cross-hotel / inactive accounting + outlet ────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- C1 cross-hotel tax rate
  perform pg_temp.qp_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000007-0000-0000-0000-000000000007","quantity":1}]'::jsonb,'atk-cross01') $q$,'PT403','ATOMIC-C1 cross-hotel tax rate');
  -- C2 cross-hotel product department
  perform pg_temp.qp_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000008-0000-0000-0000-000000000008","quantity":1}]'::jsonb,'atk-cross02') $q$,'PT403','ATOMIC-C2 cross-hotel product department');
  -- C3 cross-hotel revenue-code department (fallback)
  perform pg_temp.qp_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000010-0000-0000-0000-000000000010","quantity":1}]'::jsonb,'atk-cross03') $q$,'PT403','ATOMIC-C3 cross-hotel revenue-code department');
  -- C4 inactive tax rate
  perform pg_temp.qp_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"product_id":"a2000009-0000-0000-0000-000000000009","quantity":1}]'::jsonb,'atk-cross04') $q$,'PT403','ATOMIC-C4 inactive tax rate');
  -- C5 cross-hotel outlet on the check
  perform pg_temp.qp_expect_on('fc000004-0000-0000-0000-000000000004', $q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000004-0000-0000-0000-000000000004','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-cross05') $q$,'PT403','ATOMIC-C5 cross-hotel outlet');
  -- C6 inactive outlet on the check
  perform pg_temp.qp_expect_on('fc000005-0000-0000-0000-000000000005', $q$ select public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000005-0000-0000-0000-000000000005','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-cross06') $q$,'PT422','ATOMIC-C6 inactive outlet');
  raise notice 'PASS ATOMIC-C1..C6 accounting + outlet hotel-scoping';
end $$;

-- ── ATOMIC-R1: exact retry AFTER the check is settled → replays original ─────
do $$
declare a jsonb; b jsonb; n_before int; n_after int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  a := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000006-0000-0000-0000-000000000006','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-settle');
  select count(*) into n_before from public.pos_check_items where check_id='fc000006-0000-0000-0000-000000000006';
  update public.pos_checks set status='settled', settlement_method='cash', settled_at=now() where id='fc000006-0000-0000-0000-000000000006';
  -- Same key + same payload after settlement → replay (NOT pos_check_not_open).
  b := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000006-0000-0000-0000-000000000006','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-settle');
  select count(*) into n_after from public.pos_check_items where check_id='fc000006-0000-0000-0000-000000000006';
  assert (b->>'idempotent_replay')::boolean, 'ATOMIC-R1 settled-then-retry replays';
  assert (a->'created_item_ids') = (b->'created_item_ids'), 'ATOMIC-R1 original item ids returned';
  assert n_after = n_before, 'ATOMIC-R1 no additional items inserted';
  raise notice 'PASS ATOMIC-R1 replay independent of settled check';
end $$;

-- ── ATOMIC-R2: exact retry AFTER the product price changed → replays original ─
do $$
declare a jsonb; b jsonb; n_before int; n_after int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  a := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000007-0000-0000-0000-000000000007','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-price');
  select count(*) into n_before from public.pos_check_items where check_id='fc000007-0000-0000-0000-000000000007';
  update public.products set price_gross_cents = 999 where id='a2000001-0000-0000-0000-000000000001';
  -- Same key + same payload after a price change → replay original price, NO conflict.
  b := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000007-0000-0000-0000-000000000007','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'atk-price');
  select count(*) into n_after from public.pos_check_items where check_id='fc000007-0000-0000-0000-000000000007';
  assert (b->>'idempotent_replay')::boolean, 'ATOMIC-R2 price-changed retry replays (no conflict)';
  assert (a->'items'->0->>'unit_price_gross_cents') = '600' and (b->'items'->0->>'unit_price_gross_cents') = '600', 'ATOMIC-R2 original price returned';
  assert n_after = n_before, 'ATOMIC-R2 no duplicate item inserted';
  update public.products set price_gross_cents = 600 where id='a2000001-0000-0000-0000-000000000001'; -- restore
  raise notice 'PASS ATOMIC-R2 replay independent of product price';
end $$;

-- ── ATOMIC-T1: existing item + new batch → correct batch vs full-check totals ─
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- Pre-existing item on the check (1000 gross, tax 0) inserted directly.
  insert into public.pos_check_items (hotel_id, check_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','fc000008-0000-0000-0000-000000000008','Seed', 1, 1000, 0, 1000);
  r := public.add_pos_product_items('aaaaaaaa-0000-0000-0000-00000000000a','fc000008-0000-0000-0000-000000000008','[{"product_id":"a2000001-0000-0000-0000-000000000001","quantity":2}]'::jsonb,'atk-totals');
  assert (r->>'batch_gross_total_cents')::int = 1200, 'ATOMIC-T1 batch = 600*2 only';
  assert (r->>'check_gross_total_cents')::int = 2200, 'ATOMIC-T1 full check = 1000 (existing) + 1200 (batch)';
  assert (r->>'gross_total_cents')::int = 2200, 'ATOMIC-T1 alias == full-check total (never the batch)';
  raise notice 'PASS ATOMIC-T1 batch vs full-check totals contract';
end $$;

\echo 'ALL POS-ATOMIC DO-BLOCK TESTS COMPLETED'
