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
  ('99999999-0000-0000-0000-000000000009','front@a.example'),
  ('77777777-0000-0000-0000-000000000007','acct@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','99999999-0000-0000-0000-000000000009','front_office'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','77777777-0000-0000-0000-000000000007','accounting')
on conflict do nothing;

insert into public.agencies (id, hotel_id, code, name, type) values
  ('a6000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','ACME','Acme Travel','agency'),
  ('b6000001-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-00000000000b','BFOR','B Foreign Agency','agency')
on conflict do nothing;

-- A price code so approved/active contracts can satisfy the rate-plan requirement.
insert into public.rate_plans (id, hotel_id, name, code) values
  ('a7000000-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-00000000000a','Acme Plan','ACMEP')
on conflict do nothing;

-- A Hotel B reservation for the cross-tenant invoice-RPC assertion.
insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
values ('b5000901-0000-0000-0000-000000000902','bbbbbbbb-0000-0000-0000-00000000000b','b9111111-0000-0000-0000-000000000001','confirmed','2036-05-01','2036-05-03',1,0,'overnight')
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
  -- inserted as draft so CP7 can drive the canonical draft → approved transition
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, contract_rate_plan_id, status, stay_start, stay_end)
  values ('c7000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','ACME26','Acme 2026','a7000000-0000-0000-0000-000000000000','draft','2026-01-01','2026-12-31');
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

  -- (c) A trusted mutation (approve) writes EXACTLY ONE audit row stamped with
  --     the caller; the status-transition trigger is the single audit author.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','ok');
  reset role;
  select count(*) into v_cnt from public.commercial_pricing_audit
    where entity_id='c7000001-0000-0000-0000-000000000001' and action='status_change';
  select user_id into v_user from public.commercial_pricing_audit
    where entity_id='c7000001-0000-0000-0000-000000000001' and action='status_change' limit 1;
  assert v_cnt = 1, 'CP7c trusted mutation wrote exactly one audit row';
  assert v_user = '44444444-0000-0000-0000-000000000004', 'CP7c audit user_id is the caller (server-stamped)';
  assert (select status from public.agency_contracts where id='c7000001-0000-0000-0000-000000000001') = 'approved', 'CP7c contract approved';

  -- (d) Append-only: update/delete are filtered to zero rows.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  update public.commercial_pricing_audit set reason='tamper' where action='status_change';
  get diagnostics affected = row_count; assert not affected, 'CP7d audit cannot be updated';
  delete from public.commercial_pricing_audit where action='status_change';
  get diagnostics affected = row_count; assert not affected, 'CP7d audit cannot be deleted';
  reset role;

  -- (e) The internal writer validates entity/reservation belong to the hotel.
  --     It is wrapper-only (NO role holds EXECUTE, service_role included), so we
  --     exercise its validation as the function OWNER with a manager identity.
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

-- ── CP15: server-stamped zero-price approval (review round 4, item 3) ─────────
do $$
declare zero_no_approval boolean := false; no_reason boolean := false;
        staff_denied boolean := false; fo_denied boolean := false; acc_denied boolean := false;
        v_by uuid; v_at timestamptz; v_reason text;
