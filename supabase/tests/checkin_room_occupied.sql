-- 20260930210000_checkin_room_still_occupied.sql: no second guest in house in one room.
\set ON_ERROR_STOP on

do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  room uuid := 'a0111111-0000-0000-0000-000000000102';
  first_stay uuid; next_stay uuid; caught boolean := false; err_detail text;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  -- Previous guest: still checked in although the departure date has passed.
  insert into public.reservations (hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (ha, room, 'a9111111-0000-0000-0000-000000000001', 'confirmed', '2019-07-22', '2019-07-29', 1, 0, 'overnight')
  returning id into first_stay;
  update public.reservations set status = 'checked_in' where id = first_stay;
  -- Next guest: dates do not overlap, so the exclusion constraint lets it in.
  insert into public.reservations (hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (ha, room, 'a9111111-0000-0000-0000-000000000002', 'confirmed', '2019-07-31', '2019-08-15', 1, 0, 'overnight')
  returning id into next_stay;
  begin
    update public.reservations set status = 'checked_in' where id = next_stay;
  exception when sqlstate 'PT410' then
    caught := true;
    get stacked diagnostics err_detail = pg_exception_detail;
  end;
  assert caught and err_detail = 'still_occupied', 'CO1 check-in refused while the room is occupied';

  -- Once the previous guest is checked out the next one can check in.
  update public.reservations set status = 'checked_out' where id = first_stay;
  update public.reservations set status = 'checked_in' where id = next_stay;
  assert (select status from public.reservations where id = next_stay) = 'checked_in', 'CO2 check-in after departure';

  -- Other updates of an in-house stay (notes) are not affected.
  update public.reservations set notes = 'late checkout' where id = next_stay;
  -- A stale in-house record from long ago does not lock the room.
  update public.reservations set status = 'checked_out' where id = next_stay;
  insert into public.reservations (hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (ha, room, 'a9111111-0000-0000-0000-000000000001', 'confirmed', '2019-01-02', '2019-01-05', 1, 0, 'overnight')
  returning id into first_stay;
  update public.reservations set status = 'checked_in' where id = first_stay;
  insert into public.reservations (hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (ha, room, 'a9111111-0000-0000-0000-000000000002', 'confirmed', '2019-09-20', '2019-09-25', 1, 0, 'overnight')
  returning id into next_stay;
  update public.reservations set status = 'checked_in' where id = next_stay;
  assert (select status from public.reservations where id = next_stay) = 'checked_in', 'CO3 stale stay ignored';
  raise notice 'PASS CO room occupied check-in';
end $$;
