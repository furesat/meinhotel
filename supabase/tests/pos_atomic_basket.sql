-- Atomic COMPLETE-BASKET Bar POS save — real database proof on the disposable
-- harness (bootstrap + every migration + seed), under ON_ERROR_STOP=1 so any
-- failed assertion or unexpected raise aborts the suite. Covers save_pos_basket:
-- one-transaction commit of catalog + authorized manual + item notes + an
-- order-level check note; server-authoritative catalog accounting; manual lines
-- owner/manager only with tax ONLY from a same-hotel active tax-rate id; notes
-- stored in real columns (never zero-priced lines); whole-basket validation
-- before ANY insert; and registry idempotency bound to the normalized basket.
-- Concurrency (BASKET-CONC) is driven from tests/pos-atomic-basket-db.test.ts
-- with two parallel psql connections.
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
  ('e100000b-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-00000000000b','B USt', 20, 'other', true);
insert into public.departments (id, hotel_id, code, name, type, is_active) values
  ('d1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar','revenue', true),
  ('d100000b-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-00000000000b','BDEP','B Dept','revenue', true);
insert into public.revenue_codes (id, hotel_id, code, name, kind, department_id, tax_rate_id, is_active, posts_to_folio) values
  ('c1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar Satış','beverage','d1000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', true, true);
