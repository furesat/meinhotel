-- Registration + room-history regression proof for migration 202607170004. Run
-- by tests/pms-reservation-integration.test.ts against a freshly-applied local
-- PostgreSQL (harness + migrations + seed). Every DO block RAISEs on failure.
-- Proves: a same-date room change on locked registration is rejected and rolls
-- back (room_change), and exact archived-stay reassignment restores the original
-- occupants + DRAFT cards in place (no duplicates, stable ids, one primary),
-- while a different placement still creates a fresh stay and leaves history alone.
\set ON_ERROR_STOP on

-- R1: same-date room change with a COMPLETED card → PT425 detail room_change,
--     and reservation/room-stay/occupants/cards are unchanged.
DO $$
declare r jsonb; v uuid; sgid uuid; rid uuid; cid uuid; v_det text;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id in ('a0111111-0000-0000-0000-000000000101','a0111111-0000-0000-0000-000000000102');
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2031-01-10','2031-01-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  select id into sgid from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED';
  select id into rid from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id,
    legal_first_name, legal_last_name, arrival_date, departure_date, completion_status, completed_at)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', v, rid, sgid, 'a9111111-0000-0000-0000-000000000001',
    'Ada','Lovelace','2031-01-10','2031-01-12','COMPLETED', now())
  returning id into cid;
  begin
    -- same dates, DIFFERENT room (102)
    perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
      'a0111111-0000-0000-0000-000000000102', null, null, false);
    assert false, 'R1 expected registration_locked';
  exception when others then
    assert sqlstate='PT425', 'R1 sqlstate='||sqlstate;
    get stacked diagnostics v_det = pg_exception_detail;
    assert v_det='room_change', 'R1 detail='||coalesce(v_det,'<null>');
  end;
  -- nothing changed
  assert (select room_id from public.reservations where id=v)='a0111111-0000-0000-0000-000000000101', 'R1 reservation room changed';
  assert (select room_id from public.room_stays where id=rid)='a0111111-0000-0000-0000-000000000101', 'R1 room_stay room changed';
  assert (select count(*) from public.room_stays where reservation_id=v and status in ('reserved','in_house'))=1, 'R1 stay count changed';
  assert (select count(*) from public.stay_guests where reservation_id=v and occupant_status<>'REMOVED')=1, 'R1 occupants changed';
  assert (select completion_status from public.guest_cards where id=cid)='COMPLETED', 'R1 card changed';
  raise notice 'R1 same-date room change with COMPLETED card → PT425 room_change, full rollback PASS';
end $$;

-- R2: same-date room change with a VERIFIED card → PT425.
DO $$
declare r jsonb; v uuid; sgid uuid; rid uuid; v_det text;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id in ('a0111111-0000-0000-0000-000000000101','a0111111-0000-0000-0000-000000000102');
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2031-02-10','2031-02-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  select id into sgid from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED';
  select id into rid from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id,
    arrival_date, departure_date, completion_status, verified_at)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', v, rid, sgid, 'a9111111-0000-0000-0000-000000000001',
    '2031-02-10','2031-02-12','VERIFIED', now());
  begin
    perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
      'a0111111-0000-0000-0000-000000000101', null, null, false);
    assert false, 'R2 expected registration_locked';
  exception when others then
    assert sqlstate='PT425', 'R2 sqlstate='||sqlstate;
    get stacked diagnostics v_det = pg_exception_detail;
    assert v_det='room_change', 'R2 detail='||coalesce(v_det,'<null>');
  end;
  assert (select room_id from public.reservations where id=v)='a0111111-0000-0000-0000-000000000102', 'R2 reservation room changed';
  raise notice 'R2 same-date room change with VERIFIED card → PT425 PASS';
end $$;

