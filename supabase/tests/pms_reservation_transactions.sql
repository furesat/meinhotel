-- Integration proof for the authenticated PMS reservation transaction layer
-- (migrations 202607170002 + 202607170003). Run by
-- tests/pms-reservation-integration.test.ts against a local PostgreSQL after
-- applying the harness (bootstrap + migrations + seed). Every DO block RAISEs on
-- assertion failure, so the whole script exiting 0 means every invariant /
-- rollback / tenant guard held. Policy flags are NO LONGER passed to the RPCs —
-- hotel policy is configured in hotels.settings and derived inside the
-- transaction. NEVER run against production — local reproducibility harness only.
\set ON_ERROR_STOP on

-- T1: create with room → exactly one room_stay + one active primary occupant.
DO $$
declare r jsonb; v uuid; n int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2026-09-10','2026-09-12',2,0,'note','overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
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
      null, '{"first_name":"New","last_name":"Person"}'::jsonb, null);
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
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.update_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000102','2026-11-10','2026-11-12',2,0,null,'overnight',
    null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000002', null);
  select count(*) into n from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED'; assert n=1, 'T3 primary count='||n;
  select guest_id into oldp from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED';
  assert oldp='a9111111-0000-0000-0000-000000000002', 'T3 new primary wrong';
  select count(*) into n from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000001' and occupant_status<>'REMOVED';
  assert n=0, 'T3 old primary should be removed (not an additional guest)';
  raise notice 'T3 change primary → single active primary PASS';
end $$;

-- T4: placement assign→move→clear atomically (no cards → clear hard-deletes).
DO $$
declare r jsonb; v uuid; n int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed','2026-12-10','2026-12-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  select count(*) into n from public.room_stays where reservation_id=v; assert n=0, 'T4 floating has no stay';
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000101', null,null, false);
  select count(*) into n from public.room_stays where reservation_id=v and room_id='a0111111-0000-0000-0000-000000000101'; assert n=1, 'T4 assign';
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000101', '2026-12-11','2026-12-14', false);
  select count(*) into n from public.stay_guests s join public.room_stays rs on rs.id=s.room_stay_id
    where s.reservation_id=v and s.departure_date='2026-12-14' and s.occupant_status<>'REMOVED'; assert n=1, 'T4 occupant dates moved';
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    null, null,null, false);
  select count(*) into n from public.room_stays where reservation_id=v; assert n=0, 'T4 clear (no cards) hard-deletes stay';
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
    null, '[{"guest_id":"a9111111-0000-0000-0000-000000000002"}]'::jsonb);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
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
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2027-02-10','2027-02-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  select count(*) into g0 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  select count(*) into res0 from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
      'inquiry','2027-02-10','2027-02-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      null, '{"first_name":"Ghost","last_name":"Guest"}'::jsonb, null);
    assert false, 'T7 expected exclusion_violation';
  exception when exclusion_violation then
    null;
  end;
  select count(*) into g1 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  select count(*) into res1 from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  assert g0=g1, 'T7 orphan guest left: '||g0||'->'||g1;
  assert res0=res1, 'T7 orphan reservation left';
  assert (select count(*) from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and first_name='Ghost')=0, 'T7 ghost guest exists';
  raise notice 'T7 room_stay failure → full rollback (no orphan guest/reservation) PASS';
end $$;

-- T8: duplicate-reservation rule (derived from settings) rolls back the new guest.
DO $$
declare r jsonb; g0 int; g1 int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.hotels set settings = jsonb_build_object('hotelDefinition', jsonb_build_object('reservationOther', jsonb_build_object('resCatchDuplicate', true)))
    where id='aaaaaaaa-0000-0000-0000-00000000000a';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed','2027-03-10','2027-03-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000002', null, null);
  select count(*) into g0 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2027-03-11','2027-03-13',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000002',
      null, '[{"first_name":"Fresh","last_name":"Addl"}]'::jsonb);
    assert false, 'T8 expected duplicate_reservation';
  exception when others then
    assert sqlstate='PT423', 'T8 sqlstate='||sqlstate;
  end;
  select count(*) into g1 from public.guests where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  assert g0=g1, 'T8 additional guest not rolled back '||g0||'->'||g1;
  assert (select count(*) from public.guests where first_name='Fresh')=0, 'T8 Fresh guest persisted';
  update public.hotels set settings='{}'::jsonb where id='aaaaaaaa-0000-0000-0000-00000000000a';
  raise notice 'T8 duplicate-reservation (settings-derived) → new guest rolled back PASS';
end $$;

-- T9: checkout marks room dirty (auto_dirty default on, no settings needed).
DO $$
declare r jsonb; v uuid; hk text;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2027-04-10','2027-04-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  -- checked_out is reachable ONLY through checkout_reservation (the balance-gated
  -- wrapper that sets the transaction-local marker). A direct transition RPC is
  -- rejected with checkout_must_use_checkout_rpc.
  perform public.checkout_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, false, null);
  select housekeeping_status into hk from public.rooms where id='a0111111-0000-0000-0000-000000000101';
  assert hk='dirty', 'T9 room hk='||hk;
  assert (select status from public.room_stays where reservation_id=v)='departed', 'T9 stay departed';
  raise notice 'T9 checkout → room dirty (settings default) PASS';
