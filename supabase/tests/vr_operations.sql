-- Ferienwohnungen phases 2–6 (20260930120000_vr_turnover.sql and later).
\set ON_ERROR_STOP on

-- Phase 2: default cleaner on the Objekt, turnover jobs marked by source.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  owner_a uuid := '11111111-0000-0000-0000-000000000001';
  prop uuid; caught boolean := false;
begin
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  insert into public.vr_properties (hotel_id, name, cleaner_user_id, cleaning_contact)
  values (ha, 'Turnover Haus', owner_a, 'Putzfee GmbH +43 1 234') returning id into prop;
  insert into public.housekeeping_assignments (hotel_id, work_date, room_id, assignee_user_id, task_type, source)
  values (ha, '2031-08-01', 'a0111111-0000-0000-0000-000000000101', owner_a, 'departure', 'vr_turnover');
  begin
    insert into public.housekeeping_assignments (hotel_id, work_date, room_id, task_type, source)
    values (ha, '2031-08-02', 'a0111111-0000-0000-0000-000000000101', 'departure', 'other');
  exception when check_violation then caught := true; end;
  assert caught, 'VO1 unknown job source rejected';
  assert (select count(*) from public.housekeeping_assignments where source = 'vr_turnover' and hotel_id = ha) = 1, 'VO2 turnover job stored';
  raise notice 'PASS VO turnover jobs';
end $$;

-- Phase 3: self check-in links — 40-hex token, one per reservation, same hotel.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  hb uuid := 'bbbbbbbb-0000-0000-0000-00000000000b';
  owner_a uuid := '11111111-0000-0000-0000-000000000001';
  res uuid; caught boolean;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.reservations (hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (ha, 'a0111111-0000-0000-0000-000000000101', 'a9111111-0000-0000-0000-000000000001', 'confirmed', '2031-09-01', '2031-09-04', 1, 0, 'overnight')
  returning id into res;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  caught := false;
  begin
    insert into public.vr_checkin_links (hotel_id, reservation_id, token) values (ha, res, 'not-a-token');
  exception when check_violation then caught := true; end;
  assert caught, 'VO3 token format enforced';
  insert into public.vr_checkin_links (hotel_id, reservation_id, token) values (ha, res, repeat('c1', 20));
  caught := false;
  begin
    insert into public.vr_checkin_links (hotel_id, reservation_id, token) values (ha, res, repeat('c2', 20));
  exception when unique_violation then caught := true; end;
  assert caught, 'VO4 one link per reservation';
  caught := false;
  begin
    perform set_config('request.jwt.claim.sub', '', true);
    insert into public.vr_checkin_links (hotel_id, reservation_id, token) values (hb, res, repeat('c3', 20));
  exception when foreign_key_violation then caught := true; end;
  assert caught, 'VO5 link cannot point at another hotel''s reservation';
  raise notice 'PASS VO self check-in links';
end $$;

do $$
declare caught boolean := false;
begin
  begin
    insert into public.vr_properties (hotel_id, name, code_reveal_hours) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'Bad reveal', 500);
  exception when check_violation then caught := true; end;
  assert caught, 'VO6 reveal hours capped at a week';
  assert (select code_reveal_hours from public.vr_properties where name = 'Turnover Haus') = 24, 'VO7 default reveal lead time 24 h';
  raise notice 'PASS VO reveal hours';
end $$;