begin
  -- an actual 0 amount without allow_zero_price is rejected (any actor)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0);
  exception when check_violation then zero_no_approval := true; end;
  -- approving without a reason is rejected
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents, allow_zero_price)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0, true);
  exception when check_violation then no_reason := true; end;
  reset role;
  assert zero_no_approval, 'CP15 zero amount without approval rejected';
  assert no_reason, 'CP15 approval without a reason rejected';

  -- staff / front_office / accounting may NOT approve a zero price
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents, allow_zero_price, zero_price_reason)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0, true, 'x');
  exception when insufficient_privilege then staff_denied := true; end;
  perform set_config('request.jwt.claim.sub','99999999-0000-0000-0000-000000000009', true); -- front_office
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents, allow_zero_price, zero_price_reason)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0, true, 'x');
  exception when insufficient_privilege then fo_denied := true; end;
  perform set_config('request.jwt.claim.sub','77777777-0000-0000-0000-000000000007', true); -- accounting
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents, allow_zero_price, zero_price_reason)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0, true, 'x');
  exception when insufficient_privilege then acc_denied := true; end;
  reset role;
  assert staff_denied and fo_denied and acc_denied, 'CP15 staff/front_office/accounting cannot approve a zero price';

  -- a manager CAN approve; approved_by/at are SERVER-STAMPED and a forged
  -- approved_by (the owner's id) is overwritten with the real actor.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  insert into public.contract_rate_periods (id, hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents,
    allow_zero_price, zero_price_reason, zero_price_approved_by, zero_price_approved_at)
  values ('c2000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', 0,
    true, 'complimentary night', '11111111-0000-0000-0000-000000000001', '2000-01-01'::timestamptz);
  reset role;
  select zero_price_approved_by, zero_price_approved_at into v_by, v_at
    from public.contract_rate_periods where id='c2000001-0000-0000-0000-000000000001';
  assert v_by = '44444444-0000-0000-0000-000000000004', 'CP15 forged approved_by overwritten with the real manager';
  assert v_at > '2020-01-01'::timestamptz, 'CP15 approved_at is server-stamped, not caller-supplied';

  -- turning approval off clears reason + approver + time deterministically
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  update public.contract_rate_periods set allow_zero_price = false, double_cents = 10000 where id='c2000001-0000-0000-0000-000000000001';
  reset role;
  select zero_price_approved_by, zero_price_approved_at, zero_price_reason into v_by, v_at, v_reason
    from public.contract_rate_periods where id='c2000001-0000-0000-0000-000000000001';
  assert v_by is null and v_at is null and v_reason is null, 'CP15 approval metadata cleared when allow_zero_price is off';
  raise notice 'PASS CP15 server-stamped zero-price approval';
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
      '{"currency":"EUR"}'::jsonb, '[{"description":"x","kind":"accommodation","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10,"line_gross_cents":1000}]'::jsonb, 'legacy-cp-key-001');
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
        {"description":"bad","kind":"BOGUS","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10,"line_gross_cents":1000}]'::jsonb, 'legacy-cp-key-002');
  exception when check_violation then rolled_back := true; end;
  reset role;
  assert rolled_back, 'CP17 invalid item raised';
  assert (select count(*) from public.invoices where reservation_id = v_res) = 0, 'CP17 no invoice header remains after rollback';
  assert (select count(*) from public.invoice_items i join public.invoices inv on inv.id=i.invoice_id where inv.reservation_id = v_res) = 0, 'CP17 no items remain after rollback';

  -- happy path: header + items committed atomically
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  v_id := (public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
    '{"currency":"EUR"}'::jsonb, '[{"description":"night","kind":"accommodation","quantity":2,"unit_price_gross_cents":10000,"tax_rate_percent":10,"line_gross_cents":20000}]'::jsonb, 'legacy-cp-key-003')->>'invoice_id')::uuid;
  reset role;
  select count(*) into v_items from public.invoice_items where invoice_id = v_id;
  assert v_items = 1, 'CP17 happy path committed one item';
  raise notice 'PASS CP17 atomic reservation invoice (rollback + permission + happy path)';
end $$;

