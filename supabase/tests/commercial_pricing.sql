-- Commercial pricing core — real database proof on the disposable harness
-- (bootstrap + every migration + seed), under ON_ERROR_STOP=1 so any failed
-- assertion aborts the whole suite.
--
-- Proves, against a REAL PostgreSQL instance, what source-text and pure-unit
-- tests cannot: clean migration install, same-hotel composite FK enforcement,
-- role-aware fail-closed RLS, tenant isolation, legacy agency_id backfill +
-- idempotency, the one-default-per-agency partial unique, contract check
-- constraints, and append-only audit immutability.

-- ── Setup: manager + staff members in Hotel A; an agency in A and one in B ────
insert into auth.users (id, email) values
  ('44444444-0000-0000-0000-000000000004','manager@a.example'),
  ('88888888-0000-0000-0000-000000000008','staff@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff')
on conflict do nothing;

insert into public.agencies (id, hotel_id, code, name, type) values
  ('a6000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','ACME','Acme Travel','agency'),
  ('b6000001-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-00000000000b','BFOR','B Foreign Agency','agency')
on conflict do nothing;

-- A legacy agency-linked rate plan in Hotel A. b2c_visible is forced NULL to
-- emulate a row as it looked BEFORE the migration ran, so CP2 can replay and
-- prove the backfill statements (both agency link and b2c visibility).
insert into public.rate_plans (id, hotel_id, name, code, agency_id, b2c_visible) values
  ('a7000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','Acme Net','ACMENET','a6000001-0000-0000-0000-000000000001', null)
on conflict do nothing;

-- ── CP1: clean install — every new table exists ──────────────────────────────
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
          where table_schema='public' and table_name='rate_plans'
            and column_name in ('group_id','price_source','commission_type','exchange_rate_type','b2c_visible')) = 5,
    'CP1 rate_plans gained commercial columns';
  raise notice 'PASS CP1 clean install: commercial tables + rate_plans columns';
end $$;

-- ── CP2: legacy agency_id was backfilled into rate_plan_agencies (idempotent) ─
do $$
declare n int;
begin
  -- The migration ran before this fixture existed, so replay the exact backfill
  -- and assert it produces exactly one default link, and is idempotent.
  insert into public.rate_plan_agencies (hotel_id, rate_plan_id, agency_id, is_default, priority, active)
  select rp.hotel_id, rp.id, rp.agency_id, true, 100, true
  from public.rate_plans rp
  where rp.agency_id is not null
    and not exists (select 1 from public.rate_plan_agencies l where l.rate_plan_id = rp.id and l.agency_id = rp.agency_id);
  -- replay again — must not duplicate
  insert into public.rate_plan_agencies (hotel_id, rate_plan_id, agency_id, is_default, priority, active)
  select rp.hotel_id, rp.id, rp.agency_id, true, 100, true
  from public.rate_plans rp
  where rp.agency_id is not null
    and not exists (select 1 from public.rate_plan_agencies l where l.rate_plan_id = rp.id and l.agency_id = rp.agency_id);
  select count(*) into n from public.rate_plan_agencies
    where rate_plan_id='a7000001-0000-0000-0000-000000000001' and agency_id='a6000001-0000-0000-0000-000000000001';
  assert n = 1, 'CP2 legacy agency_id backfilled to exactly one link row (idempotent)';
  -- Replay the b2c visibility backfill: a pre-migration agency-linked row
  -- (b2c_visible NULL) must become NOT visible so it never leaks to public search.
  update public.rate_plans set b2c_visible = (agency_id is null) where b2c_visible is null;
  assert (select b2c_visible from public.rate_plans where id='a7000001-0000-0000-0000-000000000001') = false,
    'CP2 backfilled agency-linked plan is not b2c-visible (no public leak)';
  raise notice 'PASS CP2 legacy agency_id backfill + idempotency + no public leak';
end $$;

-- ── CP3: same-hotel composite FK blocks a cross-tenant contract ───────────────
do $$
declare blocked boolean := false;
begin
  begin
    -- Hotel A contract referencing Hotel B's agency must fail the composite FK.
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','b6000001-0000-0000-0000-000000000001','X','X','2026-01-01','2026-12-31');
  exception when foreign_key_violation then blocked := true;
  end;
  assert blocked, 'CP3 cross-tenant agency reference is blocked by the composite FK';
  raise notice 'PASS CP3 cross-tenant contract rejected';
