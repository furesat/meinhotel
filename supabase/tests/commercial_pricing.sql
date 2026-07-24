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

-- A price code so approved/active contracts can satisfy the rate-plan requirement.
insert into public.rate_plans (id, hotel_id, name, code) values
  ('a7000000-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-00000000000a','Acme Plan','ACMEP')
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
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, contract_rate_plan_id, status, stay_start, stay_end)
  values ('c7000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','ACME26','Acme 2026','a7000000-0000-0000-0000-000000000000','active','2026-01-01','2026-12-31');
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

-- ── CP7: internal, non-forgeable, append-only audit ──────────────────────────
do $$
declare direct_insert_denied boolean := false; direct_exec_denied boolean := false;
        v_user uuid; affected boolean; v_cnt int;
        bad_entity boolean := false; cross_entity boolean := false; bad_res boolean := false;
begin
  -- (a) Direct member INSERT into the audit table is denied (no insert policy).
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  begin
    insert into public.commercial_pricing_audit (hotel_id, entity_type, action) values
      ('aaaaaaaa-0000-0000-0000-00000000000a','agency_contract','forge');
  exception when insufficient_privilege then direct_insert_denied := true; end;
  -- (b) Direct EXECUTE of the internal writer is denied for authenticated users.
  begin
    perform public.record_commercial_pricing_audit('aaaaaaaa-0000-0000-0000-00000000000a','agency_contract',
      'c7000001-0000-0000-0000-000000000001',null,'x',null,null,null,null,'x',null);
  exception when insufficient_privilege then direct_exec_denied := true; end;
  reset role;
  assert direct_insert_denied, 'CP7a direct member audit insert denied';
  assert direct_exec_denied, 'CP7b direct EXECUTE of internal writer denied';

  -- (c) A trusted mutation (approve) writes ONE audit row stamped with the caller.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','ok');
  reset role;
  select count(*) into v_cnt from public.commercial_pricing_audit
    where entity_id='c7000001-0000-0000-0000-000000000001' and action='approve';
  select user_id into v_user from public.commercial_pricing_audit
    where entity_id='c7000001-0000-0000-0000-000000000001' and action='approve' limit 1;
  assert v_cnt = 1, 'CP7c trusted mutation wrote an audit row';
  assert v_user = '44444444-0000-0000-0000-000000000004', 'CP7c audit user_id is the caller (server-stamped)';
  assert (select status from public.agency_contracts where id='c7000001-0000-0000-0000-000000000001') = 'approved', 'CP7c contract approved';

  -- (d) Append-only: update/delete are filtered to zero rows.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  update public.commercial_pricing_audit set reason='tamper' where action='approve';
  get diagnostics affected = row_count; assert not affected, 'CP7d audit cannot be updated';
  delete from public.commercial_pricing_audit where action='approve';
  get diagnostics affected = row_count; assert not affected, 'CP7d audit cannot be deleted';
  reset role;

  -- (e) The internal writer validates entity/reservation belong to the hotel.
  --     Run as service_role (has EXECUTE) with a manager identity so the role
  --     gate passes and the entity validation is what we exercise.
  set local role service_role;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  begin -- forged entity id (not in hotel)
    perform public.record_commercial_pricing_audit('aaaaaaaa-0000-0000-0000-00000000000a','agency_contract',
      'dddddddd-0000-0000-0000-0000000000dd',null,'x',null,null,null,null,'x',null);
  exception when check_violation then bad_entity := true; end;
  begin -- foreign-hotel entity (Hotel B agency referenced from Hotel A)
    perform public.record_commercial_pricing_audit('aaaaaaaa-0000-0000-0000-00000000000a','agency',
      'b6000001-0000-0000-0000-000000000001',null,'x',null,null,null,null,'x',null);
  exception when check_violation then cross_entity := true; end;
  begin -- forged reservation id
    perform public.record_commercial_pricing_audit('aaaaaaaa-0000-0000-0000-00000000000a','agency_contract',
      'c7000001-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-0000000000d2','x',null,null,null,null,'x',null);
  exception when check_violation then bad_res := true; end;
  reset role;
  assert bad_entity, 'CP7e forged entity id denied';
  assert cross_entity, 'CP7e foreign-hotel entity denied';
  assert bad_res, 'CP7e forged reservation id denied';
  raise notice 'PASS CP7 internal non-forgeable append-only audit';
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

-- ── CP13: approved/active contracts require a price code (review item 3) ──────
do $$
declare approved_no_plan boolean := false; active_no_plan boolean := false;
begin
  -- draft without a rate plan is allowed
  insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
  values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','DRAFTNP','Draft No Plan','draft','2026-01-01','2026-12-31');
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','APPRNP','Approved No Plan','approved','2026-01-01','2026-12-31');
  exception when check_violation then approved_no_plan := true; end;
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','ACTNP','Active No Plan','active','2026-01-01','2026-12-31');
  exception when check_violation then active_no_plan := true; end;
  -- active WITH a same-hotel rate plan is allowed
  insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, contract_rate_plan_id, status, stay_start, stay_end)
  values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','ACTOK','Active OK','a7000000-0000-0000-0000-000000000000','active','2026-01-01','2026-12-31');
  assert approved_no_plan and active_no_plan, 'CP13 approved/active without a rate plan rejected';
  raise notice 'PASS CP13 approved/active contracts require a price code';