insert into public.products (id, hotel_id, code, name, kind, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, is_active) values
  ('a2000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BEER','Efes','extra',600,600,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),
  ('a2000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','WINE','Şarap','extra',500,500,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),
  ('a2000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','OLDP','Pasif','extra',600,600,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', false),
  ('a2000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','EXP','Pahalı','extra',20000,20000,'d1000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true);
insert into public.pos_outlets (id, hotel_id, code, name, active) values
  ('0a000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar A', true),
  ('0b000001-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-00000000000b','BAR','Bar B', true);
insert into public.pos_checks (id, hotel_id, outlet_id, status) values
  ('fc000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- rejection matrix
  ('fc000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- same-basket replay
  ('fc000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- changed manual price
  ('fc000004-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- changed note
  ('fc000005-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- combined basket
  ('fc000006-0000-0000-0000-000000000006','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- manual tax computed
  ('fc000007-0000-0000-0000-000000000007','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- overflow
  ('fc000008-0000-0000-0000-000000000008','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- totals (pre-existing)
  ('fc000009-0000-0000-0000-000000000009','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- settled-then-retry
  ('fc00000a-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- failed-key retry
  ('fc00000b-0000-0000-0000-00000000000b','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'), -- staff manual reject
  ('fc00000c-0000-0000-0000-00000000000c','aaaaaaaa-0000-0000-0000-00000000000a','0a000001-0000-0000-0000-000000000001','open'); -- manager allowed

-- Convenience: assert a call raises the given SQLSTATE and leaves BOTH the check
-- items AND the check note unchanged (all-or-nothing across the whole basket).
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

-- ── BASKET1: catalog-only atomic, server-authoritative price + tax ───────────
do $$
declare r jsonb; it jsonb;
begin
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff CAN post catalog
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":2},
          {"kind":"catalog","product_id":"a2000002-0000-0000-0000-000000000002","quantity":1}]'::jsonb, 'bsk-cat1');
  assert jsonb_array_length(r->'created_item_ids') = 2, 'BASKET1 two catalog items committed atomically';
  assert (r->>'batch_gross_total_cents')::int = 1700, 'BASKET1 batch gross 600*2 + 500';
  assert (r->>'check_gross_total_cents')::int = 1700, 'BASKET1 full-check gross';
  assert (r->>'gross_total_cents')::int = 1700, 'BASKET1 alias == full-check gross';
  it := (select value from jsonb_array_elements(r->'items') where value->>'product_id'='a2000001-0000-0000-0000-000000000001');
  assert (it->>'unit_price_gross_cents')::int = 600, 'BASKET1 server product price used';
  assert (it->>'tax_rate_percent')::numeric = 20, 'BASKET1 server tax used';
  raise notice 'PASS BASKET1 catalog-only atomic, staff allowed, server price+tax';
end $$;

-- ── BASKET2: catalog + manual + item note + order note, all in ONE commit ────
do $$
declare r jsonb; cat jsonb; man jsonb; n_lines int; n_zero int; chk_note text;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true); -- owner CAN post manual
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000005-0000-0000-0000-000000000005',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1,"note":"no ice"},
          {"kind":"manual","description":"Chef special","quantity":1,"unit_price_gross_cents":1500,"tax_rate_id":"e1000001-0000-0000-0000-000000000001"},
          {"kind":"note","description":"rush please"}]'::jsonb, 'bsk-comb1');
  -- The order note is NOT a sale line: exactly 2 created items (catalog + manual).
  assert jsonb_array_length(r->'created_item_ids') = 2, 'BASKET2 only the two SALE lines are created items';
  select count(*) into n_lines from public.pos_check_items where check_id='fc000005-0000-0000-0000-000000000005';
  assert n_lines = 2, 'BASKET2 check has exactly two item rows (note is not a line)';
  -- No zero-priced marker line was written for the note.
  select count(*) into n_zero from public.pos_check_items where check_id='fc000005-0000-0000-0000-000000000005' and line_gross_cents = 0;
  assert n_zero = 0, 'BASKET2 no zero-priced note line exists';
  -- Item note stored in the real per-item column.
  cat := (select value from jsonb_array_elements(r->'items') where value->>'product_id'='a2000001-0000-0000-0000-000000000001');
  assert cat->>'notes' = 'no ice', 'BASKET2 catalog item note stored in items[].notes';
  assert (select notes from public.pos_check_items where id = (cat->>'id')::uuid) = 'no ice', 'BASKET2 catalog note persisted to pos_check_items.notes';
  -- Manual line committed at its custom price with configured tax.
  man := (select value from jsonb_array_elements(r->'items') where value->>'product_id' is null);
  assert (man->>'unit_price_gross_cents')::int = 1500, 'BASKET2 manual custom price';
  assert (man->>'tax_rate_percent')::numeric = 20, 'BASKET2 manual tax from configured rate';
  -- Order note went to the CHECK note, not a line.
  chk_note := (select notes from public.pos_checks where id='fc000005-0000-0000-0000-000000000005');
  assert chk_note = 'rush please', 'BASKET2 order note stored in pos_checks.notes';
  assert r->>'check_note' = 'rush please', 'BASKET2 result echoes the check note';
  raise notice 'PASS BASKET2 catalog + manual + item note + order note committed together';
end $$;

-- ── BASKET3: catalog + manual rejected for STAFF → whole basket rolls back ────
do $$ begin
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff CANNOT post manual
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},
          {"kind":"manual","description":"Off-menu","quantity":1,"unit_price_gross_cents":900}]'::jsonb, 'bsk-staffman') $q$,
    '42501', 'BASKET3 staff manual line forbidden, catalog rolled back too');
  raise notice 'PASS BASKET3 manual forbidden for staff rolls back the whole basket';
end $$;

-- ── BASKET4: invalid 2nd catalog line rolls back a valid manual line ──────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"manual","description":"Ok line","quantity":1,"unit_price_gross_cents":900},
          {"kind":"catalog","product_id":"a2000003-0000-0000-0000-000000000003","quantity":1}]'::jsonb, 'bsk-badcat') $q$,
    'PT422', 'BASKET4 inactive catalog rolls back the valid manual line');
  raise notice 'PASS BASKET4 invalid catalog line rolls back the manual line';
end $$;

-- ── BASKET5: invalid manual line rolls back valid catalog lines ──────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- Manual tax rate belongs to hotel B → whole basket must roll back.
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},
          {"kind":"manual","description":"Bad tax","quantity":1,"unit_price_gross_cents":900,"tax_rate_id":"e100000b-0000-0000-0000-00000000000b"}]'::jsonb, 'bsk-badman') $q$,
    'PT403', 'BASKET5 cross-hotel manual tax rolls back the catalog line');
  raise notice 'PASS BASKET5 invalid manual line rolls back the catalog lines';
end $$;

-- ── BASKET6: over-long order note rolls back the whole basket ─────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    format($q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        %L::jsonb, 'bsk-longnote') $q$,
      '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"' || repeat('x', 501) || '"}]'),
    'PT422', 'BASKET6 over-long order note rejected, catalog rolled back');
  raise notice 'PASS BASKET6 over-long note rolls back the basket';
end $$;

-- ── BASKET7: manual tax computed from a same-hotel ACTIVE tax-rate id ─────────
do $$
declare r jsonb; man jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000006-0000-0000-0000-000000000006',
        '[{"kind":"manual","description":"Taxed manual","quantity":1,"unit_price_gross_cents":1200,"tax_rate_id":"e1000001-0000-0000-0000-000000000001"}]'::jsonb, 'bsk-mtax');
  man := r->'items'->0;
  assert (man->>'tax_rate_percent')::numeric = 20, 'BASKET7 manual tax rate resolved from the configured id';
  -- gross 1200 @ 20% → tax = 1200 - round(1200/1.2) = 200.
  assert (r->>'batch_tax_total_cents')::int = 200, 'BASKET7 manual line tax computed server-side';
  raise notice 'PASS BASKET7 manual tax from same-hotel active tax-rate id';
