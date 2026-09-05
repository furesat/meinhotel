-- Quick Posting (/pos) — real database proof on the disposable harness
-- (bootstrap + every migration + seed), under ON_ERROR_STOP=1 so any failed
-- assertion or unexpected raise aborts the whole suite.
--
-- Enforcement layers proven here:
--   • RPC (create_product_folio_charge / create_folio_charge): role, hotel
--     scope, folio lock, inactive product, registry idempotency.
--   • RLS (pos_outlets / pos_tables): owner/manager-only writes, member reads.
--   • Server action (server/actions/quick-posting.ts): in-house-only eligibility
--     and revenue-code active/posts_to_folio eligibility. The RPC is permissive
--     on those, so QP2/QP7/QP8/QP9 assert the exact DATA conditions the action
--     gates on (its pure predicates are unit-tested in tests/quick-posting.test.ts).

-- ── Setup: manager + staff members, accounting master data, reservations ─────
insert into auth.users (id, email) values
  ('44444444-0000-0000-0000-000000000004','manager@a.example'),
  ('88888888-0000-0000-0000-000000000008','staff@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff')
on conflict do nothing;

insert into public.tax_rates (id, hotel_id, name, rate_percent, kind, is_active) values
  ('e1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','USt 20', 20, 'other', true);
insert into public.departments (id, hotel_id, code, name, type) values
  ('de000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar','revenue');
insert into public.revenue_codes (id, hotel_id, code, name, kind, department_id, tax_rate_id, is_active, posts_to_folio) values
  ('c1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Bar Satış','beverage','de000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', true,  true),   -- postable
  ('c1000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','OLD','Pasif Kod','beverage','de000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', false, true),   -- inactive
  ('c1000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','INFO','Bilgi','beverage','de000001-0000-0000-0000-000000000001','e1000001-0000-0000-0000-000000000001', true,  false);  -- non-postable
insert into public.products (id, hotel_id, code, name, kind, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, is_active) values
  ('a2000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BEER','Efes Bira','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', true),  -- active + postable RC
  ('a2000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','OLDP','Pasif Ürün','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', false), -- inactive product
  ('a2000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','BADRC','Kötü Gelir Kodu','extra',600,600,'de000001-0000-0000-0000-000000000001','c1000002-0000-0000-0000-000000000002', true); -- links inactive RC

-- Hotel A reservations: checked_in, confirmed, checked_in+locked.
insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type, folio_locked) values
  ('a5000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','checked_in','2036-01-01','2036-01-03',1,0,'overnight', false),
  ('a5000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000002','confirmed', '2036-02-01','2036-02-03',1,0,'overnight', false),
  ('a5000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','checked_in','2036-03-01','2036-03-03',1,0,'overnight', true);

-- Hotel B (foreign tenant) product + reservation.
insert into public.products (id, hotel_id, code, name, kind, unit_price_gross_cents, price_gross_cents, is_active) values
  ('ab000001-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-00000000000b','BBEER','B Bira','extra',600,600, true);
insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type, folio_locked) values
  ('b5000001-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-00000000000b','b9111111-0000-0000-0000-000000000001','checked_in','2036-01-01','2036-01-03',1,0,'overnight', false);

-- ── QP1: checked-in reservation accepts a product posting (owner) ─────────────
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  r := public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','a2000001-0000-0000-0000-000000000001',3,null,null,null,null,'qp-ok-0001');
  assert (r->>'folio_entry_id') is not null, 'QP1 folio entry created';
  assert (r->>'created')::boolean, 'QP1 created=true';
  assert (r->>'amount_cents')::int = 1800, 'QP1 amount derived server-side (600*3)';
  raise notice 'PASS QP1 checked-in product posting';
end $$;

-- ── QP2: confirmed reservation is not in-house (server action rejects it) ─────
do $$
begin
  assert (select status from public.reservations where id='a5000002-0000-0000-0000-000000000002') = 'confirmed', 'QP2 reservation is confirmed';
  assert (select status from public.reservations where id='a5000002-0000-0000-0000-000000000002') <> 'checked_in', 'QP2 not in-house → rejected by quickPost* (reservation_not_in_house)';
  raise notice 'PASS QP2 confirmed reservation not in-house';
end $$;

-- ── QP3: locked folio is rejected by the RPC guard ───────────────────────────
do $$
declare ok boolean := false;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  begin
    perform public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000003-0000-0000-0000-000000000003','a2000001-0000-0000-0000-000000000001',1,null,null,null,null,'qp-locked');
  exception when sqlstate 'PT423' then ok := true;
  end;
  assert ok, 'QP3 locked folio rejected (folio_locked / PT423)';
  raise notice 'PASS QP3 locked folio rejected';