-- R3: exact archived-stay reassignment restores occupants + DRAFT cards in place.
DO $$
declare r jsonb; v uuid; rid uuid; sg1 uuid; sg2 uuid; c1 uuid; c2 uuid;
  rid2 uuid; asg1 uuid; asg2 uuid; nprimary int; ncards int; nactive int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  -- primary GA1 + additional GA2 on room 101
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2031-03-10','2031-03-12',2,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001',
    null, '[{"guest_id":"a9111111-0000-0000-0000-000000000002"}]'::jsonb);
  v := (r->>'reservation_id')::uuid;
  select id into rid from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  select id into sg1 from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000001' and occupant_status<>'REMOVED';
  select id into sg2 from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002' and occupant_status<>'REMOVED';
  -- pre-arrival DRAFT registration cards for both occupants
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id, arrival_date, departure_date, completion_status)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', v, rid, sg1, 'a9111111-0000-0000-0000-000000000001','2031-03-10','2031-03-12','DRAFT') returning id into c1;
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id, arrival_date, departure_date, completion_status)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', v, rid, sg2, 'a9111111-0000-0000-0000-000000000002','2031-03-10','2031-03-12','DRAFT') returning id into c2;

  -- clear → archive (DRAFT present), occupants soft-removed
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v, null, null, null, false);
  assert (select status from public.room_stays where id=rid)='archived', 'R3 stay not archived';

  -- reassign the EXACT same room + dates
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000101', '2031-03-10','2031-03-12', false);

  -- (4) same archived room_stay id reused
  select id into rid2 from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  assert rid2=rid, 'R3 archived room_stay id NOT reused: '||rid||' -> '||rid2;
  assert (select count(*) from public.room_stays where reservation_id=v)=1, 'R3 duplicate room_stay created';

  -- (5) original removed stay-guests reactivated, not duplicated
  select id into asg1 from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000001' and occupant_status<>'REMOVED';
  select id into asg2 from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002' and occupant_status<>'REMOVED';
  assert asg1=sg1, 'R3 primary stay_guest duplicated: '||sg1||' -> '||asg1;
  assert asg2=sg2, 'R3 additional stay_guest duplicated: '||sg2||' -> '||asg2;
  select count(*) into nactive from public.stay_guests where reservation_id=v and occupant_status<>'REMOVED';
  assert nactive=2, 'R3 active occupant count='||nactive;

  -- (6) original DRAFT card ids preserved + still attached to the same stay_guests
  assert (select stay_guest_id from public.guest_cards where id=c1)=sg1, 'R3 card c1 detached';
  assert (select stay_guest_id from public.guest_cards where id=c2)=sg2, 'R3 card c2 detached';
  assert (select count(*) from public.guest_cards where reservation_id=v)=2, 'R3 card count changed';

  -- (8) exactly one active primary
  select count(*) into nprimary from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED';
  assert nprimary=1, 'R3 primary count='||nprimary;
  assert (select guest_id from public.stay_guests where id=sg1)='a9111111-0000-0000-0000-000000000001', 'R3 primary guest wrong';
  assert (select role from public.stay_guests where id=sg1)='PRIMARY', 'R3 sg1 not primary';

  -- (7) check-in creates NO duplicate cards
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  select count(*) into ncards from public.guest_cards where reservation_id=v;
  assert ncards=2, 'R3 check-in created duplicate cards, total='||ncards;
  raise notice 'R3 exact reactivation → same stay/occupants/cards reused, no duplicates, one primary PASS';
end $$;

-- R9: reassignment to a DIFFERENT room creates a new active stay and leaves the
--     archived history (stay + card) unchanged; archived cards are not moved.
DO $$
declare r jsonb; v uuid; rid uuid; sgid uuid; cid uuid; rid_new uuid; moved int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id in ('a0111111-0000-0000-0000-000000000101','a0111111-0000-0000-0000-000000000102');
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2031-04-10','2031-04-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  select id into rid from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  select id into sgid from public.stay_guests where reservation_id=v and role='PRIMARY';
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id, arrival_date, departure_date, completion_status)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', v, rid, sgid, 'a9111111-0000-0000-0000-000000000001','2031-04-10','2031-04-12','DRAFT') returning id into cid;
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v, null, null, null, false); -- archive 101
  -- reassign to a DIFFERENT room 102 (same dates)
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000102', '2031-04-10','2031-04-12', false);
  select id into rid_new from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  assert rid_new<>rid, 'R9 reused archived stay for a different room';
  assert (select room_id from public.room_stays where id=rid_new)='a0111111-0000-0000-0000-000000000102', 'R9 new stay wrong room';
  assert (select status from public.room_stays where id=rid)='archived', 'R9 archived stay changed';
  -- archived card stays on the archived stay, not moved to the new placement
  assert (select room_stay_id from public.guest_cards where id=cid)=rid, 'R9 archived card moved to new placement';
  select count(*) into moved from public.guest_cards where room_stay_id=rid_new;
  assert moved=0, 'R9 new placement wrongly has archived cards';
  raise notice 'R9 different-room reassign → new active stay, archived history untouched PASS';
end $$;

\echo 'ALL ROOM-HISTORY DO-BLOCK TESTS COMPLETED'
