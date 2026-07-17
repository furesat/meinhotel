-- Integration proof for the authenticated PMS reservation transaction layer
-- (migration 202607170002). Run by tests/pms-reservation-integration.test.ts
-- against a local PostgreSQL after applying the harness (bootstrap + migrations
-- + seed). Every DO block RAISEs on assertion failure, so the whole script
-- exiting 0 means every invariant / rollback / tenant guard held. This is NEVER
-- run against production — it is a local reproducibility harness only.
\set ON_ERROR_STOP on
\set HA '''aaaaaaaa-0000-0000-0000-00000000000a'''
\set HB '''bbbbbbbb-0000-0000-0000-00000000000b'''
\set U1 '''11111111-0000-0000-0000-000000000001'''
\set R101 '''a0111111-0000-0000-0000-000000000101'''
\set R102 '''a0111111-0000-0000-0000-000000000102'''
\set R103 '''a0111111-0000-0000-0000-000000000103'''
\set RB '''b0111111-0000-0000-0000-000000000201'''
\set GA1 '''a9111111-0000-0000-0000-000000000001'''
\set GA2 '''a9111111-0000-0000-0000-000000000002'''
\set GB '''b9111111-0000-0000-0000-000000000001'''

-- T1: create with room → exactly one room_stay + one active primary occupant.
DO $$
declare r jsonb; v uuid; n int;
begin
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-00000000000a', false); -- wrong sub first
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2026-09-10','2026-09-12',2,0,'note','overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  select count(*) into n from public.room_stays where reservation_id=v; assert n=1, 'T1 room_stays='||n;
  select count(*) into n from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED'; assert n=1, 'T1 primary='||n;
  select room_type_id into v from public.reservations where id=(r->>'reservation_id')::uuid;
  assert v = 'a1111111-0000-0000-0000-000000000001', 'T1 room_type synced';
  raise notice 'T1 create+invariants PASS';
end $$;

-- T2: cross-tenant room rejected (PT403). No guest/reservation left behind.
DO $$
declare g0 int; g1 int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  select count(*) into g0 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','b0111111-0000-0000-0000-000000000201',
      'confirmed','2026-10-10','2026-10-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      null, '{"first_name":"New","last_name":"Person"}'::jsonb, null, false,false,false,false,false);
    assert false, 'T2 expected PT403';
  exception when others then
    assert sqlstate='PT403', 'T2 sqlstate='||sqlstate;
  end;
  select count(*) into g1 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  assert g0=g1, 'T2 orphan guest created';
  raise notice 'T2 cross-tenant room rejected + no orphan PASS';
end $$;

-- T3: change primary guest → exactly one active primary; old primary demoted.
DO $$
declare r jsonb; v uuid; n int; oldp uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2026-11-10','2026-11-12',2,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  -- switch primary to GA2
  perform public.update_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000102','2026-11-10','2026-11-12',2,0,null,'overnight',
    null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000002', null, false,false,false,false,false);
  select count(*) into n from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED'; assert n=1, 'T3 primary count='||n;
  select guest_id into oldp from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED';
  assert oldp='a9111111-0000-0000-0000-000000000002', 'T3 new primary wrong';
  select count(*) into n from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000001' and occupant_status<>'REMOVED';
  assert n=0, 'T3 old primary should be removed (not an additional guest)';
  raise notice 'T3 change primary → single active primary PASS';
end $$;

-- T4: placement assign→move→clear atomically.
DO $$
declare r jsonb; v uuid; n int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed','2026-12-10','2026-12-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  select count(*) into n from public.room_stays where reservation_id=v; assert n=0, 'T4 floating has no stay';
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000101', null,null, false, false);
  select count(*) into n from public.room_stays where reservation_id=v and room_id='a0111111-0000-0000-0000-000000000101'; assert n=1, 'T4 assign';
  -- move dates
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000101', '2026-12-11','2026-12-14', false, false);
  select count(*) into n from public.stay_guests s join public.room_stays rs on rs.id=s.room_stay_id
    where s.reservation_id=v and s.departure_date='2026-12-14' and s.occupant_status<>'REMOVED'; assert n=1, 'T4 occupant dates moved';
  -- clear
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    null, null,null, false, false);
  select count(*) into n from public.room_stays where reservation_id=v; assert n=0, 'T4 clear removes stay';
  raise notice 'T4 placement assign/move/clear PASS';
end $$;

