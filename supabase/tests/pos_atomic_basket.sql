-- Atomic COMPLETE-BASKET Bar POS save — real database proof on the disposable
-- harness (bootstrap + every migration + seed), under ON_ERROR_STOP=1 so any
-- failed assertion or unexpected raise aborts the suite. Covers save_pos_basket:
-- one-transaction commit of catalog + catalog_override + manual + notes;
-- server-authoritative catalog/override accounting; catalog_override retaining
-- product identity and overriding ONLY the unit price; manual lines routed
-- through a REQUIRED revenue code (tax + department derived from it, never a
-- client %); combined-check-note overflow rejected before any write; typed
-- errors for malformed casts (never a raw 22P02); and registry idempotency bound
-- to the normalized basket. Concurrency (BASKET-CONC) is driven from
-- tests/pos-atomic-basket-db.test.ts with two parallel psql connections.
--
-- All UUIDs here are strictly hex so the suite runs unmodified on real Postgres.

-- ── Setup ────────────────────────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('88888888-0000-0000-0000-000000000008','staff@a.example'),
  ('66666666-0000-0000-0000-000000000006','house@a.example'),
  ('99999999-0000-0000-0000-000000000009','manager@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','66666666-0000-0000-0000-000000000006','housekeeping'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','99999999-0000-0000-0000-000000000009','manager')
on conflict do nothing;

insert into public.tax_rates (id, hotel_id, name, rate_percent, kind, is_active) values
  ('e1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','USt 20', 20, 'other', true),
  ('e1000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','Pasif USt', 10, 'other', false),
  ('e1000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','USt 0', 0, 'other', true),   -- intentional active 0%
  ('e100000b-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-00000000000b','B USt', 20, 'other', true);   -- cross-hotel
insert into public.departments (id, hotel_id, code, name, type, is_active) values
  ('d1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar','revenue', true),
  ('d1000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','OLD','Pasif Dept','revenue', false),
  ('d100000b-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-00000000000b','BDEP','B Dept','revenue', true);  -- cross-hotel
insert into public.revenue_codes (id, hotel_id, code, name, kind, department_id, tax_rate_id, is_active, posts_to_folio) values
  ('c1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar Satış','beverage','d1000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', true, true),
  ('c1000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','OLD','Pasif RC','beverage','d1000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', false, true),   -- inactive
  ('c1000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','INFO','Postsuz','beverage','d1000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', true, false),   -- non-postable
  ('c1000004-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-00000000000a','XTAX','Cross tax','beverage','d1000001-0000-0000-0000-000000000001','e100000b-0000-0000-0000-00000000000b', true, true),   -- tax cross-hotel
  ('c1000005-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-00000000000a','ITAX','Inactive tax','beverage','d1000001-0000-0000-0000-000000000001','e1000002-0000-0000-0000-000000000002', true, true),   -- tax inactive
  ('c1000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','XDEP','Cross dept','beverage','d100000b-0000-0000-0000-00000000000b','e1000001-0000-0000-0000-000000000001', true, true),   -- dept cross-hotel
  ('c1000007-0000-0000-0000-000000000007','aaaaaaaa-0000-0000-0000-00000000000a','IDEP','Inactive dept','beverage','d1000002-0000-0000-0000-000000000002','e1000001-0000-0000-0000-000000000001', true, true),   -- dept inactive
  ('c1000008-0000-0000-0000-000000000008','aaaaaaaa-0000-0000-0000-00000000000a','ZERO','Sıfır vergi','beverage','d1000001-0000-0000-0000-000000000001','e1000003-0000-0000-0000-000000000003', true, true),   -- intentional 0%
  ('c100000b-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-00000000000b','BRC','B RC','beverage','d100000b-0000-0000-0000-00000000000b','e100000b-0000-0000-0000-00000000000b', true, true);   -- cross-hotel RC
insert into public.products (id, hotel_id, code, name, kind, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, is_active) values
  ('a2000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BEER','Efes','extra',600,600,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),
  ('a2000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','WINE','Şarap','extra',500,500,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),
  ('a2000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','OLDP','Pasif','extra',600,600,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', false),
  ('a2000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','EXP','Pahalı','extra',20000,20000,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true);
insert into public.pos_outlets (id, hotel_id, code, name, active) values
  ('0a000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar A', true);
-- Scope the owner identity to fixture creation; each scenario sets its own actor.
begin;
select set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001',true);
insert into public.pos_checks (id, hotel_id, outlet_id, status) values
  ('fc000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- rejection matrix
  ('fc000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- catalog-only + replay
  ('fc000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- override price conflict
  ('fc000005-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- catalog_override
  ('fc000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- manual via RC
  ('fc000007-0000-0000-0000-000000000007','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- intentional 0%
  ('fc000008-0000-0000-0000-000000000008','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- check-note overflow
  ('fc000009-0000-0000-0000-000000000009','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- full basket commit
  ('fc00000c-0000-0000-0000-00000000000c','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'); -- manager allowed
commit;

-- Assert a call raises the given SQLSTATE and leaves BOTH the check items AND the
-- check note unchanged (all-or-nothing across the whole basket).
create or replace function pg_temp.b_expect_on(p_check uuid, p_sql text, p_state text, p_label text) returns void language plpgsql as $$
declare n_before int; n_after int; note_before text; note_after text; ok boolean := false;
begin
  select count(*) into n_before from public.pos_check_items where check_id = p_check;
  select notes into note_before from public.pos_checks where id = p_check;
  begin execute p_sql; exception when others then if SQLSTATE = p_state then ok := true; else raise; end if; end;
  select count(*) into n_after from public.pos_check_items where check_id = p_check;
  select notes into note_after from public.pos_checks where id = p_check;
  assert ok, p_label || ' — expected SQLSTATE ' || p_state;
  assert n_before = n_after, p_label || ' — rollback: item count must be unchanged';
  assert note_before is not distinct from note_after, p_label || ' — rollback: check note must be unchanged';
end $$;

-- ── BASKET1: catalog-only atomic, staff allowed, server price + tax ──────────
do $$
declare r jsonb; it jsonb;
begin
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":2},
          {"kind":"catalog","product_id":"a2000002-0000-0000-0000-000000000002","quantity":1}]'::jsonb, 'bsk-cat1');
  assert jsonb_array_length(r->'created_item_ids') = 2, 'BASKET1 two catalog items committed atomically';
  assert (r->>'batch_gross_total_cents')::int = 1700, 'BASKET1 batch gross 600*2 + 500';
  it := (select value from jsonb_array_elements(r->'items') where value->>'product_id'='a2000001-0000-0000-0000-000000000001');
  assert (it->>'unit_price_gross_cents')::int = 600 and (it->>'tax_rate_percent')::numeric = 20, 'BASKET1 server price + tax';
  raise notice 'PASS BASKET1 catalog-only atomic, staff allowed, server price+tax';
end $$;

-- ── BASKET2: catalog_override retains product_id + derives accounting ────────
do $$
declare r jsonb; it jsonb; row_dept uuid; row_rc uuid;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true); -- owner
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000005-0000-0000-0000-000000000005',
        '[{"kind":"catalog_override","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"unit_price_gross_cents":999,"note":"vip price"}]'::jsonb, 'bsk-ovr1');
  it := r->'items'->0;
  assert it->>'product_id' = 'a2000001-0000-0000-0000-000000000001', 'BASKET2 override retains product identity';
  assert (it->>'unit_price_gross_cents')::int = 999, 'BASKET2 override applies the custom price';
  assert (it->>'tax_rate_percent')::numeric = 20, 'BASKET2 override keeps the product tax (not client-set)';
  assert it->>'notes' = 'vip price', 'BASKET2 override item note stored';
  select department_id, revenue_code_id into row_dept, row_rc from public.pos_check_items where id = (it->>'id')::uuid;
  assert row_dept = 'd1000001-0000-0000-0000-000000000001', 'BASKET2 department derived from the product';
  assert row_rc = 'c1000001-0000-0000-0000-000000000001', 'BASKET2 revenue code derived from the product';
  raise notice 'PASS BASKET2 catalog_override retains product_id + server-derived accounting';
end $$;

-- ── BASKET3: staff cannot use catalog_override → whole basket rolls back ─────
do $$ begin
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},
          {"kind":"catalog_override","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"unit_price_gross_cents":100}]'::jsonb, 'bsk-staffovr') $q$,
    '42501', 'BASKET3 staff catalog_override forbidden, catalog rolled back too');
  raise notice 'PASS BASKET3 catalog_override forbidden for staff rolls back the whole basket';
end $$;

-- ── BASKET4: manual line derives tax + department from the revenue code ──────
do $$
declare r jsonb; it jsonb; row_dept uuid; row_rc uuid; row_prod uuid;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000006-0000-0000-0000-000000000006',
        '[{"kind":"manual","description":"Off-menu cocktail","quantity":1,"unit_price_gross_cents":1200,"revenue_code_id":"c1000001-0000-0000-0000-000000000001"}]'::jsonb, 'bsk-man1');
  it := r->'items'->0;
  assert (it->>'tax_rate_percent')::numeric = 20, 'BASKET4 manual tax derived from the revenue code';
  -- gross 1200 @ 20% → tax = 200.
  assert (r->>'batch_tax_total_cents')::int = 200, 'BASKET4 manual tax computed server-side';
  select department_id, revenue_code_id, product_id into row_dept, row_rc, row_prod from public.pos_check_items where id = (it->>'id')::uuid;
  assert row_dept = 'd1000001-0000-0000-0000-000000000001', 'BASKET4 department from the revenue code';
  assert row_rc = 'c1000001-0000-0000-0000-000000000001', 'BASKET4 revenue code stored';
  assert row_prod is null, 'BASKET4 manual line has no catalog product';
  raise notice 'PASS BASKET4 manual line derives tax + department from the revenue code';
end $$;

-- ── BASKET5..11: manual revenue-code / accounting rejection matrix ────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- 5 manual WITHOUT a revenue code
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900}]'::jsonb,'bsk-norc') $q$,'PT422','BASKET5 manual without revenue code');
  -- 6 cross-hotel revenue code
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c100000b-0000-0000-0000-00000000000b"}]'::jsonb,'bsk-xhotelrc') $q$,'PT403','BASKET6 cross-hotel revenue code');
  -- 7a inactive revenue code
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c1000002-0000-0000-0000-000000000002"}]'::jsonb,'bsk-inactiverc') $q$,'PT403','BASKET7a inactive revenue code');
  -- 7b non-postable revenue code
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c1000003-0000-0000-0000-000000000003"}]'::jsonb,'bsk-nprc') $q$,'PT403','BASKET7b non-postable revenue code');
  -- 8 RC fallback department cross-hotel
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c1000006-0000-0000-0000-000000000006"}]'::jsonb,'bsk-xdep') $q$,'PT403','BASKET8 revenue-code fallback department cross-hotel');
  -- 9 RC fallback department inactive
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c1000007-0000-0000-0000-000000000007"}]'::jsonb,'bsk-idep') $q$,'PT403','BASKET9 revenue-code fallback department inactive');
  -- 10 RC configured tax cross-hotel
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c1000004-0000-0000-0000-000000000004"}]'::jsonb,'bsk-xtax') $q$,'PT403','BASKET10 configured tax cross-hotel');
  -- 11 RC configured tax inactive
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c1000005-0000-0000-0000-000000000005"}]'::jsonb,'bsk-itax') $q$,'PT403','BASKET11 configured tax inactive');
  raise notice 'PASS BASKET5..11 manual revenue-code / accounting rejection matrix';
end $$;

-- ── BASKET12: intentional configured 0% rate is accepted (0% tax, committed) ──
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000007-0000-0000-0000-000000000007',
        '[{"kind":"manual","description":"Zero-rated","quantity":1,"unit_price_gross_cents":1000,"revenue_code_id":"c1000008-0000-0000-0000-000000000008"}]'::jsonb, 'bsk-zero');
  assert jsonb_array_length(r->'created_item_ids') = 1, 'BASKET12 zero-rated manual committed';
  assert (r->'items'->0->>'tax_rate_percent')::numeric = 0 and (r->>'batch_tax_total_cents')::int = 0, 'BASKET12 intentional 0% resolves to zero tax';
  -- `%` is a RAISE placeholder; `%%` emits the literal sign the harness matches.
  raise notice 'PASS BASKET12 intentional configured 0%% rate accepted';
end $$;

-- ── BASKET13: same key + changed override price → conflict ───────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000003-0000-0000-0000-000000000003',
        '[{"kind":"catalog_override","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"unit_price_gross_cents":700}]'::jsonb, 'bsk-ovprice');
  perform pg_temp.b_expect_on('fc000003-0000-0000-0000-000000000003',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000003-0000-0000-0000-000000000003',
        '[{"kind":"catalog_override","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"unit_price_gross_cents":900}]'::jsonb, 'bsk-ovprice') $q$,
    'PT409', 'BASKET13 changed override price under same key conflicts');
  raise notice 'PASS BASKET13 same key + changed override price → conflict';
