-- Real PostgreSQL proof for reservation OCCUPANT CONTEXT persistence
-- (migration 20260725130000). Run by tests/pms-reservation-integration.test.ts
-- against a throwaway database after every migration is applied.
--
-- Covers: context persistence (role/kind/ordinal/slot/age/stay nationality+dob),
-- stay-context vs profile separation, primary stay contact, kind→stay_guests
-- mirroring, child-age never fabricated, reload reconstruction ordering, atomic
-- rollback on an injected failure, and the DB integrity constraints.

\set ON_ERROR_STOP on

-- Act as the seeded hotel-A owner for every SECURITY DEFINER RPC call.
select set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);

-- ── O1: persistence + kind→stay_guests mirroring ─────────────────────────────
do $$
declare
  v_res uuid;
  v_child uuid;
  r record;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2045-01-10', date '2045-01-12', 3, 1, null, 'overnight',
    null, null, null, null, null, null, null,
    'a9111111-0000-0000-0000-000000000001',
    '{"nationality":"TR"}'::jsonb,
    ('[' ||
      '{"guest_id":"a9111111-0000-0000-0000-000000000002","kind":"adult","ordinal":1,"slot_key":"adult-1","nationality":"DE"},' ||
      '{"guest_id":null,"kind":"adult","ordinal":2,"slot_key":"adult-2"},' ||
      '{"first_name":"Mini","last_name":"Kind","kind":"child","ordinal":0,"slot_key":"child-0","age_at_checkin":6,"nationality":"TR","date_of_birth":"2038-06-01"}' ||
    ']')::jsonb
  ))->>'reservation_id';

  -- Primary occupant row.
  select * into r from public.reservation_occupants where reservation_id = v_res and role = 'primary';
  if r.slot_key <> 'adult-0' or r.kind <> 'adult' or r.ordinal <> 0 or r.nationality <> 'TR' then
    raise exception 'O1 primary occupant context wrong: %', row_to_json(r);
  end if;

  -- Accompanying adult.
  select * into r from public.reservation_occupants where reservation_id = v_res and slot_key = 'adult-1';
  if r.role <> 'accompanying' or r.kind <> 'adult' or r.ordinal <> 1 or r.nationality <> 'DE' then
    raise exception 'O1 accompanying adult context wrong: %', row_to_json(r);
  end if;

  -- Child with age + stay DOB + nationality.
  select * into r from public.reservation_occupants where reservation_id = v_res and slot_key = 'child-0';
  if r.role <> 'accompanying' or r.kind <> 'child' or r.age_at_checkin <> 6
     or r.nationality <> 'TR' or r.date_of_birth <> date '2038-06-01' then
    raise exception 'O1 child context wrong: %', row_to_json(r);
  end if;
  v_child := r.guest_id;

  -- stay_guests mirrors kind→role and age for the child (CHILD + age set).
  select * into r from public.stay_guests where reservation_id = v_res and guest_id = v_child and occupant_status <> 'REMOVED';
  if r.role <> 'CHILD' or r.age_at_checkin <> 6 then
    raise exception 'O1 stay_guests child mirror wrong: %', row_to_json(r);
  end if;

  raise notice 'O1 occupant context persisted + mirrored onto stay_guests';
end $$;

-- ── O2: stay context never rewrites an existing guest PROFILE ─────────────────
do $$
declare v_nat text;
begin
  -- GA2 (accompanying adult above) carried stay nationality "DE"; its PROFILE
  -- nationality must be UNCHANGED (null from the seed).
  select nationality into v_nat from public.guests where id = 'a9111111-0000-0000-0000-000000000002';
  if v_nat is not null then
    raise exception 'O2 existing accompanying guest profile nationality was overwritten: %', v_nat;
  end if;
  raise notice 'O2 stay-context nationality did not touch the guest profile';
end $$;

