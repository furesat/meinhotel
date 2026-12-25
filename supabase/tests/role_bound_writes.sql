-- Role-bound table writes and server-only booking functions, as real roles.
insert into auth.users (id, email) values
  ('88888888-0000-0000-0000-000000000021','rb-desk@a.example'),
  ('88888888-0000-0000-0000-000000000022','rb-hk@a.example'),
  ('88888888-0000-0000-0000-000000000023','rb-manager@a.example') on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000021','front_office'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000022','housekeeping'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000023','manager') on conflict do nothing;
insert into public.guests (id, hotel_id, first_name, last_name) values
  ('a9222222-0000-0000-0000-000000000021','aaaaaaaa-0000-0000-0000-00000000000a','Rita','Rolle');

create or replace function pg_temp.act_as(p_user text) returns void language sql as
$$ select set_config('request.jwt.claim.sub', p_user, false) $$;

-- Rows a statement really touched; -1 when the database refused it outright.
create or replace function pg_temp.touched(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege then return -1;
end $$;

set role authenticated;
do $$
declare
  hotel constant text := '''aaaaaaaa-0000-0000-0000-00000000000a''';
begin
  perform pg_temp.act_as('88888888-0000-0000-0000-000000000022');
  if pg_temp.touched('update public.hotels set name = ''x'' where id = ' || hotel) > 0 then raise exception 'housekeeping changed the hotel'; end if;
  if pg_temp.touched('update public.guests set last_name = ''x'' where hotel_id = ' || hotel) > 0 then raise exception 'housekeeping changed a guest'; end if;
  if pg_temp.touched('delete from public.guests where hotel_id = ' || hotel) > 0 then raise exception 'housekeeping deleted a guest'; end if;
  if pg_temp.touched('update public.room_types set name = ''x'' where hotel_id = ' || hotel) > 0 then raise exception 'housekeeping changed a room type'; end if;
  if pg_temp.touched('insert into public.products (hotel_id, name) values (' || hotel || ', ''x'')') > 0 then raise exception 'housekeeping added a product'; end if;
  if (select count(*) from public.guests where id = 'a9222222-0000-0000-0000-000000000021') <> 1 then raise exception 'reading must still work'; end if;
  raise notice 'PASS RB1 housekeeping reads, but cannot write hotel, guests or catalogue';

  perform pg_temp.act_as('88888888-0000-0000-0000-000000000021');
  if pg_temp.touched('update public.guests set phone = ''1'' where id = ''a9222222-0000-0000-0000-000000000021''') <> 1 then raise exception 'reception must be able to edit guests'; end if;
  if pg_temp.touched('insert into public.reservation_groups (hotel_id, name) values (' || hotel || ', ''Group'')') <> 1 then raise exception 'reception must be able to add groups'; end if;
  if pg_temp.touched('update public.hotels set name = ''x'' where id = ' || hotel) > 0 then raise exception 'reception changed the hotel'; end if;
  if pg_temp.touched('update public.room_categories set name = ''x'' where hotel_id = ' || hotel) > 0 then raise exception 'reception changed a category'; end if;
  raise notice 'PASS RB2 reception edits guests and groups, not the configuration';

  perform pg_temp.act_as('88888888-0000-0000-0000-000000000023');
  if pg_temp.touched('update public.hotels set name = ''Hotel A'' where id = ' || hotel) <> 1 then raise exception 'a manager must be able to change the hotel'; end if;
  if pg_temp.touched('update public.room_types set name = name where hotel_id = ' || hotel) < 1 then raise exception 'a manager must be able to change room types'; end if;
  if pg_temp.touched('update public.hotels set name = ''x'' where id = ''bbbbbbbb-0000-0000-0000-00000000000b''') > 0 then raise exception 'other hotel changed'; end if;
  perform pg_temp.act_as('11111111-0000-0000-0000-000000000001');
  if pg_temp.touched('delete from public.hotels where id = ' || hotel) > 0 then raise exception 'a hotel must not be deletable through the API'; end if;
  raise notice 'PASS RB3 managers configure their own hotel, nobody deletes one';
end $$;
reset role;

do $$
declare fn record;
begin
  for fn in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('create_public_booking', 'create_website_booking', 'pms_record_occupant_context', 'website_from_prices')
  loop
    if has_function_privilege('anon', fn.oid, 'execute') then raise exception '% is open to visitors', fn.proname; end if;
    if fn.proname <> 'website_from_prices' and has_function_privilege('authenticated', fn.oid, 'execute') then raise exception '% is open to every login', fn.proname; end if;
    if not has_function_privilege('service_role', fn.oid, 'execute') then raise exception '% is closed to the server', fn.proname; end if;
  end loop;
  raise notice 'PASS RB4 booking functions belong to the server';
end $$;

do $$ begin raise notice 'ALL ROLE-BOUND WRITE TESTS COMPLETED'; end $$;