-- T5: check-in → reservation checked_in, all occupants IN_HOUSE + a card each.
DO $$
declare r jsonb; v uuid; n int; cards int; occ int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2027-01-10','2027-01-12',2,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001',
    null, '[{"guest_id":"a9111111-0000-0000-0000-000000000002"}]'::jsonb, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in',
    null,null, false, true, false, false, 'keep');
  assert (select status from public.reservations where id=v)='checked_in', 'T5 status';
  select count(*) into occ from public.stay_guests where reservation_id=v and occupant_status<>'REMOVED';
  select count(*) into n from public.stay_guests where reservation_id=v and occupant_status='IN_HOUSE';
  assert occ=n and occ=2, 'T5 occupants in_house '||occ||'/'||n;
  select count(*) into cards from public.guest_cards where reservation_id=v;
  assert cards=2, 'T5 cards='||cards;
  assert (select status from public.room_stays where reservation_id=v)='in_house', 'T5 room_stay in_house';
  raise notice 'T5 check-in → cards for all occupants PASS';
end $$;

-- T7: room_stay insert failure rolls back reservation + newly created guest.
DO $$
declare r jsonb; v uuid; g0 int; g1 int; res0 int; res1 int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  -- occupy room 102 with a confirmed reservation (creates a reserved stay)
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2027-02-10','2027-02-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  select count(*) into g0 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  select count(*) into res0 from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  -- inquiry create on 102 overlapping: pre-check skipped (not blocking), but the
  -- rebuild room_stay insert hits the reserved/in_house exclusion → 23P01 → rollback.
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
      'inquiry','2027-02-10','2027-02-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      null, '{"first_name":"Ghost","last_name":"Guest"}'::jsonb, null, false,false,false,false,false);
    assert false, 'T7 expected exclusion_violation';
  exception when exclusion_violation then
    null; -- expected
  end;
  select count(*) into g1 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  select count(*) into res1 from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  assert g0=g1, 'T7 orphan guest left: '||g0||'->'||g1;
  assert res0=res1, 'T7 orphan reservation left';
  assert (select count(*) from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and first_name='Ghost')=0, 'T7 ghost guest exists';
  raise notice 'T7 room_stay failure → full rollback (no orphan guest/reservation) PASS';
end $$;

-- T8: duplicate-reservation rule rolls back the newly created guest.
DO $$
declare r jsonb; v uuid; g0 int; g1 int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed','2027-03-10','2027-03-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000002', null, null, false, true, false,false,false);
  select count(*) into g0 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  begin
    -- new guest + catch_duplicate ON + overlapping stay for same *existing* guest:
    -- use existing GA2 as primary again overlapping → duplicate_reservation AFTER
    -- (no new guest here). Instead force new-guest path with a duplicate:
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2027-03-11','2027-03-13',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000002',
      null, '[{"first_name":"Fresh","last_name":"Addl"}]'::jsonb, false, true, false,false,false);
    assert false, 'T8 expected duplicate_reservation';
  exception when others then
    assert sqlstate='PT423', 'T8 sqlstate='||sqlstate;
  end;
  select count(*) into g1 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  assert g0=g1, 'T8 additional guest not rolled back '||g0||'->'||g1;
  assert (select count(*) from public.guests where first_name='Fresh')=0, 'T8 Fresh guest persisted';
  raise notice 'T8 duplicate-reservation → new guest rolled back PASS';
end $$;

-- T9: checkout marks room dirty when configured.
DO $$
declare r jsonb; v uuid; hk text;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2027-04-10','2027-04-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null,null, false, true, false,false,'keep');
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_out', null,null, false, true, false,false,'keep');
  select housekeeping_status into hk from public.rooms where id='a0111111-0000-0000-0000-000000000101';
  assert hk='dirty', 'T9 room hk='||hk;
  assert (select status from public.room_stays where reservation_id=v)='departed', 'T9 stay departed';
  raise notice 'T9 checkout → room dirty PASS';
end $$;

-- T10: cancel sets reason + configured room status together.
DO $$
declare r jsonb; v uuid; hk text; reasonid uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  insert into public.reasons (id, hotel_id, code, name, reason_type, is_active)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-00000000000a', 'NOSHOW', 'No show', 'cancellation', true)
    returning id into reasonid;
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000102';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2027-05-10','2027-05-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'cancelled', reasonid, 'guest called', false, true, true, true, 'dirty');
  assert (select status from public.reservations where id=v)='cancelled', 'T10 status';
  assert (select cancellation_reason_id from public.reservations where id=v)=reasonid, 'T10 reason';
  assert (select cancellation_note from public.reservations where id=v)='guest called', 'T10 note';
  assert (select status from public.room_stays where reservation_id=v)='cancelled', 'T10 stay cancelled';
  select housekeeping_status into hk from public.rooms where id='a0111111-0000-0000-0000-000000000102';
  assert hk='dirty', 'T10 room hk='||hk;
  raise notice 'T10 cancel → reason + room status together PASS';