-- ── O3: reload reconstruction ordering (Adult1/Adult2/Child1) ─────────────────
do $$
declare v_order text;
begin
  select string_agg(role || ':' || kind || ':' || slot_key, ',' order by (case when kind='adult' then 0 else 1 end), ordinal)
    into v_order
  from public.reservation_occupants ro
  join public.reservations r on r.id = ro.reservation_id
  where r.check_in = date '2045-01-10';
  if v_order <> 'primary:adult:adult-0,accompanying:adult:adult-1,accompanying:adult:adult-2,accompanying:child:child-0' then
    raise exception 'O3 reload order wrong: %', v_order;
  end if;
  raise notice 'O3 reload reconstructs the ordered occupant list';
end $$;

-- ── O4: primary stay contact stored on the occupant row, profile untouched ────
do $$
declare
  v_res uuid;
  r record;
  v_pphone text;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2045-02-10', date '2045-02-12', 1, 0, null, 'overnight',
    null, null, null, null, null, null, null,
    'a9111111-0000-0000-0000-000000000001',
    '{"nationality":"AT","stay_phone":"+90 555 111","stay_email":"stay@x.io"}'::jsonb,
    '[]'::jsonb
  ))->>'reservation_id';
  select * into r from public.reservation_occupants where reservation_id = v_res and role = 'primary';
  if r.phone <> '+90 555 111' or r.email <> 'stay@x.io' or r.nationality <> 'AT' then
    raise exception 'O4 primary stay contact not stored: %', row_to_json(r);
  end if;
  select phone into v_pphone from public.guests where id = 'a9111111-0000-0000-0000-000000000001';
  if v_pphone is not null then
    raise exception 'O4 primary profile phone was overwritten by stay contact: %', v_pphone;
  end if;
  raise notice 'O4 primary stay contact stored as reservation context, profile intact';
end $$;

-- ── O5: atomic rollback on an injected failure (cross-hotel accompanying guest) ─
do $$
declare
  v_before integer;
  v_after integer;
  v_occ integer;
begin
  select count(*) into v_before from public.reservations where hotel_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
  begin
    perform public.create_pms_reservation(
      'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
      'confirmed', date '2045-03-10', date '2045-03-12', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null,
      'a9111111-0000-0000-0000-000000000001',
      null,
      -- Hotel-B guest as an accompanying occupant → pms_assert_same_hotel raises.
      '[{"guest_id":"b9111111-0000-0000-0000-000000000001","kind":"adult","ordinal":1,"slot_key":"adult-1"}]'::jsonb
    );
    raise exception 'O5 cross-hotel accompanying guest should have failed';
  exception when others then
    if not (
      (sqlstate = 'PT403' and position('invalid_tenant_reference' in sqlerrm) > 0)
      or (sqlstate = 'PT400' and sqlerrm = 'occupant_cross_hotel')
    ) then
      raise exception 'O5 unexpected error: % / %', sqlstate, sqlerrm;
    end if;
  end;
  select count(*) into v_after from public.reservations where hotel_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
  select count(*) into v_occ from public.reservation_occupants ro
    join public.reservations r on r.id = ro.reservation_id
    where r.check_in = date '2045-03-10';
  if v_after <> v_before then
    raise exception 'O5 rollback failed: reservation count % -> %', v_before, v_after;
  end if;
  if v_occ <> 0 then
    raise exception 'O5 rollback failed: % orphan occupant rows', v_occ;
  end if;
  raise notice 'O5 injected failure rolled the WHOLE aggregate back (no partial rows)';
end $$;

