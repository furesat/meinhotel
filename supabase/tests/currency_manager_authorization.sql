-- Disposable harness ONLY. The transaction is rolled back.
begin;
insert into public.currencies(id,hotel_id,code,is_default,exchange_rate) values
 ('ca000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','XTS',false,2),
 ('ca000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','XUA',false,3),
 ('cb000000-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-00000000000b','XTS',false,2);
update public.currencies set is_default=false where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and is_default;
update public.currencies set is_default=true, exchange_rate=1 where id='ca000000-0000-0000-0000-000000000001';

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005',true);
  if (select count(*) from public.currencies where id in ('ca000000-0000-0000-0000-000000000001','cb000000-0000-0000-0000-000000000001')) <> 1 then
    raise exception 'Currency member read isolation failed';
  end if;
  update public.currencies set exchange_rate=99 where id='ca000000-0000-0000-0000-000000000001';
  if found then raise exception 'Front office changed FX rate'; end if;
  begin
    perform public.set_default_hotel_currency('aaaaaaaa-0000-0000-0000-00000000000a','ca000000-0000-0000-0000-000000000002');
    raise exception 'Front office default switch allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.currencies(hotel_id,code) values ('aaaaaaaa-0000-0000-0000-00000000000a','XDR');
    raise exception 'Front office currency insert allowed';
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'PASS CURRENCY1';
end $$;

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004',true);
  perform public.set_default_hotel_currency('aaaaaaaa-0000-0000-0000-00000000000a','ca000000-0000-0000-0000-000000000002');
  if (select count(*) from public.currencies where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and is_default) <> 1
    or not exists(select 1 from public.currencies where id='ca000000-0000-0000-0000-000000000002' and is_default and exchange_rate=1)
    then raise exception 'Manager switch did not preserve one default'; end if;
  raise notice 'PASS CURRENCY2';
  begin
    perform public.set_default_hotel_currency('aaaaaaaa-0000-0000-0000-00000000000a','cb000000-0000-0000-0000-000000000001');
    raise exception 'Foreign target accepted';
  exception when sqlstate 'P0002' then null;
  end;
  if not exists(select 1 from public.currencies where id='ca000000-0000-0000-0000-000000000002' and is_default)
    then raise exception 'Invalid target removed old default'; end if;
  begin
    perform public.set_default_hotel_currency('bbbbbbbb-0000-0000-0000-00000000000b','cb000000-0000-0000-0000-000000000001');
    raise exception 'Foreign hotel accepted';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS CURRENCY3';
  delete from public.currencies where id='ca000000-0000-0000-0000-000000000002';
  if found then raise exception 'Default currency deletion allowed'; end if;
  reset role;
  raise notice 'PASS CURRENCY4';
end $$;
rollback;