end $$;

-- ── BASKET14: overlong COMBINED check note rolls back all basket changes ──────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  update public.pos_checks set notes = repeat('a', 1950) where id = 'fc000008-0000-0000-0000-000000000008';
  perform pg_temp.b_expect_on('fc000008-0000-0000-0000-000000000008',
    format($q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000008-0000-0000-0000-000000000008', %L::jsonb, 'bsk-longchecknote') $q$,
      '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"' || repeat('b', 200) || '"}]'),
    'PT422', 'BASKET14 combined check note over the limit rolls back everything');
  raise notice 'PASS BASKET14 overlong combined check note rolls back all changes';
end $$;

-- ── BASKET15: malformed numeric / UUID → typed error (never a raw 22P02 cast) ─
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- non-uuid product id → typed pos_line_malformed (PT422), not raw invalid_text_representation.
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"catalog","product_id":"not-a-uuid","quantity":1}]'::jsonb,'bsk-baduuid') $q$,'PT422','BASKET15a non-uuid product id → typed error');
  -- non-numeric quantity → typed pos_quantity_invalid.
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":"abc"}]'::jsonb,'bsk-badqty') $q$,'PT422','BASKET15b non-numeric quantity → typed error');
  -- non-integer override price → typed pos_override_price_invalid.
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"catalog_override","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"unit_price_gross_cents":"xx"}]'::jsonb,'bsk-badprice') $q$,'PT422','BASKET15c non-integer override price → typed error');
  -- forbidden authoritative field on a manual line (client-set tax) → pos_line_malformed.
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001', $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"c1000001-0000-0000-0000-000000000001","tax_rate_percent":10}]'::jsonb,'bsk-badfield') $q$,'PT422','BASKET15d client tax field on a manual line rejected');
  raise notice 'PASS BASKET15 malformed casts + forbidden fields → typed errors (no raw 22P02)';