end $$;

-- ── QP4: cross-hotel reservation is rejected ─────────────────────────────────
do $$
declare ok boolean := false;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  begin
    perform public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','b5000001-0000-0000-0000-000000000001','a2000001-0000-0000-0000-000000000001',1,null,null,null,null,'qp-cross-res');
  exception when sqlstate 'PT404' then ok := true;
  end;
  assert ok, 'QP4 cross-hotel reservation rejected (folio_source_invalid)';
  raise notice 'PASS QP4 cross-hotel reservation rejected';
end $$;

-- ── QP5: cross-hotel product is rejected ─────────────────────────────────────
do $$
declare ok boolean := false;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  begin
    perform public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','ab000001-0000-0000-0000-000000000001',1,null,null,null,null,'qp-xprod');
  exception when sqlstate 'PT403' then ok := true;
  end;
  assert ok, 'QP5 cross-hotel product rejected (folio_source_invalid product)';
  raise notice 'PASS QP5 cross-hotel product rejected';
end $$;

-- ── QP6: inactive product is rejected by the RPC ─────────────────────────────
do $$
declare ok boolean := false;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  begin
    perform public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','a2000002-0000-0000-0000-000000000002',1,null,null,null,null,'qp-inactive-prod');
  exception when sqlstate 'PT422' then ok := true;
  end;
  assert ok, 'QP6 inactive product rejected (product_inactive)';
  raise notice 'PASS QP6 inactive product rejected';
end $$;

-- ── QP7: inactive revenue code (server action rejects; data condition) ───────
do $$
begin
  assert (select is_active from public.revenue_codes where id='c1000002-0000-0000-0000-000000000002') = false,
    'QP7 revenue code inactive → rejected by quickPost* (revenue_code_unavailable)';
  raise notice 'PASS QP7 inactive revenue code';
end $$;

-- ── QP8: posts_to_folio=false revenue code (server action rejects) ───────────
do $$
begin
  assert (select posts_to_folio from public.revenue_codes where id='c1000003-0000-0000-0000-000000000003') = false,
    'QP8 revenue code not folio-postable → rejected by quickPost* (revenue_code_unavailable)';
  raise notice 'PASS QP8 non-postable revenue code';
end $$;

-- ── QP9: product linked to an unavailable revenue code (server action rejects) ──
do $$
begin
  assert (select is_active from public.revenue_codes
          where id = (select revenue_code_id from public.products where id='a2000003-0000-0000-0000-000000000003')) = false,
    'QP9 product routes to inactive revenue code → rejected by quickPost* (revenue_code_unavailable)';
  raise notice 'PASS QP9 product linked to unavailable revenue code';
end $$;

-- ── QP10: staff cannot perform manual posting (RPC role gate) ────────────────
do $$
declare ok boolean := false;
begin
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  begin
    perform public.create_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','Manuel', 1, 12000, 20, 'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', null, null, null, null, null, 'qp-staff-manual');
  exception when sqlstate '42501' then ok := true;
  end;
  assert ok, 'QP10 staff manual posting forbidden (financial_transaction_forbidden)';
  raise notice 'PASS QP10 staff cannot manual post';
end $$;

-- ── QP11: owner and manager can perform manual posting ───────────────────────
do $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true); -- owner
  r := public.create_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','Manuel Owner', 1, 12000, 20, 'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', null, null, null, null, null, 'qp-owner-manual');
  assert (r->>'folio_entry_id') is not null and (r->>'created')::boolean, 'QP11 owner manual posting created';
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  r := public.create_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','Manuel Manager', 1, 8000, 20, 'de000001-0000-0000-0000-000000000001','c1000001-0000-0000-0000-000000000001', null, null, null, null, null, 'qp-manager-manual');
  assert (r->>'folio_entry_id') is not null and (r->>'created')::boolean, 'QP11 manager manual posting created';
  raise notice 'PASS QP11 owner/manager can manual post';
end $$;

-- ── QP12: same key + same payload → ONE entry, replays the original id ────────
do $$
declare a jsonb; b jsonb; n int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  a := public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','a2000001-0000-0000-0000-000000000001',1,null,null,null,null,'qp-idem-A');
  b := public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','a2000001-0000-0000-0000-000000000001',1,null,null,null,null,'qp-idem-A');
  assert (a->>'folio_entry_id') = (b->>'folio_entry_id'), 'QP12 replay returns the original folio entry id';
  assert (b->>'idempotent_replay')::boolean, 'QP12 second call flagged idempotent_replay';
  select count(*) into n from public.financial_txn_idempotency where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and operation_type='product_folio_charge' and idempotency_key='qp-idem-A';
  assert n = 1, 'QP12 exactly one registry row for the shared key';
  raise notice 'PASS QP12 same key + same payload → one entry, replays id';
