-- Real PostgreSQL proof for the reservation OCCUPANT CONTEXT hardening
-- (migration 20260725140000). Run by tests/pms-reservation-integration.test.ts.
--
-- Covers: unnamed active slot persistence + reload (adult and child), DB-level
-- fail-closed structured validation (slot/kind/ordinal, exact set,
-- primary-as-additional), and atomic rollback with no partial rows. Direct-DML
-- role denial + idempotency are proven in the TypeScript harness (role switching).

\set ON_ERROR_STOP on
select set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);

-- ── H1: unnamed Adult 2 + unnamed Child 1 persist (null guest, no stay_guest) ──
do $$
declare
  v_res uuid;
  v_named integer;
  v_unnamed integer;
  v_stay integer;
  r record;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2050-01-10', date '2050-01-12', 3, 2, null, 'overnight',
    null, null, null, null, null, null, null,
    'a9111111-0000-0000-0000-000000000001', null,
    ('[' ||
      '{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1},' ||
      '{"slot_key":"adult-2","kind":"adult","ordinal":2},' ||         -- unnamed Adult 3
      '{"slot_key":"child-0","kind":"child","ordinal":0},' ||          -- unnamed Child 1 (no age)
      '{"slot_key":"child-1","kind":"child","ordinal":1,"age_at_checkin":7,"nationality":"TR"}' ||  -- unnamed Child 2 w/ age
    ']')::jsonb
  ))->>'reservation_id';

  select count(*) filter (where guest_id is not null),
         count(*) filter (where guest_id is null)
    into v_named, v_unnamed
  from public.reservation_occupants where reservation_id = v_res;
  -- named = primary + adult-1 = 2; unnamed = adult-2, child-0, child-1 = 3.
  if v_named <> 2 or v_unnamed <> 3 then
    raise exception 'H1 wrong named/unnamed split: %/%', v_named, v_unnamed;
  end if;

  -- The unnamed child WITH an age carried it; the ageless one stayed null.
  select * into r from public.reservation_occupants where reservation_id = v_res and slot_key = 'child-1';
  if r.guest_id is not null or r.age_at_checkin <> 7 or r.nationality <> 'TR' then
    raise exception 'H1 unnamed child-1 context wrong: %', row_to_json(r);
  end if;
  select age_at_checkin into r from public.reservation_occupants where reservation_id = v_res and slot_key = 'child-0';
  if r.age_at_checkin is not null then
    raise exception 'H1 ageless unnamed child age was fabricated';
  end if;

  -- Only real guests get a stay_guest (primary + the one named accompanying adult).
  select count(*) into v_stay from public.stay_guests where reservation_id = v_res and occupant_status <> 'REMOVED';
  if v_stay <> 2 then
    raise exception 'H1 unnamed slots must not create stay_guests (got % stay rows)', v_stay;
  end if;
  raise notice 'H1 unnamed adult + child slots persist (null guest, no stay_guest); ages never fabricated';
end $$;

-- ── H2: reload — the full ordered slot set is reconstructable from persisted rows ─
do $$
declare v_order text;
begin
  select string_agg(coalesce(guest_id::text, 'NULL') || '@' || slot_key, ',' order by (case when kind='adult' then 0 else 1 end), ordinal)
    into v_order
  from public.reservation_occupants ro
  join public.reservations r on r.id = ro.reservation_id
  where r.check_in = date '2050-01-10';
  if v_order !~ 'adult-0,.*adult-1,NULL@adult-2,NULL@child-0,NULL@child-1' then
    raise exception 'H2 reload order wrong: %', v_order;
  end if;
  raise notice 'H2 unnamed slots reload as real ordered slots (null guest ids)';
end $$;

-- ── H3: DB fail-closed structured validation ──────────────────────────────────
do $$
declare v_sqlstate text; v_detail text; v_res uuid;
begin
  -- kind/ordinal mismatch and adult-0-as-accompanying must be rejected.
  begin
    v_res := (public.create_pms_reservation(
      'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
      'confirmed', date '2050-02-10', date '2050-02-12', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"slot_key":"adult-1","kind":"child","ordinal":9}]'::jsonb))->>'reservation_id';
    raise exception 'H3 kind/ordinal mismatch should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT430' then raise exception 'H3 wrong error for mismatch: %', v_sqlstate; end if;
  end;

  -- exact-set violation (missing adult-2 for adults=3).
  begin
    perform public.create_pms_reservation(
      'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
      'confirmed', date '2050-02-13', date '2050-02-14', 3, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb);
    raise exception 'H3 exact-set violation should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT430' then raise exception 'H3 wrong error for exact-set: %', v_sqlstate; end if;
  end;

  -- unknown key rejected.
  begin
    perform public.create_pms_reservation(
      'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
      'confirmed', date '2050-02-15', date '2050-02-16', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"slot_key":"adult-1","kind":"adult","bogus":"x"}]'::jsonb);
    raise exception 'H3 unknown key should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT430' then raise exception 'H3 wrong error for unknown key: %', v_sqlstate; end if;
  end;
  raise notice 'H3 DB fails closed on structured slot/kind/ordinal/set/unknown-key violations';
