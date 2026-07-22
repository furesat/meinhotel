-- Hardening regression proof for migration 202607170003. Run by
-- tests/pms-reservation-integration.test.ts against a freshly-applied local
-- PostgreSQL (harness + migrations + seed). Every DO block RAISEs on failure.
-- Proves: DRAFT guest-card date sync, registration_locked on locked history,
-- history-safe room clearing (archive, never cascade-delete completed/verified),
-- archived stays are non-blocking, correct reassignment, and that hotel policy
-- is derived from settings inside the transaction — never from RPC arguments.
\set ON_ERROR_STOP on

-- H1: moving dates updates EVERY DRAFT guest card in the same transaction.
DO $$
declare r jsonb; v uuid; badcards int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2030-01-10','2030-01-12',2,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001',
    null, '[{"guest_id":"a9111111-0000-0000-0000-000000000002"}]'::jsonb);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null); -- 2 DRAFT cards
  assert (select count(*) from public.guest_cards where reservation_id=v and completion_status='DRAFT')=2, 'H1 setup cards';
  -- extend departure by two days
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000101', '2030-01-10', '2030-01-14', false);
  select count(*) into badcards from public.guest_cards
    where reservation_id=v and (arrival_date<>'2030-01-10' or departure_date<>'2030-01-14');
  assert badcards=0, 'H1 DRAFT cards not synced, mismatching='||badcards;
  assert (select check_out from public.reservations where id=v)='2030-01-14', 'H1 reservation date';
  assert (select check_out from public.room_stays where reservation_id=v and status in ('reserved','in_house'))='2030-01-14', 'H1 stay date';
  raise notice 'H1 move dates → all DRAFT cards synced atomically PASS';
end $$;

-- H3/H2: moving dates with a COMPLETED card → registration_locked, nothing changes.
DO $$
declare r jsonb; v uuid; ci date; co date; scin date; scout date;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000102';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2030-02-10','2030-02-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  update public.guest_cards set completion_status='COMPLETED', completed_at=now() where reservation_id=v;
  begin
    perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
      'a0111111-0000-0000-0000-000000000102', '2030-02-10', '2030-02-15', false);
    assert false, 'H3 expected registration_locked';
  exception when others then
    assert sqlstate='PT425', 'H3 sqlstate='||sqlstate;
  end;
  select check_in, check_out into ci, co from public.reservations where id=v;
  select check_in, check_out into scin, scout from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  assert ci='2030-02-10' and co='2030-02-12', 'H3 reservation dates changed';
  assert scin='2030-02-10' and scout='2030-02-12', 'H3 stay dates changed';
  assert (select departure_date from public.guest_cards where reservation_id=v)='2030-02-12', 'H3 card date changed';
  assert (select departure_date from public.stay_guests where reservation_id=v and occupant_status<>'REMOVED')='2030-02-12', 'H3 occupant date changed';
  raise notice 'H3 move dates with COMPLETED card → registration_locked, nothing changed PASS';
end $$;

-- H4: moving dates with a VERIFIED card → registration_locked, nothing changes.
DO $$
declare r jsonb; v uuid; co date;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2030-03-10','2030-03-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  update public.guest_cards set completion_status='VERIFIED', verified_at=now() where reservation_id=v;
  begin
    perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
      'a0111111-0000-0000-0000-000000000101', '2030-03-09', '2030-03-12', false);
    assert false, 'H4 expected registration_locked';
  exception when others then
    assert sqlstate='PT425', 'H4 sqlstate='||sqlstate;
  end;
  assert (select check_in from public.reservations where id=v)='2030-03-10', 'H4 reservation date changed';
  raise notice 'H4 move dates with VERIFIED card → registration_locked, nothing changed PASS';
end $$;