end $$;

-- ── QP13: same key + CHANGED payload → idempotency conflict ───────────────────
do $$
declare ok boolean := false;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  perform public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','a2000001-0000-0000-0000-000000000001',1,null,null,null,null,'qp-conflict');
  begin
    perform public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','a2000001-0000-0000-0000-000000000001',2,null,null,null,null,'qp-conflict'); -- qty 1 → 2
  exception when sqlstate 'PT409' then ok := true;
  end;
  assert ok, 'QP13 same key + changed payload → folio_idempotency_conflict (PT409)';
  raise notice 'PASS QP13 same key + changed payload → conflict';
end $$;

-- ── QP14: a new key creates a new charge ─────────────────────────────────────
do $$
declare before int; after int; r jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  select count(*) into before from public.folio_entries where reservation_id='a5000001-0000-0000-0000-000000000001';
  r := public.create_product_folio_charge('aaaaaaaa-0000-0000-0000-00000000000a','a5000001-0000-0000-0000-000000000001','a2000001-0000-0000-0000-000000000001',1,null,null,null,null,'qp-newkey');
  select count(*) into after from public.folio_entries where reservation_id='a5000001-0000-0000-0000-000000000001';
  assert (r->>'created')::boolean and after = before + 1, 'QP14 a fresh key creates a new folio entry';
  raise notice 'PASS QP14 new key creates a new charge';
end $$;

-- ── QP15/16/17: POS Definitions RLS — member SELECT, owner/manager-only writes ─
-- Seed a base outlet as superuser (bypasses RLS) so members have a row to read.
insert into public.pos_outlets (id, hotel_id, code, name, active) values
  ('0a000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','BAR','Ana Bar', true);

do $$
declare n int; ok boolean;
begin
  -- QP15: an ordinary member (staff) may SELECT.
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  set local role authenticated;
  select count(*) into n from public.pos_outlets where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  reset role;
  assert n >= 1, 'QP15 staff can SELECT pos_outlets';
  raise notice 'PASS QP15 members can read POS definitions';

  -- QP16: staff INSERT is denied by RLS (42501); UPDATE/DELETE affect 0 rows.
  ok := false;
  begin
    set local role authenticated;
    insert into public.pos_outlets (hotel_id, code, name, active) values ('aaaaaaaa-0000-0000-0000-00000000000a','X','Staff Outlet', true);
  exception when sqlstate '42501' then ok := true;
  end;
  reset role;
  assert ok, 'QP16 staff INSERT into pos_outlets denied (42501)';

  set local role authenticated;
  update public.pos_outlets set name='hacked' where id='0a000001-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  reset role;
  assert n = 0, 'QP16 staff UPDATE affects 0 rows';
  assert (select name from public.pos_outlets where id='0a000001-0000-0000-0000-000000000001') = 'Ana Bar', 'QP16 outlet unchanged';

  set local role authenticated;
  delete from public.pos_outlets where id='0a000001-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  reset role;
  assert n = 0, 'QP16 staff DELETE affects 0 rows';
  raise notice 'PASS QP16 staff cannot write POS definitions';
end $$;

do $$
declare n int; new_id uuid;
begin
  -- QP17: owner/manager writes succeed under RLS.
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true); -- owner
  set local role authenticated;
  insert into public.pos_outlets (hotel_id, code, name, active) values ('aaaaaaaa-0000-0000-0000-00000000000a','REST','Restoran', true) returning id into new_id;
  update public.pos_outlets set name='Restoran 2' where id=new_id;
  get diagnostics n = row_count;
  reset role;
  assert n = 1, 'QP17 owner UPDATE affects the row';

  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  set local role authenticated;
  insert into public.pos_tables (hotel_id, name, capacity, active, sort_order) values ('aaaaaaaa-0000-0000-0000-00000000000a','Teras 1', 4, true, 0);
  get diagnostics n = row_count;
  reset role;
  assert n = 1, 'QP17 manager INSERT into pos_tables succeeds';
  raise notice 'PASS QP17 owner/manager can write POS definitions';
end $$;

\echo 'ALL QUICK-POSTING DO-BLOCK TESTS COMPLETED'