end $$;

-- T10b: cancel reason required + reasons exist + none provided → rejected.
DO $$
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  declare r jsonb; v uuid;
  begin
    r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2027-05-20','2027-05-22',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
    v := (r->>'reservation_id')::uuid;
    perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'cancelled', null, null, false, true, true, true, 'keep');
    assert false, 'T10b expected PT424';
  exception when others then
    assert sqlstate='PT424', 'T10b sqlstate='||sqlstate;
  end;
  raise notice 'T10b cancel-reason-required enforced PASS';
end $$;

-- T11: add occupant while checked_in → card created immediately.
DO $$
declare r jsonb; v uuid; cards int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2027-06-10','2027-06-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null,null, false, true, false,false,'keep');
  perform public.add_pms_reservation_guest('aaaaaaaa-0000-0000-0000-00000000000a', v, 'a9111111-0000-0000-0000-000000000002');
  select count(*) into cards from public.guest_cards gc join public.stay_guests s on s.id=gc.stay_guest_id
    where gc.reservation_id=v and s.guest_id='a9111111-0000-0000-0000-000000000002';
  assert cards=1, 'T11 added occupant card='||cards;
  raise notice 'T11 add occupant while checked_in → card PASS';
end $$;

-- T12: remove additional guest → occupant REMOVED, completed card preserved.
DO $$
declare r jsonb; v uuid; active int; card_exists int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000102';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2027-07-10','2027-07-12',2,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001',
    null, '[{"guest_id":"a9111111-0000-0000-0000-000000000002"}]'::jsonb, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null,null, false, true, false,false,'keep');
  -- mark the additional guest's card VERIFIED (legal history)
  update public.guest_cards set completion_status='VERIFIED', verified_at=now()
    where reservation_id=v and stay_guest_id in (select id from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002');
  perform public.remove_pms_reservation_guest('aaaaaaaa-0000-0000-0000-00000000000a', v, 'a9111111-0000-0000-0000-000000000002');
  select count(*) into active from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002' and occupant_status<>'REMOVED';
  assert active=0, 'T12 removed occupant still active';
  select count(*) into card_exists from public.guest_cards where reservation_id=v and stay_guest_id in (select id from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002');
  assert card_exists=1, 'T12 verified card destroyed';
  assert (select completion_status from public.guest_cards where reservation_id=v and stay_guest_id in (select id from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002'))='VERIFIED', 'T12 card not verified';
  raise notice 'T12 remove additional guest → occupant removed, verified card preserved PASS';
end $$;

-- T13: cannot remove the primary via the additional-guest action.
DO $$
declare r jsonb; v uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed','2027-08-10','2027-08-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  begin
    perform public.remove_pms_reservation_guest('aaaaaaaa-0000-0000-0000-00000000000a', v, 'a9111111-0000-0000-0000-000000000001');
    assert false, 'T13 expected PT409';
  exception when others then
    assert sqlstate='PT409', 'T13 sqlstate='||sqlstate;
  end;
  raise notice 'T13 cannot remove primary via additional path PASS';
end $$;

-- T14: not a member → forbidden.
DO $$
begin
  perform set_config('request.jwt.claim.sub', '22222222-0000-0000-0000-000000000002', false); -- hotel B owner
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2027-09-10','2027-09-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
    assert false, 'T14 expected PT401';
  exception when others then
    assert sqlstate='PT401', 'T14 sqlstate='||sqlstate;
  end;
  raise notice 'T14 non-member forbidden PASS';
end $$;

-- T15: cross-tenant guest rejected (PT403).
DO $$
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2027-10-10','2027-10-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      'b9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
    assert false, 'T15 expected PT403';
  exception when others then
    assert sqlstate='PT403', 'T15 sqlstate='||sqlstate;
  end;
  raise notice 'T15 cross-tenant guest rejected PASS';
end $$;

-- T16: clear room from checked-in reservation is refused.
DO $$
declare r jsonb; v uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2027-11-10','2027-11-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null, false,false,false,false,false);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null,null, false, true, false,false,'keep');
  begin
    perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v, null, null,null, false, false);
    assert false, 'T16 expected PT409';
  exception when others then
    assert sqlstate='PT409', 'T16 sqlstate='||sqlstate;
  end;
  raise notice 'T16 cannot clear room from checked-in PASS';
end $$;

\echo 'ALL RPC DO-BLOCK TESTS COMPLETED'