-- ── CP18: audited, canonical contract status transitions (round 4, item 4) ────
do $$
declare v_c uuid := 'c8000001-0000-0000-0000-000000000001';
        bad_direct boolean := false; bad_downgrade boolean := false; foreign_denied boolean := false;
        no_plan boolean := false; v_audit int; v_before int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, contract_rate_plan_id, status, stay_start, stay_end)
  values (v_c,'aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','TRANS','Transitions','a7000000-0000-0000-0000-000000000000','draft','2026-01-01','2036-12-31');

  -- an ILLEGAL direct manager UPDATE (draft → active) is rejected by the trigger
  begin
    update public.agency_contracts set status='active' where id=v_c;
  exception when check_violation then bad_direct := true; end;
  assert bad_direct, 'CP18 illegal direct status jump rejected';
  assert (select status from public.agency_contracts where id=v_c) = 'draft', 'CP18 contract stayed draft';

  -- draft → approved via the trusted RPC (audited exactly once)
  perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a', v_c, 'go');
  select count(*) into v_audit from public.commercial_pricing_audit where entity_id=v_c and action='status_change';
  assert v_audit = 1, 'CP18 draft→approved audited exactly once';
  -- approved → approved is idempotent (no second transition, no second audit row)
  perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a', v_c, 'again');
  select count(*) into v_audit from public.commercial_pricing_audit where entity_id=v_c and action='status_change';
  assert v_audit = 1, 'CP18 re-approve is idempotent (still one audit row)';

  -- approved → active → inactive → active are legal and each audited once
  update public.agency_contracts set status='active' where id=v_c;
  update public.agency_contracts set status='inactive' where id=v_c;
  update public.agency_contracts set status='active' where id=v_c;
  select count(*) into v_audit from public.commercial_pricing_audit where entity_id=v_c and action='status_change';
  assert v_audit = 4, 'CP18 every legal transition audited exactly once';

  -- active cannot be downgraded to approved, directly or via the RPC
  begin
    update public.agency_contracts set status='approved' where id=v_c;
  exception when check_violation then bad_downgrade := true; end;
  assert bad_downgrade, 'CP18 active cannot be downgraded to approved';
  bad_downgrade := false;
  begin
    perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a', v_c, 'x');
  exception when check_violation then bad_downgrade := true; end;
  assert bad_downgrade, 'CP18 RPC refuses to downgrade a non-draft contract';

  -- a failed transition writes NO audit row
  select count(*) into v_before from public.commercial_pricing_audit where entity_id=v_c;
  begin
    update public.agency_contracts set status='draft' where id=v_c; -- illegal
  exception when check_violation then null; end;
  select count(*) into v_audit from public.commercial_pricing_audit where entity_id=v_c;
  assert v_audit = v_before, 'CP18 a rejected transition produces no audit row';
  reset role;

  -- a foreign-hotel manager cannot transition this contract (RLS hides the row)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','22222222-0000-0000-0000-000000000002', true); -- Hotel B owner
  begin
    perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a', v_c, 'x');
  exception when insufficient_privilege or check_violation then foreign_denied := true; end;
  reset role;
  assert foreign_denied, 'CP18 foreign-hotel contract transition denied';

  -- approving a contract without a price code is impossible (CHECK + RPC guard)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
  values ('c8000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','NOPLAN','No Plan','draft','2026-01-01','2036-12-31');
  begin
    perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a','c8000002-0000-0000-0000-000000000002','x');
  exception when check_violation then no_plan := true; end;
  reset role;
  assert no_plan, 'CP18 contract without a price code cannot be approved';
  raise notice 'PASS CP18 audited canonical contract status transitions';
end $$;

-- ── CP19: atomic invoice RPC validates every submitted financial value ────────
do $$
declare v_res uuid := 'a5000903-0000-0000-0000-000000000903';
        bad_kind boolean := false; bad_line boolean := false; unknown_field boolean := false;
        bad_qty boolean := false; bad_desc boolean := false; bad_currency boolean := false;
        bad_type boolean := false; foreign_res boolean := false; empty_items boolean := false;
        v_id uuid; v_line integer;