end $$;

-- ── H4: primary-as-additional rejected inside SQL ─────────────────────────────
do $$
declare v_sqlstate text; v_detail text;
begin
  begin
    perform public.create_pms_reservation(
      'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
      'confirmed', date '2050-03-10', date '2050-03-12', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"slot_key":"adult-1","kind":"adult","guest_id":"a9111111-0000-0000-0000-000000000001"}]'::jsonb);
    raise exception 'H4 primary-as-additional should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate, v_detail = pg_exception_detail;
    if v_sqlstate <> 'PT409' or v_detail <> 'primary_as_additional' then
      raise exception 'H4 wrong error: % / %', v_sqlstate, v_detail;
    end if;
  end;
  raise notice 'H4 primary-as-additional rejected inside the RPC (PT409 primary_as_additional)';
end $$;

-- ── H5: atomic rollback — a mid-loop failure leaves NO partial rows ───────────
do $$
declare v_before integer; v_after integer; v_occ integer;
begin
  select count(*) into v_before from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  begin
    -- Structurally VALID payload, but the accompanying guest belongs to hotel B →
    -- pms_assert_same_hotel raises AFTER the reservation + primary occupant were
    -- inserted → the whole aggregate rolls back.
    perform public.create_pms_reservation(
      'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
      'confirmed', date '2050-04-10', date '2050-04-12', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"slot_key":"adult-1","kind":"adult","guest_id":"b9111111-0000-0000-0000-000000000001"}]'::jsonb);
    raise exception 'H5 cross-hotel accompanying guest should have failed';
  exception when others then
    null; -- expected
  end;
  select count(*) into v_after from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a';
  select count(*) into v_occ from public.reservation_occupants ro
    join public.reservations r on r.id = ro.reservation_id where r.check_in = date '2050-04-10';
  if v_after <> v_before or v_occ <> 0 then
    raise exception 'H5 rollback failed: reservations %->%, orphan occupants %', v_before, v_after, v_occ;
  end if;
  raise notice 'H5 mid-loop failure rolls the whole aggregate back (no partial reservation/occupant rows)';
end $$;

-- ── H6: mixed payload + pre-cast format validation (controlled PT430, no 22P02) ─
do $$
declare
  v_sqlstate text;
  v_before integer;
  v_after integer;
  GA1 constant uuid := 'a9111111-0000-0000-0000-000000000001';
  GA2 constant uuid := 'a9111111-0000-0000-0000-000000000002';
  HA constant uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  R101 constant uuid := 'a0111111-0000-0000-0000-000000000101';
  -- (adults, children, payload, label)
  cases text[][] := array[
    array['2','0','[{"slot_key":"adult-1","kind":"adult"},{"guest_id":"a9111111-0000-0000-0000-000000000002"}]','mixed'],
    array['2','0','[{"slot_key":"adult-1","kind":"adult","guest_id":"not-a-uuid"}]','bad_uuid'],
    array['2','0','[{"slot_key":"adult-1","kind":"adult","ordinal":"abc"}]','bad_ordinal_text'],
    array['1','1','[{"slot_key":"child-0","kind":"child","age_at_checkin":"nope"}]','bad_age_text'],
    array['1','1','[{"slot_key":"child-0","kind":"child","age_at_checkin":"200"}]','bad_age_range'],
    array['1','1','[{"slot_key":"child-0","kind":"child","date_of_birth":"2018-02-30"}]','bad_calendar_date']
  ];
  c text[];
  d date := date '2052-01-01';
begin
  select count(*) into v_before from public.reservations where hotel_id = HA;
  foreach c slice 1 in array cases loop
    begin
      perform public.create_pms_reservation(
        HA, R101, 'confirmed', d, d + 2, c[1]::integer, c[2]::integer, null, 'overnight',
        null, null, null, null, null, null, null, GA1, null, c[3]::jsonb);
      raise exception 'H6 % should have been rejected', c[4];
    exception when others then
      get stacked diagnostics v_sqlstate = returned_sqlstate;
      -- The controlled code, NEVER a raw cast/date error (22P02 / 22007 / 22008).
      if v_sqlstate <> 'PT430' then
        raise exception 'H6 % returned % (expected controlled PT430, no raw cast error)', c[4], v_sqlstate;
      end if;
    end;
    d := d + 10;
  end loop;
  -- Fail-closed validation runs before any write → no partial rows.
  select count(*) into v_after from public.reservations where hotel_id = HA;
  if v_after <> v_before then
    raise exception 'H6 rejected malformed payloads left partial rows: %->%', v_before, v_after;
  end if;
  raise notice 'H6 mixed payload + malformed uuid/ordinal/age/date all return controlled PT430, no partial rows';
end $$;

\echo 'ALL OCCUPANT-HARDENING DO-BLOCK TESTS COMPLETED'