end $$;

-- ── BASKET8: cross-hotel manual tax rejected ─────────────────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"tax_rate_id":"e100000b-0000-0000-0000-00000000000b"}]'::jsonb, 'bsk-xtax') $q$,
    'PT403', 'BASKET8 cross-hotel manual tax rate');
  raise notice 'PASS BASKET8 cross-hotel manual tax rejected';
end $$;

-- ── BASKET9: inactive manual tax rejected ────────────────────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"tax_rate_id":"e1000002-0000-0000-0000-000000000002"}]'::jsonb, 'bsk-itax') $q$,
    'PT403', 'BASKET9 inactive manual tax rate');
  raise notice 'PASS BASKET9 inactive manual tax rejected';
end $$;

-- ── BASKET10: cross-hotel manual department / revenue code rejected ──────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"department_id":"d100000b-0000-0000-0000-00000000000b"}]'::jsonb, 'bsk-xdept') $q$,
    'PT403', 'BASKET10a cross-hotel manual department');
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"manual","description":"X","quantity":1,"unit_price_gross_cents":900,"revenue_code_id":"e100000b-0000-0000-0000-00000000000b"}]'::jsonb, 'bsk-xrc') $q$,
    'PT403', 'BASKET10b cross-hotel/invalid manual revenue code');
  raise notice 'PASS BASKET10 cross-hotel manual department + revenue code rejected';
end $$;

-- ── BASKET11: total overflow computed BEFORE any insert ──────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  -- 20000 * 100000 = 2e9 > 1e9 cap.
  perform pg_temp.b_expect_on('fc000007-0000-0000-0000-000000000007',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000007-0000-0000-0000-000000000007',
        '[{"kind":"catalog","product_id":"a2000006-0000-0000-0000-000000000006","quantity":100000}]'::jsonb, 'bsk-ovf') $q$,
    'PT422', 'BASKET11 amount overflow rejected before insert');
  raise notice 'PASS BASKET11 overflow rejected before any insert';
end $$;

-- ── BASKET12: housekeeping rejected for ANY basket (operational gate) ─────────
do $$ begin
  perform set_config('request.jwt.claim.sub','66666666-0000-0000-0000-000000000006', true); -- housekeeping
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb, 'bsk-house') $q$,
    '42501', 'BASKET12 housekeeping forbidden');
  raise notice 'PASS BASKET12 housekeeping rejected for the whole terminal';
end $$;

-- ── BASKET13: same basket + same key → replay original ids, insert once ──────
do $$
declare a jsonb; b jsonb; n_reg int; n_before int; n_after int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  select count(*) into n_before from public.pos_check_items where check_id='fc000002-0000-0000-0000-000000000002';
  a := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"same note"}]'::jsonb, 'bsk-idem1');
  b := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000002-0000-0000-0000-000000000002',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"same note"}]'::jsonb, 'bsk-idem1');
  select count(*) into n_after from public.pos_check_items where check_id='fc000002-0000-0000-0000-000000000002';
  assert (a->'created_item_ids') = (b->'created_item_ids'), 'BASKET13 replay returns the original ids';
  assert (b->>'idempotent_replay')::boolean, 'BASKET13 replay flagged';
  assert n_after = n_before + 1, 'BASKET13 the sale line inserted exactly once';
  select count(*) into n_reg from public.financial_txn_idempotency where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and operation_type='save_pos_basket' and idempotency_key='bsk-idem1';
  assert n_reg = 1, 'BASKET13 one registry row for the shared key';
  raise notice 'PASS BASKET13 same key + same basket → one insert, replay ids';
end $$;

-- ── BASKET14: same key + changed manual price → conflict ─────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000003-0000-0000-0000-000000000003',
        '[{"kind":"manual","description":"P","quantity":1,"unit_price_gross_cents":1000}]'::jsonb, 'bsk-price1');
  perform pg_temp.b_expect_on('fc000003-0000-0000-0000-000000000003',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000003-0000-0000-0000-000000000003',
        '[{"kind":"manual","description":"P","quantity":1,"unit_price_gross_cents":1200}]'::jsonb, 'bsk-price1') $q$,
    'PT409', 'BASKET14 changed manual price under same key conflicts');
  raise notice 'PASS BASKET14 same key + changed manual price → conflict';
end $$;