begin
  insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (v_res,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','confirmed','2036-05-01','2036-05-03',2,0,'overnight')
  on conflict do nothing;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  begin -- invalid kind
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"x","kind":"BOGUS","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10}]'::jsonb, 'legacy-cp-key-004');
  exception when check_violation then bad_kind := true; end;
  begin -- inconsistent submitted line total (2 x 1000 <> 999)
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":2,"unit_price_gross_cents":1000,"tax_rate_percent":10,"line_gross_cents":999}]'::jsonb, 'legacy-cp-key-005');
  exception when check_violation then bad_line := true; end;
  begin -- unknown field
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10,"evil":1}]'::jsonb, 'legacy-cp-key-006');
  exception when check_violation then unknown_field := true; end;
  begin -- non-positive quantity
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":0,"unit_price_gross_cents":1000,"tax_rate_percent":10}]'::jsonb, 'legacy-cp-key-007');
  exception when check_violation then bad_qty := true; end;
  begin -- empty description
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"  ","kind":"extra","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10}]'::jsonb, 'legacy-cp-key-008');
  exception when check_violation then bad_desc := true; end;
  begin -- malformed currency
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"eur"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10}]'::jsonb, 'legacy-cp-key-009');
  exception when check_violation then bad_currency := true; end;
  begin -- credit notes may not be created through this RPC
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR","type":"credit_note"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10}]'::jsonb, 'legacy-cp-key-010');
  exception when check_violation then bad_type := true; end;
  begin -- empty item array
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb, '[]'::jsonb, 'legacy-cp-key-011');
  exception when check_violation then empty_items := true; end;
  begin -- reservation from another hotel
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a','b5000901-0000-0000-0000-000000000902', '{"currency":"EUR"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":1000,"tax_rate_percent":10}]'::jsonb, 'legacy-cp-key-012');
  exception when check_violation then foreign_res := true; end;

  -- the server RECOMPUTES the line total (a submitted value is never trusted)
  v_id := (public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
    '[{"description":"night","kind":"accommodation","quantity":2.5,"unit_price_gross_cents":1001,"tax_rate_percent":10}]'::jsonb, 'legacy-cp-key-013')->>'invoice_id')::uuid;
  reset role;
  select line_gross_cents into v_line from public.invoice_items where invoice_id = v_id;
  assert v_line = 2503, 'CP19 line total recomputed half-away-from-zero (2.5 x 1001 = 2502.5 -> 2503)';

  assert bad_kind and bad_line and unknown_field and bad_qty and bad_desc and bad_currency and bad_type and empty_items and foreign_res,
    'CP19 every malformed payload rejected';
  assert (select count(*) from public.invoices where reservation_id = v_res) = 1,
    'CP19 rejected payloads left no invoice rows behind';
  raise notice 'PASS CP19 atomic invoice RPC payload validation + server-side line totals';
end $$;

-- ── CP20: bulk invoice path — atomic, isolated, retryable (round 4, item 1) ────
do $$
declare r1 uuid := 'a5000911-0000-0000-0000-000000000911'; r2 uuid := 'a5000912-0000-0000-0000-000000000912';
        failed boolean := false; v1 uuid; v2 uuid; v_items int; v_hotel uuid; v_inv uuid;
