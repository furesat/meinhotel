-- Commercial pricing core — real database proof on the disposable harness
-- (bootstrap + every migration + seed), under ON_ERROR_STOP=1 so any failed
-- assertion aborts the whole suite.
--
-- Proves, against a REAL PostgreSQL instance, what source-text and pure-unit
-- tests cannot: clean install, same-hotel composite FK enforcement on every
-- commercial relationship, role-aware fail-closed RLS on the NEW and the
-- EXISTING rate tables, tenant isolation, the one-default-per-agency partial
-- unique, contract/period check constraints, trusted append-only audit (no
-- direct writes, no forged user_id, no update/delete), and the scope trigger.
--
-- The legacy multi-plan backfill is proven by a REAL pre-migration upgrade
-- harness in tests/commercial-pricing-db.test.ts (not by copying SQL here).

-- ── Setup: manager + staff members in Hotel A; an agency in A and one in B ────
insert into auth.users (id, email) values
  ('44444444-0000-0000-0000-000000000004','manager@a.example'),
  ('88888888-0000-0000-0000-000000000008','staff@a.example'),
  ('99999999-0000-0000-0000-000000000009','front@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','99999999-0000-0000-0000-000000000009','front_office')
on conflict do nothing;

insert into public.agencies (id, hotel_id, code, name, type) values
  ('a6000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','ACME','Acme Travel','agency'),
  ('b6000001-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-00000000000b','BFOR','B Foreign Agency','agency')
on conflict do nothing;

-- ── CP1: clean install — tables/columns exist, duplicates absent ──────────────
do $$
begin
  perform 'public.rate_plan_groups'::regclass;
  perform 'public.rate_plan_agencies'::regclass;
  perform 'public.agency_commercial_profiles'::regclass;
  perform 'public.agency_contracts'::regclass;
  perform 'public.agency_contract_scopes'::regclass;
  perform 'public.contract_rate_periods'::regclass;
  perform 'public.contract_child_price_rules'::regclass;
  perform 'public.commercial_pricing_audit'::regclass;
  assert (select count(*) from information_schema.columns
          where table_name='rate_plans' and column_name in ('refundable','default_board_type_id','default_rate_type_id')) = 0,
    'CP1 no duplicate commercial columns on rate_plans';
  assert (select count(*) from information_schema.columns
          where table_name='rate_plans' and column_name in ('is_refundable','board_type_id','rate_type_id')) = 3,
    'CP1 canonical refundable/board/rate columns are the ones reused';
  raise notice 'PASS CP1 clean install: tables present, no duplicate columns';
end $$;

-- ── CP2: same-hotel composite FK blocks a cross-tenant contract ───────────────
do $$
declare blocked boolean := false;
begin
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','b6000001-0000-0000-0000-000000000001','X','X','2026-01-01','2026-12-31');
  exception when foreign_key_violation then blocked := true;
  end;
  assert blocked, 'CP2 cross-tenant agency reference blocked by composite FK';
  raise notice 'PASS CP2 cross-tenant contract rejected';
end $$;

-- ── CP3: role-aware RLS on NEW tables — manager writes, staff denied ──────────
do $$
declare denied boolean := false;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
  values ('c7000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','ACME26','Acme 2026','active','2026-01-01','2026-12-31');
  reset role;
  assert (select count(*) from public.agency_contracts where id='c7000001-0000-0000-0000-000000000001') = 1, 'CP3 manager inserted a contract';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','STAFFX','Staff X','2026-01-01','2026-12-31');
  exception when insufficient_privilege or check_violation then denied := true;
  end;
  reset role;
  assert denied, 'CP3 staff cannot write a contract (fail-closed RLS)';
  raise notice 'PASS CP3 role-aware contract RLS';
end $$;

-- ── CP4: tenant isolation — Hotel B owner cannot see Hotel A contract ─────────
do $$
declare visible int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','22222222-0000-0000-0000-000000000002', true); -- Hotel B owner
  select count(*) into visible from public.agency_contracts where id='c7000001-0000-0000-0000-000000000001';
  reset role;
  assert visible = 0, 'CP4 foreign tenant cannot see Hotel A contract';
  raise notice 'PASS CP4 tenant isolation on contracts';