end $$;

-- ── BASKET16: complete basket (catalog + override + manual + notes) commits ──
do $$
declare r jsonb; n_zero int; chk_note text;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000009-0000-0000-0000-000000000009',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"note":"no ice"},
          {"kind":"catalog_override","product_id":"a2000002-0000-0000-0000-000000000002","quantity":1,"unit_price_gross_cents":450},
          {"kind":"manual","description":"Corkage","quantity":1,"unit_price_gross_cents":300,"revenue_code_id":"c1000001-0000-0000-0000-000000000001"},
          {"kind":"note","description":"birthday table"}]'::jsonb, 'bsk-full');
  assert jsonb_array_length(r->'created_item_ids') = 3, 'BASKET16 exactly three sale lines (note is not a line)';
  select count(*) into n_zero from public.pos_check_items where check_id='fc000009-0000-0000-0000-000000000009' and line_gross_cents = 0;
  assert n_zero = 0, 'BASKET16 no zero-priced note line';
  chk_note := (select notes from public.pos_checks where id='fc000009-0000-0000-0000-000000000009');
  assert chk_note = 'birthday table' and r->>'check_note' = 'birthday table', 'BASKET16 order note stored on the check';
  raise notice 'PASS BASKET16 complete basket commits atomically';
end $$;

-- ── BASKET17: housekeeping rejected for the whole terminal ───────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','66666666-0000-0000-0000-000000000006', true);
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001','[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'bsk-house') $q$,
    '42501', 'BASKET17 housekeeping forbidden');
  raise notice 'PASS BASKET17 housekeeping rejected';