begin
  insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type) values
    (r1,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','confirmed','2036-06-01','2036-06-03',2,0,'overnight'),
    (r2,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000002','confirmed','2036-06-05','2036-06-07',1,0,'overnight')
  on conflict do nothing;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager

  -- a forced failure in the bulk shape (accommodation + city tax) leaves NOTHING
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', r1, '{"currency":"EUR"}'::jsonb,
      '[{"description":"stay","kind":"accommodation","quantity":2,"unit_price_gross_cents":10000,"tax_rate_percent":10,"line_gross_cents":20000},
        {"description":"tax","kind":"BOGUS","quantity":4,"unit_price_gross_cents":200,"tax_rate_percent":0,"line_gross_cents":800}]'::jsonb, 'legacy-cp-key-014');
  exception when check_violation then failed := true; end;
  assert failed, 'CP20 bulk item failure raised';
  assert (select count(*) from public.invoices where reservation_id = r1) = 0, 'CP20 no orphan header after failure';
  assert (select count(*) from public.invoice_items i join public.invoices v on v.id=i.invoice_id where v.reservation_id = r1) = 0,
    'CP20 no partial items after failure';

  -- retry after the failure succeeds (no stuck orphan blocks it)
  v1 := (public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', r1, '{"currency":"EUR"}'::jsonb,
    '[{"description":"stay","kind":"accommodation","quantity":2,"unit_price_gross_cents":10000,"tax_rate_percent":10,"line_gross_cents":20000},
      {"description":"tax","kind":"city_tax","quantity":4,"unit_price_gross_cents":200,"tax_rate_percent":0,"line_gross_cents":800}]'::jsonb, 'legacy-cp-key-015')->>'invoice_id')::uuid;
  -- a second reservation in the same batch stays isolated
  v2 := (public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', r2, '{"currency":"EUR"}'::jsonb,
    '[{"description":"stay","kind":"accommodation","quantity":2,"unit_price_gross_cents":9000,"tax_rate_percent":10,"line_gross_cents":18000}]'::jsonb, 'legacy-cp-key-016')->>'invoice_id')::uuid;
  reset role;

  assert v1 is not null and v2 is not null and v1 <> v2, 'CP20 both bulk invoices created independently';
  select count(*) into v_items from public.invoice_items where invoice_id = v1;
  assert v_items = 2, 'CP20 retried invoice has both items';
  select count(*) into v_items from public.invoice_items where invoice_id = v2;
  assert v_items = 1, 'CP20 second reservation invoice is isolated';
  -- items carry the correct invoice_id + hotel_id (NOT NULL columns the RPC fills)
  select hotel_id, invoice_id into v_hotel, v_inv from public.invoice_items where invoice_id = v2 limit 1;
  assert v_hotel = 'aaaaaaaa-0000-0000-0000-00000000000a', 'CP20 item hotel_id is set by the RPC';
  assert v_inv = v2, 'CP20 item invoice_id is set by the RPC';
  raise notice 'PASS CP20 bulk invoice path is atomic, isolated and retryable';
end $$;

-- ── CP21: archived may omit a price code; usable statuses may not (Part A1) ───
do $$
declare v_d uuid := 'c9000001-0000-0000-0000-000000000001';
        approved_fail boolean := false; active_fail boolean := false; inactive_fail boolean := false;
        terminal boolean := false; v_audit int; v_before int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager

  -- an unfinished DRAFT with no price code may be archived
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
  values (v_d,'aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','ARCHNP','Draft No Plan','draft','2026-01-01','2036-12-31');
  select count(*) into v_before from public.commercial_pricing_audit where entity_id=v_d;
  update public.agency_contracts set status='archived' where id=v_d;
  assert (select status from public.agency_contracts where id=v_d) = 'archived', 'CP21 draft without price code archived';
  select count(*) into v_audit from public.commercial_pricing_audit where entity_id=v_d and action='status_change';
  assert v_audit = v_before + 1, 'CP21 archival audited exactly once';

  -- archived is TERMINAL
  begin
    update public.agency_contracts set status='active' where id=v_d;
  exception when check_violation then terminal := true; end;
  assert terminal, 'CP21 archived is terminal';
  select count(*) into v_audit from public.commercial_pricing_audit where entity_id=v_d and action='status_change';
  assert v_audit = v_before + 1, 'CP21 rejected transition wrote no audit row';

  -- draft WITHOUT a price code cannot become approved (CHECK + trigger agree)
  begin
    update public.agency_contracts set status='approved'
      where id='c8000002-0000-0000-0000-000000000002'; -- the NOPLAN draft from CP18
  exception when check_violation then approved_fail := true; end;
  assert approved_fail, 'CP21 draft without a price code cannot be approved';

  -- approved / active / inactive without a price code are rejected outright
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','NPAP','x','approved','2026-01-01','2036-12-31');
  exception when check_violation then active_fail := true; end;
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','NPIN','x','inactive','2026-01-01','2036-12-31');
  exception when check_violation then inactive_fail := true; end;
  assert active_fail and inactive_fail, 'CP21 approved/inactive without a price code rejected';

  -- draft WITH a price code → approved succeeds
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, contract_rate_plan_id, status, stay_start, stay_end)
  values ('c9000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','OKAP','ok','a7000000-0000-0000-0000-000000000000','draft','2026-01-01','2036-12-31');
  perform public.approve_agency_contract('aaaaaaaa-0000-0000-0000-00000000000a','c9000002-0000-0000-0000-000000000002','ok');
  reset role;
  assert (select status from public.agency_contracts where id='c9000002-0000-0000-0000-000000000002') = 'approved',
    'CP21 draft with a price code approved';
  raise notice 'PASS CP21 archived may omit a price code; usable statuses may not';