-- ── O6: a child with an UNKNOWN age is never fabricated ───────────────────────
do $$
declare
  v_res uuid;
  r record;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2045-04-10', date '2045-04-12', 1, 1, null, 'overnight',
    null, null, null, null, null, null, null,
    'a9111111-0000-0000-0000-000000000001', null,
    '[{"first_name":"Ageless","last_name":"Kid","kind":"child","ordinal":0,"slot_key":"child-0"}]'::jsonb
  ))->>'reservation_id';
  select * into r from public.reservation_occupants where reservation_id = v_res and slot_key = 'child-0';
  if r.kind <> 'child' or r.age_at_checkin is not null then
    raise exception 'O6 child age was fabricated: %', row_to_json(r);
  end if;
  -- Its stay_guests row stays ACCOMPANYING (no age) so the child-age constraint holds.
  select * into r from public.stay_guests where reservation_id = v_res and guest_id = r.guest_id and occupant_status <> 'REMOVED';
  if r.role = 'CHILD' and r.age_at_checkin is null then
    raise exception 'O6 CHILD role without an age would violate the constraint';
  end if;
  raise notice 'O6 unknown child age never fabricated; stay_guests stays constraint-safe';
end $$;

-- ── O7: integrity constraints (one primary, unique slot, no duplicate guest) ──
do $$
declare v_res uuid; v_ok boolean;
begin
  select id into v_res from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and check_in=date '2045-01-10';

  -- Second primary rejected.
  begin
    insert into public.reservation_occupants(hotel_id,reservation_id,guest_id,role,kind,ordinal,slot_key)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a9111111-0000-0000-0000-000000000003','primary','adult',0,'adult-9');
    raise exception 'O7 a second primary was allowed';
  exception when unique_violation then null; end;

  -- Duplicate slot rejected.
  begin
    insert into public.reservation_occupants(hotel_id,reservation_id,guest_id,role,kind,ordinal,slot_key)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a9111111-0000-0000-0000-000000000003','accompanying','adult',1,'adult-1');
    raise exception 'O7 a duplicate slot was allowed';
  exception when unique_violation then null; end;

  -- Child-as-primary rejected by the shape check.
  begin
    insert into public.reservation_occupants(hotel_id,reservation_id,guest_id,role,kind,ordinal,slot_key)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a9111111-0000-0000-0000-000000000003','primary','child',0,'child-9');
    raise exception 'O7 a child primary was allowed';
  exception when check_violation then null; end;

  raise notice 'O7 DB constraints hold: one primary, unique slot, no child primary';
end $$;

-- ── O8: unnamed Adult 2 + Child 1 persist and reload without guest links ─────
do $$
declare
  v_res uuid;
  r record;
  v_links integer;
  v_stay_links integer;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2045-05-10', date '2045-05-12', 2, 1, null, 'overnight',
    null, null, null, null, null, null, null,
    'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":null,"kind":"adult","ordinal":1,"slot_key":"adult-1","nationality":"DE"},
      {"guest_id":null,"kind":"child","ordinal":0,"slot_key":"child-0","nationality":"TR","date_of_birth":"2037-05-12","age_at_checkin":8}]'::jsonb
  ))->>'reservation_id';

  select * into r from public.reservation_occupants
  where reservation_id = v_res and slot_key = 'adult-1';
  if r.guest_id is not null or r.kind <> 'adult' or r.ordinal <> 1 or r.nationality <> 'DE' then
    raise exception 'O8 unnamed Adult 2 context wrong: %', row_to_json(r);
  end if;

  select * into r from public.reservation_occupants
  where reservation_id = v_res and slot_key = 'child-0';
  if r.guest_id is not null or r.kind <> 'child' or r.ordinal <> 0
     or r.nationality <> 'TR' or r.date_of_birth <> date '2037-05-12' or r.age_at_checkin <> 8 then
    raise exception 'O8 unnamed Child 1 context wrong: %', row_to_json(r);
  end if;

  select count(*) into v_links from public.reservation_guests where reservation_id = v_res;
  select count(*) into v_stay_links from public.stay_guests where reservation_id = v_res;
  if v_links <> 0 or v_stay_links <> 1 then
    raise exception 'O8 unnamed slots created guest links: reservation_guests %, stay_guests %', v_links, v_stay_links;
  end if;
  raise notice 'O8 unnamed Adult 2 + Child 1 persisted and reloadable without guest links';
end $$;

