\set ON_ERROR_STOP on

-- Assumes harness bootstrap + all migrations + harness seed are already applied.

insert into auth.users(id,email) values
  ('33333333-0000-0000-0000-000000000003','staff@example.com'),
  ('44444444-0000-0000-0000-000000000004','house@example.com')
on conflict do nothing;

insert into public.hotel_members(hotel_id,user_id,role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','33333333-0000-0000-0000-000000000003','staff'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','housekeeping')
on conflict do nothing;

insert into public.pos_outlets(id,hotel_id,code,name,active) values
  ('a3000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','SEC','Security Test',true)
on conflict do nothing;

insert into public.products(id,hotel_id,code,name,kind,unit_price_gross_cents,is_active)
values('a2000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','TEST','Canonical Item','extra',600,true)
on conflict(id) do update set unit_price_gross_cents=excluded.unit_price_gross_cents,is_active=true;

-- Helper for expected SQLSTATE failures.
create or replace function pg_temp.expect_fail(p_sql text,p_state text,p_label text)
returns void language plpgsql as $$
begin
  begin
    execute p_sql;
    raise exception '%: expected failure %',p_label,p_state;
  exception when others then
    if sqlstate <> p_state then
      raise exception '%: expected %, got % (%)',p_label,p_state,sqlstate,sqlerrm;
    end if;
  end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);

insert into public.pos_checks(id,hotel_id,outlet_id,table_label)
values('a4000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a3000001-0000-0000-0000-000000000001','T1');

-- one-open-check-per-table is a hard DB invariant.
select pg_temp.expect_fail(
  $$insert into public.pos_checks(id,hotel_id,outlet_id,table_label)
    values('a4000001-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','a3000001-0000-0000-0000-000000000001',' t1 ')$$,
  '23505','duplicate open table');

-- Staff can add catalog products, but fabricated money/accounting is ignored.
insert into public.pos_check_items(
  id,hotel_id,check_id,product_id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents
) values(
  'a5000001-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a4000001-0000-0000-0000-000000000001',
  'a2000001-0000-0000-0000-000000000001','FAKE',1,1,99,1
);

do $$
declare r record;
begin
  select * into r from public.pos_check_items where id='a5000001-0000-0000-0000-000000000001';
  assert r.unit_price_gross_cents=600,'catalog unit price must be database-derived';
  assert r.line_gross_cents=600,'catalog line total must be database-derived';
  assert r.description like '%Canonical Item%','catalog description must be database-derived';
end $$;

-- Manual price creation is manager-only.
select pg_temp.expect_fail(
  $$insert into public.pos_check_items(id,hotel_id,check_id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents)
    values('a5000001-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','a4000001-0000-0000-0000-000000000001','manual',1,9999,0,9999)$$,
  '42501','staff manual price');

update public.pos_check_items set quantity=2,line_gross_cents=1
where id='a5000001-0000-0000-0000-000000000001';

do $$
declare v int;
begin
  select line_gross_cents into v from public.pos_check_items where id='a5000001-0000-0000-0000-000000000001';
  assert v=1200,'quantity update must recompute total';
end $$;

-- Cash settlement must atomically create the immutable payment ledger row.
update public.pos_checks
set status='settled',settlement_method='cash'
where id='a4000001-0000-0000-0000-000000000001';

do $$
declare p record;
begin
  select * into p from public.payments where pos_check_id='a4000001-0000-0000-0000-000000000001' and type='charge';
  assert p.id is not null,'cash settlement must create payment';
  assert p.amount_cents=1200,'payment amount must equal frozen check total';
  assert p.method='cash','payment method must match settlement';
end $$;

-- Closed checks freeze their lines.
select pg_temp.expect_fail(
  $$update public.pos_check_items set quantity=3 where id='a5000001-0000-0000-0000-000000000001'$$,
  'PT409','closed check item mutation');

-- Room status cannot be forged without the matching folio posting.
insert into public.pos_checks(id,hotel_id,outlet_id,table_label)
values('a4000001-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','a3000001-0000-0000-0000-000000000001','T2');
insert into public.pos_check_items(id,hotel_id,check_id,product_id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents)
values('a5000001-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','a4000001-0000-0000-0000-000000000003','a2000001-0000-0000-0000-000000000001','fake',1,1,99,1);
select pg_temp.expect_fail(
  $$update public.pos_checks set status='settled',settlement_method='room' where id='a4000001-0000-0000-0000-000000000003'$$,
  'PT422','room settlement without reservation');

-- Housekeeping can read as a hotel member, but cannot write POS.
select set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004',true);
select pg_temp.expect_fail(
  $$insert into public.pos_checks(id,hotel_id,outlet_id,table_label)
    values('a4000001-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-00000000000a','a3000001-0000-0000-0000-000000000001','HK')$$,
  '42501','housekeeping write');

reset role;

do $$
declare n int;
begin
  select count(*) into n from public.pos_audit_log where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  assert n>=5,'POS audit trail must capture mutations';
end $$;

select 'POS_SECURITY_INTEGRITY_OK' as result;