end $$;

-- ── CP22: invoice line overflow + numeric-precision boundaries (Part A2) ──────
do $$
declare v_res uuid := 'a5000904-0000-0000-0000-000000000904';
        pos_over boolean := false; neg_over boolean := false; qty_prec boolean := false;
        huge boolean := false; not_int boolean := false; malformed boolean := false;
        v_max uuid; v_min uuid; v_line integer;
begin
  insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (v_res,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','confirmed','2036-07-01','2036-07-03',1,0,'overnight')
  on conflict do nothing;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager

  -- maximum accepted POSITIVE line: 1 x 1_000_000_000
  v_max := (public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
    '[{"description":"max","kind":"extra","quantity":1,"unit_price_gross_cents":1000000000,"tax_rate_percent":0}]'::jsonb,
    'ovf-max-positive-key')->>'invoice_id')::uuid;
  select line_gross_cents into v_line from public.invoice_items where invoice_id = v_max;
  assert v_line = 1000000000, 'CP22 maximum positive line accepted';

  -- maximum accepted NEGATIVE line (accommodation discount row)
  v_min := (public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
    '[{"description":"min","kind":"accommodation","quantity":1,"unit_price_gross_cents":-1000000000,"tax_rate_percent":0}]'::jsonb,
    'ovf-max-negative-key')->>'invoice_id')::uuid;
  select line_gross_cents into v_line from public.invoice_items where invoice_id = v_min;
  assert v_line = -1000000000, 'CP22 maximum negative line accepted';

  -- positive overflow: 1000 x 1_000_000_000 would exceed int4 — rejected in numeric
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"over","kind":"extra","quantity":1000,"unit_price_gross_cents":1000000000,"tax_rate_percent":0}]'::jsonb, 'ovf-pos-over-key');
  exception when check_violation then pos_over := true; end;
  -- negative overflow at the lower boundary
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"under","kind":"accommodation","quantity":1000,"unit_price_gross_cents":-1000000000,"tax_rate_percent":0}]'::jsonb, 'ovf-neg-over-key');
  exception when check_violation then neg_over := true; end;
  -- excessive quantity precision (4 decimal places)
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"prec","kind":"extra","quantity":1.00005,"unit_price_gross_cents":100,"tax_rate_percent":0}]'::jsonb, 'ovf-precision-key');
  exception when check_violation then qty_prec := true; end;
  -- absurd numeric literal
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      ('[{"description":"huge","kind":"extra","quantity":' || repeat('9', 60) || ',"unit_price_gross_cents":100,"tax_rate_percent":0}]')::jsonb, 'ovf-huge-key');
  exception when check_violation then huge := true; end;
  -- non-integer submitted line total
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"frac","kind":"extra","quantity":1,"unit_price_gross_cents":100,"tax_rate_percent":0,"line_gross_cents":100.5}]'::jsonb, 'ovf-frac-key');
  exception when check_violation then not_int := true; end;
  -- malformed numeric JSON (string where a number is required)
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"str","kind":"extra","quantity":"2","unit_price_gross_cents":100,"tax_rate_percent":0}]'::jsonb, 'ovf-string-key');
  exception when check_violation then malformed := true; end;
  reset role;

  assert pos_over and neg_over and qty_prec and huge and not_int and malformed, 'CP22 every out-of-range payload rejected';
  -- exactly the two accepted invoices exist; every rejection rolled back fully
  assert (select count(*) from public.invoices where reservation_id = v_res) = 2, 'CP22 rejections left no invoice rows';
  assert (select count(*) from public.invoice_items i join public.invoices v on v.id=i.invoice_id where v.reservation_id = v_res) = 2,
    'CP22 rejections left no invoice items';
  raise notice 'PASS CP22 invoice overflow + precision boundaries';
end $$;