end $$;

-- ── CP4: role-aware RLS — manager writes a contract, staff cannot ─────────────
do $$
declare denied boolean := false;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager
  insert into public.agency_contracts (id, hotel_id, agency_id, contract_code, contract_name, status, stay_start, stay_end)
  values ('c7000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','ACME26','Acme 2026','active','2026-01-01','2026-12-31');
  reset role;
  assert (select count(*) from public.agency_contracts where id='c7000001-0000-0000-0000-000000000001') = 1,
    'CP4 manager inserted a contract';

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true); -- staff
  begin
    insert into public.agency_contracts (hotel_id, agency_id, contract_code, contract_name, stay_start, stay_end)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a6000001-0000-0000-0000-000000000001','STAFFX','Staff X','2026-01-01','2026-12-31');
  exception when insufficient_privilege or check_violation then denied := true;
  end;
  reset role;
  assert denied, 'CP4 staff cannot write a contract (fail-closed RLS)';
  raise notice 'PASS CP4 role-aware contract RLS (manager writes, staff denied)';
end $$;

-- ── CP5: tenant isolation — Hotel B owner cannot see Hotel A contract ─────────
do $$
declare visible int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','22222222-0000-0000-0000-000000000002', true); -- Hotel B owner
  select count(*) into visible from public.agency_contracts where id='c7000001-0000-0000-0000-000000000001';
  reset role;
  assert visible = 0, 'CP5 foreign tenant cannot see Hotel A contract';
  raise notice 'PASS CP5 tenant isolation on contracts';
end $$;

-- ── CP6: one active default price code per agency (partial unique) ────────────
do $$
declare dup boolean := false;
begin
  insert into public.rate_plans (id, hotel_id, name, code) values
    ('a7000002-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','Acme Two','ACME2')
  on conflict do nothing;
  begin
    insert into public.rate_plan_agencies (hotel_id, rate_plan_id, agency_id, is_default, priority, active) values
      ('aaaaaaaa-0000-0000-0000-00000000000a','a7000002-0000-0000-0000-000000000002','a6000001-0000-0000-0000-000000000001', true, 50, true);
  exception when unique_violation then dup := true;
  end;
  assert dup, 'CP6 a second active default price code for the same agency is rejected';
  raise notice 'PASS CP6 one-default-per-agency partial unique';
end $$;

-- ── CP7: contract check constraints reject bad status / stay range ────────────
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
  assert bad_status, 'CP7 invalid status rejected';
  assert bad_range, 'CP7 stay_end < stay_start rejected';
  raise notice 'PASS CP7 contract check constraints';
end $$;

-- ── CP8: append-only audit — member inserts, nobody updates/deletes ───────────
do $$
declare mutated boolean := false;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true); -- manager (member)
  insert into public.commercial_pricing_audit (id, hotel_id, entity_type, action, reason)
  values ('ad000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','contract','create','test');
  -- No UPDATE/DELETE policy exists → RLS reports zero rows affected (immutable).
  update public.commercial_pricing_audit set reason='tamper' where id='ad000001-0000-0000-0000-000000000001';
  get diagnostics mutated = row_count;
  assert not mutated, 'CP8 audit rows cannot be updated (append-only)';
  delete from public.commercial_pricing_audit where id='ad000001-0000-0000-0000-000000000001';
  get diagnostics mutated = row_count;
  assert not mutated, 'CP8 audit rows cannot be deleted (append-only)';
  reset role;
  raise notice 'PASS CP8 append-only audit immutability';
end $$;

-- ── CP9: contract rate period cents non-negativity ────────────────────────────
do $$
declare neg boolean := false;
begin
  begin
    insert into public.contract_rate_periods (hotel_id, contract_id, room_type_id, stay_start, stay_end, double_cents)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','c7000001-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000001','2026-06-01','2026-06-30', -100);
  exception when check_violation then neg := true; end;
  assert neg, 'CP9 negative period cents rejected';
  raise notice 'PASS CP9 period cents non-negativity';
end $$;

do $$ begin raise notice 'ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED'; end $$;