-- H5/H6: clearing a room never deletes a VERIFIED card; the blocked clear
--        leaves reservation, stay, occupants and card unchanged.
DO $$
declare r jsonb; v uuid; sgid uuid; rid uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000102';
  -- confirmed (pre-arrival) reservation, room assigned
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2030-04-10','2030-04-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  -- simulate an early VERIFIED registration on the primary occupant
  select id into sgid from public.stay_guests where reservation_id=v and role='PRIMARY' and occupant_status<>'REMOVED';
  select id into rid from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id,
    legal_first_name, legal_last_name, arrival_date, departure_date, completion_status, verified_at)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', v, rid, sgid, 'a9111111-0000-0000-0000-000000000001',
    'Ada','Lovelace','2030-04-10','2030-04-12','VERIFIED', now());
  begin
    perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v, null, null,null, false);
    assert false, 'H5 expected registration_locked';
  exception when others then
    assert sqlstate='PT425', 'H5 sqlstate='||sqlstate;
  end;
  -- H5: card survives; H6: everything unchanged.
  assert (select count(*) from public.guest_cards where reservation_id=v and completion_status='VERIFIED')=1, 'H5 verified card destroyed';
  assert (select room_id from public.reservations where id=v)='a0111111-0000-0000-0000-000000000102', 'H6 reservation room changed';
  assert (select count(*) from public.room_stays where reservation_id=v and status in ('reserved','in_house'))=1, 'H6 active stay changed';
  assert (select count(*) from public.stay_guests where reservation_id=v and occupant_status<>'REMOVED')=1, 'H6 occupants changed';
  raise notice 'H5/H6 clear blocked by VERIFIED card → nothing deleted or changed PASS';
end $$;

-- H7: archived historical stays do not block room availability.
DO $$
declare r jsonb; v1 uuid; v2 uuid; sgid uuid; rid uuid; archived int;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  -- R1 on 101/dates with a DRAFT card, then cleared → archived (non-blocking).
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2030-05-10','2030-05-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v1 := (r->>'reservation_id')::uuid;
  select id into sgid from public.stay_guests where reservation_id=v1 and role='PRIMARY';
  select id into rid from public.room_stays where reservation_id=v1 and status in ('reserved','in_house');
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id,
    arrival_date, departure_date, completion_status)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', v1, rid, sgid, 'a9111111-0000-0000-0000-000000000001',
    '2030-05-10','2030-05-12','DRAFT');
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v1, null, null,null, false);
  select count(*) into archived from public.room_stays where reservation_id=v1 and status='archived';
  assert archived=1, 'H7 stay not archived (should preserve DRAFT card)';
  assert (select count(*) from public.room_stays where reservation_id=v1 and status in ('reserved','in_house'))=0, 'H7 archived still active';
  -- R2 on the SAME room + dates must be allowed (archived does not block).
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2030-05-10','2030-05-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000002', null, null);
  v2 := (r->>'reservation_id')::uuid;
  assert (select count(*) from public.room_stays where reservation_id=v2 and status in ('reserved','in_house'))=1, 'H7 R2 active stay missing';
  raise notice 'H7 archived historical stay does not block availability PASS';
end $$;

-- H8: reassigning a cleared reservation creates the correct active stay and never
--     reuses an archived stay for a DIFFERENT placement (reuses only exact match).
DO $$
declare r jsonb; v uuid; sgid uuid; rid uuid; act int; arch int; active_room uuid;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.rooms set housekeeping_status='clean' where id in ('a0111111-0000-0000-0000-000000000101','a0111111-0000-0000-0000-000000000102');
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed','2030-06-10','2030-06-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  select id into sgid from public.stay_guests where reservation_id=v and role='PRIMARY';
  select id into rid from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  insert into public.guest_cards (hotel_id, reservation_id, room_stay_id, stay_guest_id, guest_profile_id,
    arrival_date, departure_date, completion_status)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', v, rid, sgid, 'a9111111-0000-0000-0000-000000000001',
    '2030-06-10','2030-06-12','DRAFT');
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v, null, null,null, false); -- archive 101
  -- reassign to a DIFFERENT room (102): must create a NEW active stay, not reuse 101 archive.
  perform public.set_pms_reservation_placement('aaaaaaaa-0000-0000-0000-00000000000a', v,
    'a0111111-0000-0000-0000-000000000102', null,null, false);
  select count(*) into act from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  select room_id into active_room from public.room_stays where reservation_id=v and status in ('reserved','in_house');
  select count(*) into arch from public.room_stays where reservation_id=v and status='archived';
  assert act=1, 'H8 want 1 active stay got '||act;
  assert active_room='a0111111-0000-0000-0000-000000000102', 'H8 active stay used the wrong (archived) room';
  assert arch=1, 'H8 archived 101 stay lost';
  raise notice 'H8 reassign after clear → new active stay, archived not reused PASS';
end $$;

-- H9: an authenticated caller cannot bypass the inspection requirement (no flag exists).
DO $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.hotels set settings = jsonb_build_object('require_inspection_before_sellable', true)
    where id='aaaaaaaa-0000-0000-0000-00000000000a';
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101'; -- NOT inspected
  begin
    r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
      'confirmed','2030-07-10','2030-07-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000001', null, null);
    assert false, 'H9 expected room_not_sellable';
  exception when others then
    assert sqlstate='PT411', 'H9 sqlstate='||sqlstate;
  end;
  update public.hotels set settings='{}'::jsonb where id='aaaaaaaa-0000-0000-0000-00000000000a';
  raise notice 'H9 caller cannot bypass inspection requirement (settings-derived) PASS';
