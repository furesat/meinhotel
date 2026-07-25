-- Reference-definitions admin RLS: proves the owner/manager-only write model
-- from 20260725120000_reference_definitions_admin_rls.sql. Runs on the disposable
-- harness (bootstrap + every migration + seed) under ON_ERROR_STOP=1, as the
-- `authenticated` role with a JWT sub set, so real RLS is enforced. Each check
-- raises `PASS RDn`; the Node harness asserts every one is present.

-- Role members in Hotel A (owner U1 is from the seed).
insert into auth.users (id, email) values
  ('44444444-0000-0000-0000-000000000004','manager@a.example'),
  ('55555555-0000-0000-0000-000000000005','front@a.example'),
  ('66666666-0000-0000-0000-000000000006','house@a.example'),
  ('77777777-0000-0000-0000-000000000007','acct@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','55555555-0000-0000-0000-000000000005','front_office'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','66666666-0000-0000-0000-000000000006','housekeeping'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','77777777-0000-0000-0000-000000000007','accounting')
on conflict do nothing;

grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;

-- RD1: front_office INSERT board_types → blocked by RLS (42501).
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  begin
    insert into public.board_types(hotel_id, code, name) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDBT1','FrontOffice');
    reset role; raise exception 'RD1 FAIL: front_office insert was allowed';
  exception when sqlstate '42501' then raise notice 'PASS RD1';
  end;
  reset role;
end $$;

-- RD2: owner INSERT board_types → allowed.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  insert into public.board_types(hotel_id, code, name) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDBT2','Owner');
  reset role;
  raise notice 'PASS RD2';
end $$;

-- RD3: manager UPDATE board_types → allowed.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  update public.board_types set name = 'Owner v2'
    where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and code='RDBT2';
  reset role;
  raise notice 'PASS RD3';
end $$;

-- RD4: front_office UPDATE board_types → blocked.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  begin
    update public.board_types set name = 'hacked'
      where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and code='RDBT2';
    -- An UPDATE that matches zero visible/writable rows is not an error; verify
    -- the row is unchanged instead.
    reset role;
    if exists (select 1 from public.board_types where code='RDBT2' and name='hacked') then
      raise exception 'RD4 FAIL: front_office update took effect';
    end if;
    raise notice 'PASS RD4';
  exception when sqlstate '42501' then reset role; raise notice 'PASS RD4';
  end;
end $$;

-- RD5: housekeeping INSERT agencies → blocked.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','66666666-0000-0000-0000-000000000006', true);
  begin
    insert into public.agencies(hotel_id, code, name, type) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDAG1','X','agency');
    reset role; raise exception 'RD5 FAIL: housekeeping insert agency allowed';
  exception when sqlstate '42501' then raise notice 'PASS RD5';
  end;
  reset role;
end $$;

-- RD6: owner INSERT agencies → allowed.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  insert into public.agencies(hotel_id, code, name, type) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDAG2','Owner Agency','agency');
  reset role;
  raise notice 'PASS RD6';
end $$;

-- RD7: accounting INSERT markets → blocked.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','77777777-0000-0000-0000-000000000007', true);
  begin
    insert into public.markets(hotel_id, code, name) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDMK1','X');
    reset role; raise exception 'RD7 FAIL: accounting insert market allowed';
  exception when sqlstate '42501' then raise notice 'PASS RD7';
  end;
  reset role;
end $$;

-- RD8: owner INSERT markets → allowed.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  insert into public.markets(hotel_id, code, name) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDMK2','Owner Market');
  reset role;
  raise notice 'PASS RD8';
end $$;

-- RD9: front_office INSERT payment_methods → blocked.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  begin
    insert into public.payment_methods(hotel_id, code, name) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDPM1','X');
    reset role; raise exception 'RD9 FAIL: front_office insert payment method allowed';
  exception when sqlstate '42501' then raise notice 'PASS RD9';
  end;
  reset role;
end $$;

-- RD10: owner INSERT payment_methods → allowed.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  insert into public.payment_methods(hotel_id, code, name) values ('aaaaaaaa-0000-0000-0000-00000000000a','RDPM2','Owner Pay');
  reset role;
  raise notice 'PASS RD10';
end $$;

-- RD11: front_office INSERT tax_rates → blocked.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  begin
    insert into public.tax_rates(hotel_id, name, rate_percent, kind) values ('aaaaaaaa-0000-0000-0000-00000000000a','X',10,'other');
    reset role; raise exception 'RD11 FAIL: front_office insert tax rate allowed';
  exception when sqlstate '42501' then raise notice 'PASS RD11';
  end;
  reset role;
end $$;

-- RD12: owner INSERT tax_rates → allowed.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  insert into public.tax_rates(hotel_id, name, rate_percent, kind) values ('aaaaaaaa-0000-0000-0000-00000000000a','Owner Tax',10,'other');
  reset role;
  raise notice 'PASS RD12';
end $$;

-- RD13: cross-hotel — owner of A INSERT board_types for Hotel B → blocked.
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  begin
    insert into public.board_types(hotel_id, code, name) values ('bbbbbbbb-0000-0000-0000-00000000000b','RDX','CrossHotel');
    reset role; raise exception 'RD13 FAIL: cross-hotel insert allowed';
  exception when sqlstate '42501' then raise notice 'PASS RD13';
  end;
  reset role;
end $$;

-- RD14: front_office may still SELECT definitions (read stays open).
do $$
declare n int;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  select count(*) into n from public.board_types where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  reset role;
  if n < 1 then raise exception 'RD14 FAIL: front_office cannot read definitions'; end if;
  raise notice 'PASS RD14';
end $$;

-- RD15: front_office DELETE board_types → blocked (row remains).
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  delete from public.board_types where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and code='RDBT2';
  reset role;
  if not exists (select 1 from public.board_types where code='RDBT2') then
    raise exception 'RD15 FAIL: front_office delete took effect';
  end if;
  raise notice 'PASS RD15';
end $$;

do $$ begin raise notice 'ALL REFERENCE-DEFINITIONS RLS TESTS COMPLETED'; end $$;
