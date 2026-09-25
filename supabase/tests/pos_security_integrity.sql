-- POS security/integrity regression. Runs after bootstrap + all migrations + seed.
-- The Node harness executes this with ON_ERROR_STOP=1 and asserts PASS PS markers.

insert into auth.users(id,email) values
 ('33333333-0000-0000-0000-000000000003','staff@a.example'),
 ('66666666-0000-0000-0000-000000000006','house@a.example'),
 ('44444444-0000-0000-0000-000000000004','manager@a.example')
on conflict do nothing;
insert into public.hotel_members(hotel_id,user_id,role) values
 ('aaaaaaaa-0000-0000-0000-00000000000a','33333333-0000-0000-0000-000000000003','staff'),
 ('aaaaaaaa-0000-0000-0000-00000000000a','66666666-0000-0000-0000-000000000006','housekeeping'),
 ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager')
on conflict do nothing;

insert into public.pos_outlets(id,hotel_id,code,name,active) values
 ('a7000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','PSBAR','PS Bar',true)
on conflict do nothing;
insert into public.products(id,hotel_id,code,name,unit_price_gross_cents,price_gross_cents,is_active) values
 ('a8000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','PSP1','Secure Product',1000,1000,true)
on conflict do nothing;

grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;

-- PS1 housekeeping cannot create a POS check.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','66666666-0000-0000-0000-000000000006',true);
  begin
    insert into public.pos_checks(id,hotel_id,outlet_id,table_label,status)
    values('a9000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a7000000-0000-0000-0000-000000000001','H1','open');
    reset role; raise exception 'PS1 FAIL: housekeeping opened a check';
  exception when sqlstate '42501' then raise notice 'PASS PS1';
  end;
  reset role;
end $$;

-- PS2 operational staff can open a check, but server controls lifecycle fields.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  insert into public.pos_checks(id,hotel_id,outlet_id,table_label,status,settlement_method)
  values('a9000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','a7000000-0000-0000-0000-000000000001','T2','void','cash');
  reset role;
  if not exists(select 1 from public.pos_checks where id='a9000000-0000-0000-0000-000000000002' and status='open' and settlement_method is null) then
    raise exception 'PS2 FAIL: insert lifecycle was not canonicalized';
  end if;
  raise notice 'PASS PS2';
end $$;

-- PS3 fabricated catalog price/tax/description are replaced from products.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  insert into public.pos_check_items(id,hotel_id,check_id,product_id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents)
  values('aa000000-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','a9000000-0000-0000-0000-000000000002','a8000000-0000-0000-0000-000000000001','HACKED',2,1,99,2);
  reset role;
  if not exists(select 1 from public.pos_check_items where id='aa000000-0000-0000-0000-000000000003'
    and unit_price_gross_cents=1000 and tax_rate_percent=0 and line_gross_cents=2000 and description<>'HACKED') then
    raise exception 'PS3 FAIL: fabricated accounting survived';
  end if;
  raise notice 'PASS PS3';
end $$;

-- PS4 staff cannot create a manual/custom-price line.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  begin
    insert into public.pos_check_items(hotel_id,check_id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents)
    values('aaaaaaaa-0000-0000-0000-00000000000a','a9000000-0000-0000-0000-000000000002','Manual',1,9999,0,9999);
    reset role; raise exception 'PS4 FAIL: staff manual price allowed';
  exception when sqlstate '42501' then raise notice 'PASS PS4';
  end;
  reset role;
end $$;

-- PS5 cash settlement creates the immutable payment ledger atomically.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  update public.pos_checks set status='settled',settlement_method='cash',settled_at=now()
   where id='a9000000-0000-0000-0000-000000000002';
  reset role;
  if not exists(select 1 from public.payments where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a'
    and pos_check_id='a9000000-0000-0000-0000-000000000002' and type='charge' and method='cash' and amount_cents=2000) then
    raise exception 'PS5 FAIL: settled check has no matching payment';
  end if;
  raise notice 'PASS PS5';
end $$;

-- PS6 a settled check cannot be reopened/edited.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  begin
    update public.pos_checks set status='open' where id='a9000000-0000-0000-0000-000000000002';
    reset role; raise exception 'PS6 FAIL: closed check reopened';
  exception when sqlstate 'PT409' then raise notice 'PASS PS6';
  end;
  reset role;
end $$;

-- PS7 one active check per outlet/table label.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  insert into public.pos_checks(id,hotel_id,outlet_id,table_label)
  values('a9000000-0000-0000-0000-000000000007','aaaaaaaa-0000-0000-0000-00000000000a','a7000000-0000-0000-0000-000000000001','DUP');
  begin
    insert into public.pos_checks(id,hotel_id,outlet_id,table_label)
    values('a9000000-0000-0000-0000-000000000008','aaaaaaaa-0000-0000-0000-00000000000a','a7000000-0000-0000-0000-000000000001',' dup ');
    reset role; raise exception 'PS7 FAIL: duplicate open table allowed';
  exception when unique_violation then raise notice 'PASS PS7';
  end;
  reset role;
end $$;

-- PS8 voids always retain a reason marker for the audit snapshot.
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  update public.pos_checks set status='void' where id='a9000000-0000-0000-0000-000000000007';
  reset role;
  if not exists(select 1 from public.pos_checks where id='a9000000-0000-0000-0000-000000000007'
    and void_reason='operator_void_no_reason_supplied') then
    raise exception 'PS8 FAIL: void reason marker missing';
  end if;
  raise notice 'PASS PS8';
end $$;

-- PS9 check/item activity is present in durable audit history.
do $$ begin
  if (select count(*) from public.pos_audit_log where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a') < 5 then
    raise exception 'PS9 FAIL: audit trail incomplete';
  end if;
  raise notice 'PASS PS9';
end $$;

-- PS10 cash at the bar for a room-linked check is NOT a payment on the room bill.
do $$
declare v_res uuid := 'a9100000-0000-0000-0000-000000000010';
begin
  perform set_config('request.jwt.claim.sub','',true);
  insert into public.reservations (id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
  values (v_res,'aaaaaaaa-0000-0000-0000-00000000000a',null,'a9111111-0000-0000-0000-000000000001','confirmed','2001-03-01','2001-03-03',1,0,'overnight');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','33333333-0000-0000-0000-000000000003',true);
  insert into public.pos_checks(id,hotel_id,outlet_id,table_label,status,reservation_id)
  values('a9000000-0000-0000-0000-000000000010','aaaaaaaa-0000-0000-0000-00000000000a','a7000000-0000-0000-0000-000000000001','T10','open',v_res);
  insert into public.pos_check_items(hotel_id,check_id,product_id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents)
  values('aaaaaaaa-0000-0000-0000-00000000000a','a9000000-0000-0000-0000-000000000010','a8000000-0000-0000-0000-000000000001','x',1,1000,0,1000);
  update public.pos_checks set status='settled',settlement_method='cash',settled_at=now()
   where id='a9000000-0000-0000-0000-000000000010';
  reset role;
  if not exists(select 1 from public.payments where pos_check_id='a9000000-0000-0000-0000-000000000010' and method='cash' and amount_cents=1000) then
    raise exception 'PS10 FAIL: no ledger row';
  end if;
  if exists(select 1 from public.payments where pos_check_id='a9000000-0000-0000-0000-000000000010' and reservation_id is not null) then
    raise exception 'PS10 FAIL: bar cash counted as a payment on the reservation';
  end if;
  raise notice 'PASS PS10';
end $$;

do $$ begin
  raise notice 'ALL POS SECURITY INTEGRITY TESTS COMPLETED';
end $$;
