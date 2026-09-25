-- RKSV readiness (20260928120000_rksv_ready.sql): provider credentials are
-- write-only for owner/manager and unreadable by every client role; card
-- counts as a Barumsatz on the POS ledger too.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values ('99999999-0000-0000-0000-0000000000f1', 'front@a.example') on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role)
values ('aaaaaaaa-0000-0000-0000-00000000000a', '99999999-0000-0000-0000-0000000000f1', 'front_office') on conflict do nothing;

do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  owner_a uuid := '11111111-0000-0000-0000-000000000001';
  owner_b uuid := '22222222-0000-0000-0000-000000000002';
  front uuid := '99999999-0000-0000-0000-0000000000f1';
  st jsonb; caught boolean; n int;
begin
  -- front office may not store credentials
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', front::text, true);
  caught := false;
  begin perform public.set_fiscal_provider_credentials(ha, 'secret-1'); exception when insufficient_privilege then caught := true; end;
  assert caught, 'RK1 front office cannot set credentials';
  -- a foreign owner may not either
  perform set_config('request.jwt.claim.sub', owner_b::text, true);
  caught := false;
  begin perform public.set_fiscal_provider_credentials(ha, 'secret-x'); exception when insufficient_privilege then caught := true; end;
  assert caught, 'RK1 foreign owner cannot set credentials';
  -- the owner can; status says configured without revealing the value
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  st := public.set_fiscal_provider_credentials(ha, '  api-key-123  ');
  assert (st->>'configured')::boolean, 'RK2 configured after save';
  assert not (st ? 'credentials'), 'RK2 status never returns the secret';
  -- no client role can read the secret, not even the owner: either the
  -- privilege is missing or RLS (no policies) hides every row
  n := 0;
  begin select count(*) into n from public.fiscal_provider_secrets; exception when insufficient_privilege then n := 0; end;
  assert n = 0, 'RK3 secrets table unreadable for authenticated';
  -- front office can see only the status
  perform set_config('request.jwt.claim.sub', front::text, true);
  st := public.fiscal_provider_status(ha);
  assert (st->>'configured')::boolean, 'RK3 member sees configured flag';
  -- clearing removes it
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  st := public.set_fiscal_provider_credentials(ha, '');
  assert not (st->>'configured')::boolean, 'RK4 cleared';
  reset role;
  assert (select count(*) from public.fiscal_provider_secrets where hotel_id = ha) = 0, 'RK4 row removed';
  raise notice 'PASS RK credentials write-only, owner/manager only, status without secret';
end $$;

-- Card at the bar is fiscalized like cash (no provider here → not_fiscalized).
do $$
declare ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
begin
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.pos_outlets(id,hotel_id,code,name,active) values ('a7000000-0000-0000-0000-0000000000c1',ha,'RKBAR','RK Bar',true) on conflict do nothing;
  insert into public.products(id,hotel_id,code,name,unit_price_gross_cents,price_gross_cents,is_active)
  values ('a8000000-0000-0000-0000-0000000000c1',ha,'RKP1','RK Product',500,500,true) on conflict do nothing;
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', true);
  insert into public.pos_checks(id,hotel_id,outlet_id,table_label,status) values ('a9000000-0000-0000-0000-0000000000c1',ha,'a7000000-0000-0000-0000-0000000000c1','RK1','open');
  insert into public.pos_check_items(hotel_id,check_id,product_id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents)
  values (ha,'a9000000-0000-0000-0000-0000000000c1','a8000000-0000-0000-0000-0000000000c1','x',1,500,0,500);
  update public.pos_checks set status='settled', settlement_method='card', settled_at=now() where id='a9000000-0000-0000-0000-0000000000c1';
  assert (select fiscal_status from public.payments where pos_check_id='a9000000-0000-0000-0000-0000000000c1') = 'not_fiscalized',
    'RK5 POS card payment is a Barumsatz';
  raise notice 'PASS RK POS card fiscal state';
end $$;