end $$;

-- T10: cancel sets reason + configured room status together (settings-derived).
DO $$
declare r jsonb; v uuid; hk text; reasonid uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.hotels set settings = jsonb_build_object('hotelDefinition', jsonb_build_object('reservationOther', jsonb_build_object('resRoomStatusAfterCancel', 'dirty')))
    where id='aaaaaaaa-0000-0000-0000-00000000000a';
  insert into public.reasons (id, hotel_id, code, name, reason_type, is_active)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-00000000000a', 'NOSHOW', 'No show', 'cancellation', true)
    returning id into reasonid;
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000102';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2027-05-10','2027-05-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'cancelled', reasonid, 'guest called');
  assert (select status from public.reservations where id=v)='cancelled', 'T10 status';
  assert (select cancellation_reason_id from public.reservations where id=v)=reasonid, 'T10 reason';
  assert (select cancellation_note from public.reservations where id=v)='guest called', 'T10 note';
  assert (select status from public.room_stays where reservation_id=v)='cancelled', 'T10 stay cancelled';
  select housekeeping_status into hk from public.rooms where id='a0111111-0000-0000-0000-000000000102';
  assert hk='dirty', 'T10 room hk='||hk;
  update public.hotels set settings='{}'::jsonb where id='aaaaaaaa-0000-0000-0000-00000000000a';
  raise notice 'T10 cancel → reason + room status together (settings-derived) PASS';
end $$;

-- T10b: cancel reason required (settings) + reasons exist + none provided → rejected.
DO $$
declare r jsonb; v uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.hotels set settings = jsonb_build_object('hotelDefinition', jsonb_build_object('reservationOther', jsonb_build_object('resDefaultCancelReasonRequired', true)))
    where id='aaaaaaaa-0000-0000-0000-00000000000a';
  insert into public.reasons (id, hotel_id, code, name, reason_type, is_active)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-00000000000a', 'CXL', 'Cancel', 'cancellation', true);
  begin
    r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2027-05-20','2027-05-22',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000001', null, null);
    v := (r->>'reservation_id')::uuid;
    perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'cancelled', null, null);
    assert false, 'T10b expected PT424';
  exception when others then
    assert sqlstate='PT424', 'T10b sqlstate='||sqlstate;
  end;
  update public.hotels set settings='{}'::jsonb where id='aaaaaaaa-0000-0000-0000-00000000000a';
  raise notice 'T10b cancel-reason-required (settings-derived) enforced PASS';
end $$;

-- T11: add occupant while checked_in → card created immediately.
DO $$
declare r jsonb; v uuid; cards int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2027-06-10','2027-06-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  perform public.add_pms_reservation_guest('aaaaaaaa-0000-0000-0000-00000000000a', v, 'a9111111-0000-0000-0000-000000000002');
  select count(*) into cards from public.guest_cards gc join public.stay_guests s on s.id=gc.stay_guest_id
    where gc.reservation_id=v and s.guest_id='a9111111-0000-0000-0000-000000000002';
  assert cards=1, 'T11 added occupant card='||cards;
  raise notice 'T11 add occupant while checked_in → card PASS';
end $$;

-- T12: remove additional guest → occupant REMOVED, VERIFIED card preserved.
DO $$
declare r jsonb; v uuid; active int; card_exists int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000102';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2027-07-10','2027-07-12',2,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001',
    null, '[{"guest_id":"a9111111-0000-0000-0000-000000000002"}]'::jsonb);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  update public.guest_cards set completion_status='VERIFIED', verified_at=now()
    where reservation_id=v and stay_guest_id in (select id from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002');
  perform public.remove_pms_reservation_guest('aaaaaaaa-0000-0000-0000-00000000000a', v, 'a9111111-0000-0000-0000-000000000002');
  select count(*) into active from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002' and occupant_status<>'REMOVED';
  assert active=0, 'T12 removed occupant still active';
  select count(*) into card_exists from public.guest_cards where reservation_id=v and stay_guest_id in (select id from public.stay_guests where reservation_id=v and guest_id='a9111111-0000-0000-0000-000000000002');
  assert card_exists=1, 'T12 verified card destroyed';
  raise notice 'T12 remove additional guest → occupant removed, verified card preserved PASS';
end $$;

-- T13: cannot remove the primary via the additional-guest action.
DO $$
declare r jsonb; v uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed','2027-08-10','2027-08-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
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
  perform set_config('request.jwt.claim.sub', '22222222-0000-0000-0000-000000000002', false);
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2027-09-10','2027-09-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000001', null, null);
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
      'b9111111-0000-0000-0000-000000000001', null, null);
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
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  begin
    perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v, null, null,null, false);
    assert false, 'T16 expected PT409';
  exception when others then
    assert sqlstate='PT409', 'T16 sqlstate='||sqlstate;
  end;
  raise notice 'T16 cannot clear room from checked-in PASS';
end $$;

\echo 'ALL RPC DO-BLOCK TESTS COMPLETED'