end $$;

-- H10: an authenticated caller cannot disable duplicate-reservation / duplicate-guest.
DO $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.hotels set settings = jsonb_build_object('hotelDefinition', jsonb_build_object(
    'reservationOther', jsonb_build_object('resCatchDuplicate', true),
    'guest', jsonb_build_object('gDupEmail', true)))
    where id='aaaaaaaa-0000-0000-0000-00000000000a';
  -- duplicate reservation
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed','2030-08-10','2030-08-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2030-08-11','2030-08-13',1,0,null,'overnight',null,null,null,null,null,null,null,
      'a9111111-0000-0000-0000-000000000001', null, null);
    assert false, 'H10 expected duplicate_reservation';
  exception when others then
    assert sqlstate='PT423', 'H10 dup-reservation sqlstate='||sqlstate;
  end;
  -- duplicate guest by e-mail
  update public.guests set email='dup@example.com' where id='a9111111-0000-0000-0000-000000000002';
  begin
    perform public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', null,
      'confirmed','2030-09-10','2030-09-12',1,0,null,'overnight',null,null,null,null,null,null,null,
      null, '{"first_name":"Zed","last_name":"New","email":"dup@example.com"}'::jsonb, null);
    assert false, 'H10 expected duplicate_guest';
  exception when others then
    assert sqlstate='PT422', 'H10 dup-guest sqlstate='||sqlstate;
  end;
  update public.hotels set settings='{}'::jsonb where id='aaaaaaaa-0000-0000-0000-00000000000a';
  raise notice 'H10 caller cannot disable duplicate policies (settings-derived) PASS';
end $$;

-- H12: checkout housekeeping behavior comes from settings (auto_dirty off → not dirty).
DO $$
declare r jsonb; v uuid; hk text;
begin
  perform set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
  update public.hotels set settings = jsonb_build_object('auto_dirty_on_checkout', false)
    where id='aaaaaaaa-0000-0000-0000-00000000000a';
  update public.rooms set housekeeping_status='inspected' where id='a0111111-0000-0000-0000-000000000102';
  r := public.create_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102',
    'confirmed','2030-10-10','2030-10-12',1,0,null,'overnight',null,null,null,null,null,null,null,
    'a9111111-0000-0000-0000-000000000001', null, null);
  v := (r->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, 'checked_in', null, null);
  -- checked_out only through checkout_reservation (direct transition is rejected).
  perform public.checkout_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v, false, null);
  select housekeeping_status into hk from public.rooms where id='a0111111-0000-0000-0000-000000000102';
  assert hk<>'dirty', 'H12 room was dirtied despite auto_dirty=false, hk='||hk;
  update public.hotels set settings='{}'::jsonb where id='aaaaaaaa-0000-0000-0000-00000000000a';
  raise notice 'H12 checkout housekeeping comes from settings PASS';
end $$;

-- H13: the real function privilege matrix matches the migration.
DO $$
declare bad text := '';
  rpc text;
  hlp text;
begin
  foreach rpc in array array[
    'create_pms_reservation','update_pms_reservation','set_pms_reservation_placement',
    'transition_pms_reservation','add_pms_reservation_guest','remove_pms_reservation_guest'] loop
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                   where n.nspname='public' and p.proname=rpc
                     and has_function_privilege('authenticated', p.oid, 'execute')
                     and not has_function_privilege('anon', p.oid, 'execute')
                     and not has_function_privilege('service_role', p.oid, 'execute')) then
      bad := bad || ' RPC:' || rpc;
    end if;
  end loop;
  foreach hlp in array array[
    'pms_find_or_create_guest','pms_rebuild_reservation_stay','pms_assert_room_sellable',
    'pms_ensure_guest_card','pms_get_reservation_policy','pms_require_hotel_member'] loop
    if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
               where n.nspname='public' and p.proname=hlp
                 and (has_function_privilege('authenticated', p.oid, 'execute')
                   or has_function_privilege('anon', p.oid, 'execute'))) then
      bad := bad || ' HELPER:' || hlp;
    end if;
  end loop;
  assert bad='', 'H13 privilege matrix wrong:'||bad;
  raise notice 'H13 function privilege matrix matches migration PASS';
end $$;

\echo 'ALL HISTORY+POLICY DO-BLOCK TESTS COMPLETED'