end $$;

-- ── BASKET18: same key + same basket replays original ids, inserts once ──────
do $$
declare a jsonb; b jsonb; n_reg int; n_before int; n_after int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  select count(*) into n_before from public.pos_check_items where check_id='fc000002-0000-0000-0000-000000000002';
  a := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002','[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"same note"}]'::jsonb,'bsk-idem1');
  b := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002','[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"same note"}]'::jsonb,'bsk-idem1');
  select count(*) into n_after from public.pos_check_items where check_id='fc000002-0000-0000-0000-000000000002';
  assert (a->'created_item_ids') = (b->'created_item_ids') and (b->>'idempotent_replay')::boolean, 'BASKET18 replay returns original ids';
  assert n_after = n_before + 1, 'BASKET18 the sale line inserted exactly once';
  select count(*) into n_reg from public.financial_txn_idempotency where operation_type='save_pos_basket' and idempotency_key='bsk-idem1';
  assert n_reg = 1, 'BASKET18 one registry row for the shared key';
  raise notice 'PASS BASKET18 same key + same basket → one insert, replay ids';
end $$;

-- ── BASKET19: manager allowed to post override + manual lines ────────────────
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009', true); -- manager
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc00000c-0000-0000-0000-00000000000c',
        '[{"kind":"catalog_override","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"unit_price_gross_cents":550},
          {"kind":"manual","description":"Manager comp","quantity":1,"unit_price_gross_cents":750,"revenue_code_id":"c1000001-0000-0000-0000-000000000001"}]'::jsonb,'bsk-manager');
  assert jsonb_array_length(r->'created_item_ids') = 2, 'BASKET19 manager override + manual committed';
  raise notice 'PASS BASKET19 manager allowed to post override + manual lines';
end $$;

\echo 'ALL POS-BASKET DO-BLOCK TESTS COMPLETED'
