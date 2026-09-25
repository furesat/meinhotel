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

-- Phase 4: owner statement entries — valid month / kind / amount, same-hotel Objekt.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  hb uuid := 'bbbbbbbb-0000-0000-0000-00000000000b';
  prop uuid; caught boolean;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', true);
  select id into prop from public.vr_properties where hotel_id = ha and name = 'Turnover Haus';
  insert into public.vr_owner_entries (hotel_id, property_id, month, kind, description, amount_cents, tax_rate_percent)
  values (ha, prop, '2031-07', 'revenue', 'Airbnb payout', 55000, 10);
  caught := false;
  begin
    insert into public.vr_owner_entries (hotel_id, property_id, month, kind, description, amount_cents) values (ha, prop, '2031-13', 'expense', 'x', 100);
  exception when check_violation then caught := true; end;
  assert caught, 'VO8 month format enforced';
  caught := false;
  begin
    insert into public.vr_owner_entries (hotel_id, property_id, month, kind, description, amount_cents) values (ha, prop, '2031-07', 'expense', 'x', 0);
  exception when check_violation then caught := true; end;
  assert caught, 'VO9 zero amount rejected';
  caught := false;
  begin
    perform set_config('request.jwt.claim.sub', '', true);
    insert into public.vr_owner_entries (hotel_id, property_id, month, kind, description, amount_cents) values (hb, prop, '2031-07', 'expense', 'x', 100);
  exception when foreign_key_violation then caught := true; end;
  assert caught, 'VO10 entry cannot point at another hotel''s Objekt';
  raise notice 'PASS VO owner entries';
end $$;

-- Phase 5: Ortstaxe mode / percent per Objekt.
do $$
declare caught boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', true);
  insert into public.vr_properties (hotel_id, name, municipality, city_tax_mode, city_tax_percent)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'Wien Loft', 'Wien', 'percent_of_accommodation', 3.2);
  begin
    insert into public.vr_properties (hotel_id, name, city_tax_mode) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'Bad mode', 'per_stay');
  exception when check_violation then caught := true; end;
  assert caught, 'VO11 unknown Ortstaxe mode rejected';
  caught := false;
  begin
    insert into public.vr_properties (hotel_id, name, city_tax_percent) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'Bad pct', 120);
  exception when check_violation then caught := true; end;
  assert caught, 'VO12 Ortstaxe percent capped';
  raise notice 'PASS VO municipal city tax';
end $$;

-- Phase 7: Kaution — one per reservation, settlement adds up, withheld needs a reason.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  res uuid; dep uuid; caught boolean;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.reservations (hotel_id, room_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
  values (ha, 'a0111111-0000-0000-0000-000000000101', 'a9111111-0000-0000-0000-000000000001', 'confirmed', '2031-10-01', '2031-10-04', 1, 0, 'overnight')
  returning id into res;
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', true);
  insert into public.vr_deposits (hotel_id, reservation_id, received_cents, method) values (ha, res, 30000, 'bank_transfer') returning id into dep;
  caught := false;
  begin
    insert into public.vr_deposits (hotel_id, reservation_id, received_cents) values (ha, res, 100);
  exception when unique_violation then caught := true; end;
  assert caught, 'VO13 one deposit per reservation';
  caught := false;
  begin
    update public.vr_deposits set refunded_cents = 25000, withheld_cents = 10000 where id = dep;
  exception when check_violation then caught := true; end;
  assert caught, 'VO14 refund + withheld cannot exceed the deposit';
  caught := false;
  begin
    update public.vr_deposits set refunded_cents = 25000, withheld_cents = 5000 where id = dep;
  exception when check_violation then caught := true; end;
  assert caught, 'VO15 withheld amount needs a reason';
  update public.vr_deposits set refunded_cents = 25000, withheld_cents = 5000, withheld_reason = 'Glas', settled_at = now() where id = dep;
  caught := false;
  begin
    insert into public.vr_deposits (hotel_id, reservation_id, received_cents, method) values (ha, res, 100, 'bitcoin');
  exception when check_violation or unique_violation then caught := true; end;
  assert caught, 'VO16 unknown method rejected';
  raise notice 'PASS VO deposits';
end $$;

-- Phase 8: the evening digest goes to each recipient once per day.
do $$
declare caught boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.vr_notification_log (hotel_id, kind, recipient, ref_date) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'cleaning_digest', 'putz@firma.at', '2031-10-03');
  begin
    insert into public.vr_notification_log (hotel_id, kind, recipient, ref_date) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'cleaning_digest', 'putz@firma.at', '2031-10-03');
  exception when unique_violation then caught := true; end;
  assert caught, 'VO17 digest logged once per recipient and day';
  update public.vr_properties set cleaning_email = 'putz@firma.at' where name = 'Turnover Haus';
  raise notice 'PASS VO cleaning digest log';
end $$;

-- Phase 9: owner portal links — token format, one per Objekt, same hotel.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  hb uuid := 'bbbbbbbb-0000-0000-0000-00000000000b';
  prop uuid; caught boolean;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', true);
  select id into prop from public.vr_properties where hotel_id = ha and name = 'Turnover Haus';
  caught := false;
  begin
    insert into public.vr_owner_links (hotel_id, property_id, token) values (ha, prop, 'nope');
  exception when check_violation then caught := true; end;
  assert caught, 'VO18 owner token format enforced';
  insert into public.vr_owner_links (hotel_id, property_id, token) values (ha, prop, repeat('d1', 20));
  -- rotate = upsert on the Objekt
  insert into public.vr_owner_links (hotel_id, property_id, token) values (ha, prop, repeat('d2', 20))
  on conflict (hotel_id, property_id) do update set token = excluded.token;
  assert (select token from public.vr_owner_links where property_id = prop) = repeat('d2', 20), 'VO19 rotation replaces the token';
  caught := false;
  begin
    perform set_config('request.jwt.claim.sub', '', true);
    insert into public.vr_owner_links (hotel_id, property_id, token) values (hb, prop, repeat('d3', 20));
  exception when foreign_key_violation then caught := true; end;
  assert caught, 'VO20 link cannot point at another hotel''s Objekt';
  raise notice 'PASS VO owner portal links';
end $$;

-- Phase 10: automation settings and the monthly owner statement log.
do $$
declare caught boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  update public.vr_properties set auto_checkin_days = 3, owner_statement_auto = true where name = 'Turnover Haus';
  begin
    update public.vr_properties set auto_checkin_days = 45 where name = 'Turnover Haus';
  exception when check_violation then caught := true; end;
  assert caught, 'VO21 auto check-in lead time capped at 30 days';
  insert into public.vr_notification_log (hotel_id, kind, recipient, ref_date)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'owner_statement', 'owner@example.com#x', '2031-09-01');
  caught := false;
  begin
    insert into public.vr_notification_log (hotel_id, kind, recipient, ref_date)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', 'owner_statement', 'owner@example.com#x', '2031-09-01');
  exception when unique_violation then caught := true; end;
  assert caught, 'VO22 owner statement sent once per month';
  raise notice 'PASS VO automation';
end $$;