end $$;

-- ── CP5: one active default price code per agency (partial unique) ────────────
do $$
declare dup boolean := false;
begin
  insert into public.rate_plans (id, hotel_id, name, code) values
    ('a7000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','Acme Two','ACME2'),
    ('a7000003-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','Acme Three','ACME3')
  on conflict do nothing;
  insert into public.rate_plan_agencies (hotel_id, rate_plan_id, agency_id, is_default, priority, active) values
    ('aaaaaaaa-0000-0000-0000-00000000000a','a7000002-0000-0000-0000-000000000002','a6000001-0000-0000-0000-000000000001', true, 50, true);
  begin
    insert into public.rate_plan_agencies (hotel_id, rate_plan_id, agency_id, is_default, priority, active) values
      ('aaaaaaaa-0000-0000-0000-00000000000a','a7000003-0000-0000-0000-000000000003','a6000001-0000-0000-0000-000000000001', true, 50, true);
  exception when unique_violation then dup := true;
  end;
  assert dup, 'CP5 second active default for the same agency rejected';
  raise notice 'PASS CP5 one-default-per-agency partial unique';
end $$;

-- ── CP6: contract check constraints reject bad status / stay range ────────────
do $$
declare bad_status boolean := false; bad_range boolean := false;
begin
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','BADS','Bad Status','nonsense','2026-01-01','2026-12-31');
  exception when check_violation then bad_status := true; end;
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','BADR','Bad Range','2026-12-31','2026-01-01');
  exception when check_violation then bad_range := true; end;
  assert bad_status and bad_range, 'CP6 invalid status + inverted stay range rejected';
  raise notice 'PASS CP6 contract check constraints';
end $$;

-- ── CP7: trusted append-only audit — no direct write, no forged id, no mutate ─
do $$
declare direct_denied boolean := false; v_id uuid; v_user uuid; affected boolean; cross_denied boolean := false;
begin
  -- Direct member INSERT is denied (no insert policy on the table).
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  begin
    insert into public.commercial_pricing_audit (hotel_id, entity_type, action) values
      ('aaaaaaaa-0000-0000-0000-00000000000a','contract','forge');
  exception when insufficient_privilege then direct_denied := true; end;
  assert direct_denied, 'CP7 direct member audit insert denied';

  -- The trusted function stamps user_id = auth.uid() (forgery impossible).
  v_id := public.record_commercial_pricing_audit(
    'aaaaaaaa-0000-0000-0000-00000000000a','contract','c7000001-0000-0000-0000-000000000001',null,
    'create', null, null, null, null, 'made via function', null);
  reset role;
  select user_id into v_user from public.commercial_pricing_audit where id = v_id;
  assert v_user = '44444444-0000-0000-0000-000000000004', 'CP7 audit user_id is the caller (server-stamped)';

  -- Update/delete are denied (append-only): RLS filters them to zero rows.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  update public.commercial_pricing_audit set reason='tamper' where id = v_id;
  get diagnostics affected = row_count; assert not affected, 'CP7 audit cannot be updated';
  delete from public.commercial_pricing_audit where id = v_id;
  get diagnostics affected = row_count; assert not affected, 'CP7 audit cannot be deleted';
  reset role;

  -- A non-member of the hotel cannot write an audit row for it.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','22222222-0000-0000-0000-000000000002', true); -- Hotel B owner
  begin
    perform public.record_commercial_pricing_audit('aaaaaaaa-0000-0000-0000-00000000000a','contract',null,null,'x',null,null,null,null,'x',null);
  exception when insufficient_privilege then cross_denied := true; end;
  reset role;
  assert cross_denied, 'CP7 cross-hotel audit write denied';
  raise notice 'PASS CP7 trusted append-only audit (no direct write/forge/mutate/cross-hotel)';
end $$;