end $$;

-- ── CP14: agency profile default contract must belong to the profile agency ──
do $$
declare wrong_agency boolean := false;
begin
  insert into public.agencies (id, hotel_id, code, name, type) values
    ('a6000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','ACME2','Acme Two Agency','agency') on conflict do nothing;
  begin -- profile for agency #2 selecting agency #1's contract → rejected
    insert into public.agency_commercial_profiles (agency_id, hotel_id, default_contract_id)
    values ('a6000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001');
  exception when check_violation then wrong_agency := true; end;
  assert wrong_agency, 'CP14 default contract of a different agency is rejected';
  -- profile for agency #1 selecting its OWN contract → allowed
  insert into public.agency_commercial_profiles (agency_id, hotel_id, default_contract_id)
  values ('a6000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001');
  raise notice 'PASS CP14 agency profile default-contract agency match';
end $$;

-- ── CP15: authorized zero-price configuration (review item 5) ─────────────────
do $$
declare zero_no_approval boolean := false; allow_no_meta boolean := false; v_by uuid;
begin
  begin -- an actual 0 amount without allow_zero_price is rejected
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0);
  exception when check_violation then zero_no_approval := true; end;
  begin -- allow_zero_price without full approval metadata is rejected
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents, allow_zero_price)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0, true);
  exception when check_violation then allow_no_meta := true; end;
  -- allow_zero_price with full approval metadata + a real 0 is allowed
  insert into public.contract_rate_periods (id, hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents,
    allow_zero_price, zero_price_reason, zero_price_approved_by, zero_price_approved_at)
  values ('c2000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0,
    true, 'complimentary night', '44444444-0000-0000-0000-000000000004', now());
  -- turning allow_zero off clears stale approval metadata deterministically
  update public.contract_rate_periods set allow_zero_price = false, double_cents = 10000 where id='c2000001-0000-0000-0000-000000000001';
  select zero_price_approved_by into v_by from public.contract_rate_periods where id='c2000001-0000-0000-0000-000000000001';
  assert zero_no_approval, 'CP15 zero amount without approval rejected';
  assert allow_no_meta, 'CP15 allow_zero_price without metadata rejected';
  assert v_by is null, 'CP15 stale approval metadata cleared when allow_zero_price is off';
  raise notice 'PASS CP15 authorized zero-price configuration';
end $$;

-- ── CP16: age_bands hardened + seed_rate_demo_data not member-executable ──────
do $$
declare staff_ab boolean := false; seed_denied boolean := false;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  begin
    insert into public.age_bands (hotel_id, name, min_age, max_age, guest_type) values
      ('aaaaaaaa-0000-0000-0000-00000000000a','Staff Band',0,2,'infant');
  exception when insufficient_privilege then staff_ab := true; end;
  reset role;
  assert staff_ab, 'CP16 staff cannot write age_bands';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  begin
    perform public.seed_rate_demo_data('aaaaaaaa-0000-0000-0000-00000000000a');
  exception when insufficient_privilege then seed_denied := true; end;
  reset role;
  assert seed_denied, 'CP16 seed_rate_demo_data is not executable by authenticated members';
  raise notice 'PASS CP16 age_bands hardened + seed RPC locked down';
end $$;

-- ── CP17: atomic reservation invoice — all-or-nothing (review item 7) ─────────
do $$
declare v_res uuid := 'a5000901-0000-0000-0000-000000000901'; rolled_back boolean := false; staff_denied boolean := false; v_id uuid; v_items int;
begin
  insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (v_res,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','confirmed','2036-05-01','2036-05-03',2,0,'overnight')
  on conflict do nothing;

  -- staff cannot create an invoice via the RPC
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
      '{"currency":"EUR"}'::jsonb, '[{"description":"x","kind":"accommodation","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10,"line_gross_cents":1000}]'::jsonb);
  exception when insufficient_privilege then staff_denied := true; end;
  reset role;
  assert staff_denied, 'CP17 staff cannot create an invoice';

  -- a bad item (invalid kind) rolls back the WHOLE transaction — no header, no items
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
      '{"currency":"EUR"}'::jsonb,
      '[{"description":"good","kind":"accommodation","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10,"line_gross_cents":1000},
        {"description":"bad","kind":"BOGUS","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10,"line_gross_cents":1000}]'::jsonb);
  exception when check_violation then rolled_back := true; end;
  reset role;
  assert rolled_back, 'CP17 invalid item raised';
  assert (select count(*) from public.invoices where reservation_id = v_res) = 0, 'CP17 no invoice header remains after rollback';
  assert (select count(*) from public.invoice_items i join public.invoices inv on inv.id=i.invoice_id where inv.reservation_id = v_res) = 0, 'CP17 no items remain after rollback';

  -- happy path: header + items committed atomically
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  v_id := public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
    '{"currency":"EUR"}'::jsonb, '[{"description":"night","kind":"accommodation","quantity":2,"unit_price_gross_cents":10000,"tax_rate_percent":10,"line_gross_cents":20000}]'::jsonb);
  reset role;
  select count(*) into v_items from public.invoice_items where invoice_id = v_id;
  assert v_items = 1, 'CP17 happy path committed one item';
  raise notice 'PASS CP17 atomic reservation invoice (rollback + permission + happy path)';
end $$;

do $$ begin raise notice 'ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED'; end $$;