-- ── O9: PostgreSQL independently rejects malformed modern context payloads ──
do $$
declare
  v_payloads jsonb[] := array[
    '[{"guest_id":null,"kind":"child","ordinal":1,"slot_key":"adult-1"}]'::jsonb,
    '[{"guest_id":null,"kind":"adult","ordinal":2,"slot_key":"adult-1"}]'::jsonb,
    '[{"guest_id":null,"kind":"adult","ordinal":1,"slot_key":"adult-01"}]'::jsonb,
    '[{"guest_id":null,"kind":"adult","ordinal":0,"slot_key":"adult-0"}]'::jsonb,
    '[{"guest_id":null,"kind":"adult","ordinal":1,"slot_key":"adult-1"}]'::jsonb,
    '[{"guest_id":null,"kind":"adult","ordinal":2,"slot_key":"adult-2"}]'::jsonb,
    '[{"guest_id":null,"kind":"adult","ordinal":1,"slot_key":"adult-1"},{"guest_id":null,"kind":"adult","ordinal":1,"slot_key":"adult-1"}]'::jsonb,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","kind":"adult","ordinal":1,"slot_key":"adult-1"},{"guest_id":"a9111111-0000-0000-0000-000000000002","kind":"adult","ordinal":2,"slot_key":"adult-2"}]'::jsonb,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000001","kind":"adult","ordinal":1,"slot_key":"adult-1"}]'::jsonb,
    '[{"guest_id":"b9111111-0000-0000-0000-000000000001","kind":"adult","ordinal":1,"slot_key":"adult-1"}]'::jsonb,
    '[{"guest_id":null,"kind":"child","ordinal":0,"slot_key":"child-0","age_at_checkin":131}]'::jsonb,
    '[{"guest_id":null,"kind":"child","ordinal":0,"slot_key":"child-0","date_of_birth":"2037-02-31"}]'::jsonb
  ];
  v_adults integer[] := array[2,2,2,2,3,2,3,3,2,2,1,1];
  v_children integer[] := array[0,0,0,0,0,0,0,0,0,0,1,1];
  v_errors text[] := array[
    'occupant_slot_invalid','occupant_slot_invalid','occupant_slot_invalid','occupant_slot_invalid',
    'occupant_count_mismatch','occupant_slot_invalid','occupant_duplicate','occupant_duplicate',
    'primary_as_additional','occupant_cross_hotel','occupant_context_invalid','occupant_context_invalid'
  ];
  i integer;
begin
  for i in 1..cardinality(v_payloads) loop
    begin
      perform public.pms_validate_occupant_payload(
        'aaaaaaaa-0000-0000-0000-00000000000a',
        'a9111111-0000-0000-0000-000000000001',
        v_adults[i], v_children[i], date '2045-06-10', v_payloads[i]);
      raise exception 'O9 case % should have failed', i;
    exception when sqlstate 'PT400' then
      if sqlerrm <> v_errors[i] then
        raise exception 'O9 case % wrong controlled error: expected %, got %', i, v_errors[i], sqlerrm;
      end if;
    end;
  end loop;
  raise notice 'O9 strict SQL slot/count/duplicate/tenant/child validation returns controlled errors';
end $$;

-- ── O10: guest_id-only legacy payload receives deterministic adult slot ─────
do $$
declare
  v_res uuid;
  r record;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null,
    'confirmed', date '2045-06-10', date '2045-06-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null,
    'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002"}]'::jsonb
  ))->>'reservation_id';
  select * into r from public.reservation_occupants
  where reservation_id = v_res and guest_id = 'a9111111-0000-0000-0000-000000000002';
  if r.slot_key <> 'adult-1' or r.kind <> 'adult' or r.ordinal <> 1 then
    raise exception 'O10 legacy slot assignment wrong: %', row_to_json(r);
  end if;
  raise notice 'O10 legacy guest_id-only payload keeps deterministic adult slot compatibility';
end $$;

\echo 'ALL OCCUPANT-CONTEXT DO-BLOCK TESTS COMPLETED'