-- ── CP8: contract rate period cents — nullable=missing, negative rejected ─────
do $$
declare neg boolean := false; v_single integer;
begin
  insert into public.contract_rate_periods (id, hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents)
  values ('c1000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 12000);
  select single_cents into v_single from public.contract_rate_periods where id='c1000001-0000-0000-0000-000000000001';
  assert v_single is null, 'CP8 unconfigured occupancy price is NULL (missing), not zero';
  assert (select approval_status from public.contract_rate_periods where id='c1000001-0000-0000-0000-000000000001') = 'draft',
    'CP8 period defaults to draft (not auto-selectable)';
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', -100);
  exception when check_violation then neg := true; end;
  assert neg, 'CP8 negative period cents rejected';
  raise notice 'PASS CP8 period nullable-missing + draft default + non-negative';
end $$;

-- ── CP9: EXISTING rate tables are owner/manager-write (review item 4) ─────────
do $$
declare staff_denied boolean := false;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  begin
    insert into public.rate_plans (hotel_id, name, code) values ('aaaaaaaa-0000-0000-0000-00000000000a','Staff Plan','SPLAN');
  exception when insufficient_privilege then staff_denied := true; end;
  reset role;
  assert staff_denied, 'CP9 staff cannot insert rate_plans (broad member-write removed)';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true); -- owner
  insert into public.tax_rules (hotel_id, name, tax_type, value) values ('aaaaaaaa-0000-0000-0000-00000000000a','VAT','PERCENTAGE',10);
  reset role;
  assert (select count(*) from public.tax_rules where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and name='VAT') = 1,
    'CP9 owner can still write rate tables';
  raise notice 'PASS CP9 existing rate tables hardened to owner/manager writes';
end $$;

-- ── CP10: scope trigger validates ref column, type and same-hotel ─────────────
do $$
declare bad_nat boolean := false; bad_market boolean := false; cross_h boolean := false; ok_nat boolean := false; ok_market boolean := false;
begin
  -- nationality requires ref_text, forbids ref_id
  begin
    insert into public.agency_contract_scopes (hotel_id, contract_id, scope_type, ref_id)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','nationality','a6000001-0000-0000-0000-000000000001');
  exception when check_violation then bad_nat := true; end;
  assert bad_nat, 'CP10 nationality scope with ref_id rejected';

  insert into public.agency_contract_scopes (hotel_id, contract_id, scope_type, ref_text)
  values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','nationality','DE');
  ok_nat := true;

  -- id scope with missing ref_id rejected
  begin
    insert into public.agency_contract_scopes (hotel_id, contract_id, scope_type, ref_text)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','room_type','oops');
  exception when check_violation then bad_market := true; end;
  assert bad_market, 'CP10 id scope with ref_text and no ref_id rejected';

  -- cross-hotel ref rejected (Hotel B agency referenced from Hotel A scope)
  begin
    insert into public.agency_contract_scopes (hotel_id, contract_id, scope_type, ref_id)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','agency','b6000001-0000-0000-0000-000000000001');
  exception when check_violation then cross_h := true; end;
  assert cross_h, 'CP10 cross-hotel scope ref rejected';

  -- valid same-hotel agency ref accepted
  insert into public.agency_contract_scopes (hotel_id, contract_id, scope_type, ref_id)
  values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','agency','a6000001-0000-0000-0000-000000000001');
  ok_market := true;

  assert ok_nat and ok_market, 'CP10 valid scopes accepted';
  raise notice 'PASS CP10 scope trigger (ref column/type/same-hotel)';
end $$;

-- ── CP11: composite FK on contract_rate_periods blocks cross-tenant room type ─
do $$
declare blocked boolean := false;
begin
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','b1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30');
  exception when foreign_key_violation then blocked := true; end;
  assert blocked, 'CP11 cross-tenant room_type on a period is blocked';
  raise notice 'PASS CP11 period composite FK cross-tenant rejection';
end $$;

-- ── CP12: front_office READS commercial config but cannot WRITE it ────────────
do $$
declare visible int; write_denied boolean := false;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009', true); -- front_office
  select count(*) into visible from public.agency_contracts where id='c7000001-0000-0000-0000-000000000001';
  assert visible = 1, 'CP12 front_office can read commercial config';
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','FOX','Front X','2026-01-01','2026-12-31');
  exception when insufficient_privilege then write_denied := true; end;
  reset role;
  assert write_denied, 'CP12 front_office cannot author a contract';
  raise notice 'PASS CP12 front_office reads but cannot write commercial config';
end $$;

do $$ begin raise notice 'ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED'; end $$;