-- ── CP23: operation-level invoice idempotency (Part A3) ───────────────────────
do $$
declare v_r1 uuid := 'a5000905-0000-0000-0000-000000000905'; v_r2 uuid := 'a5000906-0000-0000-0000-000000000906';
        v_first jsonb; v_replay jsonb; v_other jsonb;
        payload_conflict boolean := false; res_conflict boolean := false; rolled boolean := false;
        v_items jsonb := '[{"description":"n","kind":"accommodation","quantity":2,"unit_price_gross_cents":10000,"tax_rate_percent":10}]'::jsonb;
begin
  insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type) values
    (v_r1,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','confirmed','2036-08-01','2036-08-03',2,0,'overnight'),
    (v_r2,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000002','confirmed','2036-08-05','2036-08-07',2,0,'overnight')
  on conflict do nothing;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager

  -- first call creates
  v_first := public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_r1, '{"currency":"EUR"}'::jsonb, v_items, 'idem-invoice-key-1');
  assert (v_first->>'replay')::boolean = false, 'CP23 first call is not a replay';
  -- sequential replay returns the ORIGINAL id and reports replay=true
  v_replay := public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_r1, '{"currency":"EUR"}'::jsonb, v_items, 'idem-invoice-key-1');
  assert (v_replay->>'replay')::boolean = true, 'CP23 repeat call reports a replay';
  assert v_replay->>'invoice_id' = v_first->>'invoice_id', 'CP23 replay returns the original invoice id';
  assert (select count(*) from public.invoices where reservation_id = v_r1) = 1, 'CP23 no duplicate invoice';
  assert (select count(*) from public.invoice_items where invoice_id = (v_first->>'invoice_id')::uuid) = 1, 'CP23 no duplicate items';

  -- same key + materially different payload → conflict
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_r1, '{"currency":"EUR"}'::jsonb,
      '[{"description":"n","kind":"accommodation","quantity":3,"unit_price_gross_cents":10000,"tax_rate_percent":10}]'::jsonb, 'idem-invoice-key-1');
  exception when others then payload_conflict := true; end;
  assert payload_conflict, 'CP23 same key with a different payload is a conflict';
  -- same key + different reservation → conflict
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_r2, '{"currency":"EUR"}'::jsonb, v_items, 'idem-invoice-key-1');
  exception when others then res_conflict := true; end;
  assert res_conflict, 'CP23 same key with a different reservation is a conflict';

  -- a DIFFERENT key legitimately creates a second invoice for the same reservation
  v_other := public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_r1, '{"currency":"EUR"}'::jsonb, v_items, 'idem-invoice-key-2');
  assert v_other->>'invoice_id' <> v_first->>'invoice_id', 'CP23 a distinct key creates a distinct invoice';
  assert (select count(*) from public.invoices where reservation_id = v_r1) = 2, 'CP23 two legitimate invoices exist';

  -- a FAILED transaction leaves no completed claim: the same key still works after
  begin
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_r2, '{"currency":"EUR"}'::jsonb,
      '[{"description":"bad","kind":"BOGUS","quantity":1,"unit_price_gross_cents":100,"tax_rate_percent":0}]'::jsonb, 'idem-rollback-key');
  exception when check_violation then rolled := true; end;
  assert rolled, 'CP23 invalid payload raised';
  assert (select count(*) from public.financial_txn_idempotency
           where operation_type='reservation_invoice' and idempotency_key='idem-rollback-key') = 0,
    'CP23 a failed transaction left no idempotency record';
  v_other := public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_r2, '{"currency":"EUR"}'::jsonb, v_items, 'idem-rollback-key');
  assert (v_other->>'replay')::boolean = false, 'CP23 retry after rollback creates the invoice';
  reset role;
  raise notice 'PASS CP23 invoice operation idempotency (replay/conflict/rollback-retry/distinct keys)';
end $$;

-- ── CP24: strict header validation + negative-line policy (Part A4/A5) ────────
do $$
declare v_res uuid := 'a5000907-0000-0000-0000-000000000907';
        unknown_hdr boolean := false; wrong_ccy boolean := false; long_name boolean := false;
        ctrl boolean := false; neg_city boolean := false; neg_extra boolean := false; neg_food boolean := false;
        v_ok uuid;
