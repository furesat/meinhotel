-- Ferienwohnungen phase 1 (20260929120000_vacation_rentals.sql).
\set ON_ERROR_STOP on

do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  owner_a uuid := '11111111-0000-0000-0000-000000000001';
  prop uuid; feed uuid; caught boolean; res_id uuid;
begin
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  insert into public.vr_properties (hotel_id, name, city, vienna_day_cap) values (ha, 'Haus am See', 'Wien', true) returning id into prop;
  update public.rooms set vr_property_id = prop where id = 'a0111111-0000-0000-0000-000000000101';

  -- a property of another hotel cannot be attached (same-hotel composite FK)
  caught := false;
  begin
    perform set_config('request.jwt.claim.sub', '', true);
    update public.rooms set vr_property_id = prop where id = 'b0111111-0000-0000-0000-000000000201';
  exception when foreign_key_violation then caught := true; end;
  assert caught, 'VR1 cross-hotel property link rejected';

  -- feeds are https only
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  caught := false;
  begin
    insert into public.vr_ical_feeds (hotel_id, room_id, url) values (ha, 'a0111111-0000-0000-0000-000000000101', 'http://example.com/cal.ics');
  exception when check_violation then caught := true; end;
  assert caught, 'VR2 plain http feed rejected';
  insert into public.vr_ical_feeds (hotel_id, room_id, label, url)
  values (ha, 'a0111111-0000-0000-0000-000000000101', 'Airbnb', 'https://www.airbnb.com/calendar/ical/1.ics') returning id into feed;

  -- an imported channel booking is a block of kind 'channel', unique per feed event
  insert into public.room_blocks (hotel_id, room_id, start_date, end_date, kind, reason, source_feed_id, external_uid)
  values (ha, 'a0111111-0000-0000-0000-000000000101', '2031-07-01', '2031-07-05', 'channel', 'Airbnb: Reserved', feed, 'uid-1');
  caught := false;
  begin
    insert into public.room_blocks (hotel_id, room_id, start_date, end_date, kind, reason, source_feed_id, external_uid)
    values (ha, 'a0111111-0000-0000-0000-000000000101', '2031-07-01', '2031-07-05', 'channel', 'dup', feed, 'uid-1');
  exception when unique_violation then caught := true; end;
  assert caught, 'VR3 same channel event imported once';

  -- the PMS conflict check honours it
  assert public.pms_room_has_conflict(ha, 'a0111111-0000-0000-0000-000000000101', '2031-07-03', '2031-07-06', null), 'VR4 channel block blocks the apartment';
  raise notice 'PASS VR portfolio, https feeds, channel blocks';
end $$;

-- The public booking engine counts channel blocks as sold inventory: with both
-- sellable rooms of the type taken (one channel booking, one reservation) the
-- race-safe create_public_booking refuses.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  plan uuid := 'a7000000-0000-0000-0000-0000000000f1';
  caught boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.rate_plans (id, hotel_id, name, code) values (plan, ha, 'VR plan', 'VRP') on conflict do nothing;
  insert into public.reservations (hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (ha, 'a0111111-0000-0000-0000-000000000102', 'a9111111-0000-0000-0000-000000000001', 'confirmed', '2031-07-01', '2031-07-05', 1, 0, 'overnight');
  begin
    perform public.create_public_booking(ha, 'a1111111-0000-0000-0000-000000000001', plan, null, '2031-07-02', '2031-07-04', 1, 0, 'confirmed',
      null, null, null, null, null, null, 'Web', 'Guest', 'web@example.com', null, null);
  exception when raise_exception then caught := sqlerrm = 'booking_sold_out'; end;
  assert caught, 'VR5 channel-booked apartment is not sold again online';
  raise notice 'PASS VR public booking respects channel bookings';
end $$;

-- Export tokens: 40 hex, readable by front office but writable only by owner/manager.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  caught boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', true);
  begin
    insert into public.vr_ical_exports (hotel_id, room_id, token) values (ha, 'a0111111-0000-0000-0000-000000000101', 'short');
  exception when check_violation then caught := true; end;
  assert caught, 'VR6 token format enforced';
  insert into public.vr_ical_exports (hotel_id, room_id, token) values (ha, 'a0111111-0000-0000-0000-000000000101', repeat('ab', 20));
  raise notice 'PASS VR export tokens';
end $$;