-- ── BASKET15: same key + changed note → conflict ─────────────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000004-0000-0000-0000-000000000004',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"first"}]'::jsonb, 'bsk-note1');
  perform pg_temp.b_expect_on('fc000004-0000-0000-0000-000000000004',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000004-0000-0000-0000-000000000004',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1},{"kind":"note","description":"second"}]'::jsonb, 'bsk-note1') $q$,
    'PT409', 'BASKET15 changed note under same key conflicts');
  raise notice 'PASS BASKET15 same key + changed note → conflict';
end $$;

-- ── BASKET16: failed basket does NOT consume the key; retry then succeeds ─────
do $$
declare n int; r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  begin
    perform public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc00000a-0000-0000-0000-00000000000a',
      '[{"kind":"catalog","product_id":"a2000003-0000-0000-0000-000000000003","quantity":1}]'::jsonb,'bsk-retry');
  exception when others then null; end;
  select count(*) into n from public.financial_txn_idempotency where operation_type='save_pos_basket' and idempotency_key='bsk-retry';
  assert n = 0, 'BASKET16 failed basket does not consume the key';
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc00000a-0000-0000-0000-00000000000a',
      '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'bsk-retry');
  assert (r->>'idempotent_replay')::boolean = false and jsonb_array_length(r->'created_item_ids') = 1, 'BASKET16 retry with same key succeeds';
  select count(*) into n from public.financial_txn_idempotency where operation_type='save_pos_basket' and idempotency_key='bsk-retry' and status='completed';
  assert n = 1, 'BASKET16 registry completed only after the successful insert';
  raise notice 'PASS BASKET16 registry completes only after success';
end $$;

-- ── BASKET17: existing item + new basket → batch vs full-check totals ────────
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  insert into public.pos_check_items (hotel_id, check_id, description, quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','fc000008-0000-0000-0000-000000000008','Seed', 1, 1000, 0, 1000);
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000008-0000-0000-0000-000000000008',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":2}]'::jsonb, 'bsk-totals');
  assert (r->>'batch_gross_total_cents')::int = 1200, 'BASKET17 batch = 600*2 only';
  assert (r->>'check_gross_total_cents')::int = 2200, 'BASKET17 full check = 1000 (existing) + 1200 (batch)';
  assert (r->>'gross_total_cents')::int = 2200, 'BASKET17 alias == full-check total';
  raise notice 'PASS BASKET17 batch vs full-check totals contract';
end $$;

-- ── BASKET18: replay AFTER the check is later settled → returns original ─────
do $$
declare a jsonb; b jsonb; n_before int; n_after int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  a := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000009-0000-0000-0000-000000000009',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'bsk-settle');
  select count(*) into n_before from public.pos_check_items where check_id='fc000009-0000-0000-0000-000000000009';
  update public.pos_checks set status='settled', settlement_method='cash', settled_at=now() where id='fc000009-0000-0000-0000-000000000009';
  b := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000009-0000-0000-0000-000000000009',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb,'bsk-settle');
  select count(*) into n_after from public.pos_check_items where check_id='fc000009-0000-0000-0000-000000000009';
  assert (b->>'idempotent_replay')::boolean, 'BASKET18 settled-then-retry replays (not pos_check_not_open)';
  assert (a->'created_item_ids') = (b->'created_item_ids'), 'BASKET18 original item ids returned';
  assert n_after = n_before, 'BASKET18 no additional items inserted';
  raise notice 'PASS BASKET18 replay independent of a later-settled check';
end $$;

-- ── BASKET19: manager allowed to post a manual line ──────────────────────────
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009', true); -- manager
  r := public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc00000c-0000-0000-0000-00000000000c',
        '[{"kind":"manual","description":"Manager comp","quantity":1,"unit_price_gross_cents":750}]'::jsonb,'bsk-mgr');
  assert jsonb_array_length(r->'created_item_ids') = 1 and (r->'items'->0->>'unit_price_gross_cents')::int = 750, 'BASKET19 manager manual line committed';
  raise notice 'PASS BASKET19 manager allowed to post manual lines';
end $$;

-- ── BASKET20: bad idempotency token rejected ─────────────────────────────────
do $$ begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform pg_temp.b_expect_on('fc000001-0000-0000-0000-000000000001',
    $q$ select public.save_pos_basket('aaaaaaaa-0000-0000-0000-00000000000a','fc000001-0000-0000-0000-000000000001',
        '[{"kind":"catalog","product_id":"a2000001-0000-0000-0000-000000000001","quantity":1}]'::jsonb, '   ') $q$,
    'PT400', 'BASKET20 blank idempotency token rejected');
  raise notice 'PASS BASKET20 invalid idempotency token rejected';
end $$;

\echo 'ALL POS-BASKET DO-BLOCK TESTS COMPLETED'
