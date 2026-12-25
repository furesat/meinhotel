-- The price accepted online is stored with the PMS reservation — real database
-- proof for create_website_booking / record_website_booking_price.
insert into public.rate_plans (id, hotel_id, name, code, meal_plan, pricing_model, active) values
  ('ab111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','Frühstück','WEB','breakfast','PER_ROOM',true);

create or replace function pg_temp.book(p_key text, p_from date, p_nights jsonb, p_status text default 'confirmed', p_extras jsonb default '[]') returns uuid
language sql as $$
  select (public.create_website_booking(
    'aaaaaaaa-0000-0000-0000-00000000000a', p_key, 'de', p_from, p_from + 2, 2, '[]',
    jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('room_type_id','a1111111-0000-0000-0000-000000000001','rate_plan_id','ab111111-0000-0000-0000-000000000001',
      'room_label','Standard','rate_label','BB','adults',2,'child_ages','[]'::jsonb,'total_cents',25000,'tax_cents',0,'nights',p_nights))),
    p_extras, '{"first_name":"Mia","last_name":"Web","email":"mia@example.com","phone":"1"}',
    '{"currency":"EUR","rooms_total_cents":25000,"total_cents":25000}', 'pay_at_hotel', p_status, '{}', '{}'
  )->'reservation_ids'->>0)::uuid
$$;

create or replace function pg_temp.nights(p_from date, p_first integer, p_second integer) returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('stay_date',p_from,'original_base_cents',p_first,'discount_cents',0,'tax_cents',0,'final_cents',p_first),
    jsonb_build_object('stay_date',p_from + 1,'original_base_cents',p_second + 500,'discount_cents',500,'tax_cents',0,'final_cents',p_second))
$$;

do $$
declare d date := current_date + 40; r uuid; again uuid; p public.reservation_pricing%rowtype;
begin
  r := pg_temp.book('k1', d, pg_temp.nights(d, 12000, 13000), 'confirmed', '[{"code":"PARK","label":"Parkplatz","quantity":2,"unit_price_cents":750,"total_cents":1500}]');
  select * into p from public.reservation_pricing where reservation_id = r;
  if p.total_cents is distinct from 25000 or p.discount_cents <> 500 or p.pricing_status <> 'confirmed' then raise exception 'accepted price not stored: %', to_jsonb(p); end if;
  if (select array_agg(final_cents order by stay_date) from public.reservation_night_prices where reservation_id = r and posting_status = 'unposted') <> array[12000,13000] then raise exception 'nights not stored'; end if;
  if (select notes from public.reservations where id = r) not like '%Extras: Parkplatz x2 (15.00 EUR)%' then raise exception 'extras note: %', (select notes from public.reservations where id = r); end if;
  raise notice 'PASS WP1 accepted price stored per night, extras named with amount';

  again := pg_temp.book('k1', d, pg_temp.nights(d, 12000, 13000));
  if again <> r or (select count(*) from public.reservation_night_prices where reservation_id = r) <> 2 then raise exception 'a repeated submit changed the price'; end if;
  raise notice 'PASS WP2 repeated submit writes nothing';

  r := pg_temp.book('k2', d + 10, null);
  if r is null or exists (select 1 from public.reservation_pricing where reservation_id = r) then raise exception 'older app version'; end if;
  r := pg_temp.book('k3', d + 20, pg_temp.nights(d + 20, 1, 1));
  if r is null or exists (select 1 from public.reservation_pricing where reservation_id = r) then raise exception 'a breakdown that does not add up must not be stored'; end if;
  raise notice 'PASS WP3 missing or wrong breakdown keeps the booking, stores no price';

  r := pg_temp.book('k4', d + 30, pg_temp.nights(d + 30, 12000, 13000), 'inquiry');
  if (select pricing_status from public.reservation_pricing where reservation_id = r) <> 'draft' then raise exception 'an inquiry is no agreement'; end if;
  raise notice 'PASS WP4 inquiry stays a draft price';

  if has_function_privilege('authenticated', 'public.record_website_booking_price(uuid,uuid,uuid,text,integer,boolean,jsonb)', 'execute')
    or has_function_privilege('anon', 'public.record_website_booking_price(uuid,uuid,uuid,text,integer,boolean,jsonb)', 'execute') then
    raise exception 'browser roles must not call it'; end if;
  raise notice 'PASS WP5 not callable from the browser';
end $$;
\echo ALL WEBSITE-PRICE TESTS COMPLETED