begin
  insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (v_res,'aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','confirmed','2036-09-01','2036-09-03',1,0,'overnight')
  on conflict do nothing;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);

  begin -- unknown header field
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
      '{"currency":"EUR","evil":"x"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":100,"tax_rate_percent":0}]'::jsonb, 'hdr-unknown-key');
  exception when check_violation then unknown_hdr := true; end;
  begin -- currency that is valid ISO but not the hotel currency
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
      '{"currency":"USD"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":100,"tax_rate_percent":0}]'::jsonb, 'hdr-currency-key');
  exception when check_violation then wrong_ccy := true; end;
  begin -- over-long recipient name
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
      ('{"currency":"EUR","bill_to_name":"' || repeat('a', 250) || '"}')::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":100,"tax_rate_percent":0}]'::jsonb, 'hdr-longname-key');
  exception when check_violation then long_name := true; end;
  begin -- control character in the tax id
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res,
      jsonb_build_object('currency','EUR','bill_to_tax_id','AT' || chr(7) || '123'),
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":100,"tax_rate_percent":0}]'::jsonb, 'hdr-control-key');
  exception when check_violation then ctrl := true; end;

  begin -- negative city tax is never allowed
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"t","kind":"city_tax","quantity":1,"unit_price_gross_cents":-100,"tax_rate_percent":0}]'::jsonb, 'neg-citytax-key');
  exception when check_violation then neg_city := true; end;
  begin -- negative extra is never allowed
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"e","kind":"extra","quantity":1,"unit_price_gross_cents":-100,"tax_rate_percent":0}]'::jsonb, 'neg-extra-key');
  exception when check_violation then neg_extra := true; end;
  begin -- negative food is never allowed
    perform public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
      '[{"description":"f","kind":"food","quantity":1,"unit_price_gross_cents":-100,"tax_rate_percent":0}]'::jsonb, 'neg-food-key');
  exception when check_violation then neg_food := true; end;

  -- a negative ACCOMMODATION row is the canonical promotion/discount line
  v_ok := (public.create_reservation_invoice_atomic('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '{"currency":"EUR"}'::jsonb,
    '[{"description":"stay","kind":"accommodation","quantity":2,"unit_price_gross_cents":10000,"tax_rate_percent":10},
      {"description":"promo","kind":"accommodation","quantity":1,"unit_price_gross_cents":-2500,"tax_rate_percent":10,"sort_order":1}]'::jsonb,
    'neg-accommodation-ok-key')->>'invoice_id')::uuid;
  reset role;

  assert unknown_hdr and wrong_ccy and long_name and ctrl, 'CP24 header validation rejects unknown/foreign-currency/over-long/control input';
  assert neg_city and neg_extra and neg_food, 'CP24 negative city_tax/extra/food rejected';
  assert (select count(*) from public.invoice_items where invoice_id = v_ok and line_gross_cents < 0) = 1,
    'CP24 negative accommodation discount row accepted';
  raise notice 'PASS CP24 strict header validation + negative-line policy';
end $$;

-- ── CP25: zero-price approver must be a real account (Part A6) ────────────────
do $$
declare dangling boolean := false;
begin
  -- the FK to auth.users means a stamped approver always resolves to an account
  assert exists (
    select 1 from pg_constraint
    where conname = 'crp_zero_price_approved_by_fkey' and conrelid = 'public.contract_rate_periods'::regclass
  ), 'CP25 zero_price_approved_by has a foreign key to the account table';
  assert not exists (
    select 1 from public.contract_rate_periods p
    where p.zero_price_approved_by is not null
      and not exists (select 1 from auth.users u where u.id = p.zero_price_approved_by)
  ), 'CP25 no approved zero price carries a dangling actor id';
  raise notice 'PASS CP25 zero-price approver relational integrity';
end $$;

do $$ begin raise notice 'ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED'; end $$;
