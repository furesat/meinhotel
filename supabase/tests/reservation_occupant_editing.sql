-- Real PostgreSQL proof for editing an existing reservation's occupants
-- (migration 20260726120000). Run by tests/pms-reservation-integration.test.ts.
--
-- Covers: atomic occupant update, exact slot replacement with stable identity,
-- unnamed slot update, accompanying removal (soft-remove + card preserved),
-- locked-card protection, atomic rollback on a mid-update failure, same-hotel
-- validation, duplicate + primary-as-additional rejection, and
-- reservation_guests / stay_guests reconciliation.

\set ON_ERROR_STOP on
select set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);

-- Extra hotel-A guests for the edits.
insert into public.guests(id, hotel_id, first_name, last_name) values
  ('a9111111-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Cara', 'Third'),
  ('a9111111-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Dane', 'Fourth')
on conflict do nothing;

-- ── E1: exact slot replacement + unnamed add — one atomic transaction ─────────
do $$
declare v_res uuid; r record; v_guests text;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2014-01-10', date '2014-01-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb
  ))->>'reservation_id';

  -- Replace GA2 with GA3 in adult-1 (stable slot), add an unnamed child-0.
  perform public.update_pms_reservation_occupants(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
    date '2014-01-10', date '2014-01-12', 2, 1, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000003","slot_key":"adult-1","kind":"adult","ordinal":1},{"slot_key":"child-0","kind":"child","ordinal":0}]'::jsonb, null);

  select slot_key, guest_id into r from public.reservation_occupants where reservation_id = v_res and slot_key = 'adult-1';
  if r.guest_id <> 'a9111111-0000-0000-0000-000000000003' then
    raise exception 'E1 adult-1 not replaced by GA3: %', r.guest_id;
  end if;
  if not exists (select 1 from public.reservation_occupants where reservation_id = v_res and slot_key = 'child-0' and guest_id is null) then
    raise exception 'E1 unnamed child-0 not persisted';
  end if;
  -- reservation_guests holds ONLY GA3 (GA2 removed).
  select string_agg(guest_id::text, ',') into v_guests from public.reservation_guests where reservation_id = v_res;
  if v_guests <> 'a9111111-0000-0000-0000-000000000003' then
    raise exception 'E1 reservation_guests not reconciled: %', v_guests;
  end if;
  -- GA2's stay_guest soft-removed; GA3 active.
  if exists (select 1 from public.stay_guests where reservation_id = v_res and guest_id = 'a9111111-0000-0000-0000-000000000002' and occupant_status <> 'REMOVED') then
    raise exception 'E1 GA2 stay_guest not soft-removed';
  end if;
  if not exists (select 1 from public.stay_guests where reservation_id = v_res and guest_id = 'a9111111-0000-0000-0000-000000000003' and occupant_status <> 'REMOVED') then
    raise exception 'E1 GA3 stay_guest missing';
  end if;
  raise notice 'E1 atomic edit: exact slot replacement + unnamed add + reservation_guests/stay_guests reconciled';
end $$;

-- ── E2: locked-card protection — a VERIFIED occupant cannot be removed ─────────
do $$
declare v_res uuid; v_sgid uuid; v_sqlstate text; v_before jsonb; v_after jsonb;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2014-02-10', date '2014-02-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000004","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb
  ))->>'reservation_id';
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'checked_in', null, null);
  select id into v_sgid from public.stay_guests where reservation_id = v_res and guest_id = 'a9111111-0000-0000-0000-000000000004' and occupant_status <> 'REMOVED';
  update public.guest_cards set completion_status = 'VERIFIED' where stay_guest_id = v_sgid;

  select jsonb_agg(guest_id order by slot_key) into v_before from public.reservation_occupants where reservation_id = v_res;
  begin
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-02-10', date '2014-02-12', 1, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, '[]'::jsonb, null);
    raise exception 'E2 removing a VERIFIED occupant should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT426' then raise exception 'E2 wrong error: %', v_sqlstate; end if;
  end;
  select jsonb_agg(guest_id order by slot_key) into v_after from public.reservation_occupants where reservation_id = v_res;
  if v_before is distinct from v_after then raise exception 'E2 blocked edit still changed occupants'; end if;
  raise notice 'E2 locked-card protection: VERIFIED occupant removal rejected (PT426), nothing changed';
end $$;

-- ── E3: atomic rollback on a mid-update failure — reservation unchanged ────────
do $$
declare v_res uuid; v_before jsonb; v_after jsonb;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2014-03-10', date '2014-03-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb
  ))->>'reservation_id';
  select jsonb_build_object(
    'occ', (select jsonb_agg(guest_id order by slot_key) from public.reservation_occupants where reservation_id = v_res),
    'rg', (select jsonb_agg(guest_id order by guest_id) from public.reservation_guests where reservation_id = v_res),
    'ci', (select check_in from public.reservations where id = v_res)
  ) into v_before;
  begin
    -- A hotel-B guest as the new accompanying → same-hotel validation fails mid-update.
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-03-15', date '2014-03-18', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"guest_id":"b9111111-0000-0000-0000-000000000001","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb, null);
    raise exception 'E3 cross-hotel accompanying should have failed';
  exception when others then null;
  end;
  select jsonb_build_object(
    'occ', (select jsonb_agg(guest_id order by slot_key) from public.reservation_occupants where reservation_id = v_res),
    'rg', (select jsonb_agg(guest_id order by guest_id) from public.reservation_guests where reservation_id = v_res),
    'ci', (select check_in from public.reservations where id = v_res)
  ) into v_after;
  if v_before is distinct from v_after then
    raise exception 'E3 failed update left partial changes: % -> %', v_before, v_after;
  end if;
  raise notice 'E3 atomic rollback: a mid-update failure left the reservation (dates + occupants) unchanged';
end $$;

-- ── E4: duplicate + primary-as-additional rejected ────────────────────────────
do $$
declare v_res uuid; v_sqlstate text;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2014-04-10', date '2014-04-12', 3, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1},{"slot_key":"adult-2","kind":"adult","ordinal":2}]'::jsonb
  ))->>'reservation_id';
  -- primary-as-additional
  begin
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-04-10', date '2014-04-12', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"guest_id":"a9111111-0000-0000-0000-000000000001","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb, null);
    raise exception 'E4 primary-as-additional not rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT409' then raise exception 'E4 wrong pa error: %', v_sqlstate; end if;
  end;
  -- duplicate guest across slots
  begin
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-04-10', date '2014-04-12', 3, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1},{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-2","kind":"adult","ordinal":2}]'::jsonb, null);
    raise exception 'E4 duplicate guest not rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT430' then raise exception 'E4 wrong dup error: %', v_sqlstate; end if;
  end;
  raise notice 'E4 update rejects primary-as-additional (PT409) and duplicate guest (PT430)';
end $$;

-- ── E5: optimistic concurrency — a stale expected_updated_at is rejected ──────
do $$
declare v_res uuid; v_upd timestamptz; v_sqlstate text; v_ci date;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2014-05-10', date '2014-05-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb
  ))->>'reservation_id';
  select updated_at into v_upd from public.reservations where id = v_res;
  begin
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-05-11', date '2014-05-13', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb,
      timestamptz '2000-01-01 00:00:00+00');
    raise exception 'E5 stale version should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT427' then raise exception 'E5 wrong error: %', v_sqlstate; end if;
  end;
  select check_in into v_ci from public.reservations where id = v_res;
  if v_ci <> date '2014-05-10' then raise exception 'E5 conflict still changed the reservation'; end if;
  -- The CORRECT version succeeds.
  perform public.update_pms_reservation_occupants(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
    date '2014-05-11', date '2014-05-13', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb, v_upd);
  raise notice 'E5 optimistic concurrency: a stale expected_updated_at is rejected (PT427); the current version succeeds';
end $$;

-- ── E6: a locked occupant cannot be MOVED or RECLASSIFIED ─────────────────────
do $$
declare v_res uuid; v_sgid uuid; v_upd timestamptz; v_sqlstate text; v_slot text;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2014-06-10', date '2014-06-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1,"nationality":"AT"}]'::jsonb
  ))->>'reservation_id';
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'checked_in', null, null);
  select id into v_sgid from public.stay_guests where reservation_id = v_res and guest_id = 'a9111111-0000-0000-0000-000000000002' and occupant_status <> 'REMOVED';
  update public.guest_cards set completion_status = 'VERIFIED' where stay_guest_id = v_sgid;

  -- Move GA2 adult-1 → adult-2 (slot change) → blocked.
  begin
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-06-10', date '2014-06-12', 3, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"slot_key":"adult-1","kind":"adult","ordinal":1},{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-2","kind":"adult","ordinal":2}]'::jsonb, null);
    raise exception 'E6 moving a locked occupant should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT426' then raise exception 'E6 wrong move error: %', v_sqlstate; end if;
  end;
  -- Reclassify GA2 adult → child (kind change) → blocked.
  begin
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-06-10', date '2014-06-12', 1, 1, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"child-0","kind":"child","ordinal":0,"age_at_checkin":8}]'::jsonb, null);
    raise exception 'E6 reclassifying a locked occupant should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT426' then raise exception 'E6 wrong kind error: %', v_sqlstate; end if;
  end;
  -- Change GA2 stay-nationality AT → DE → blocked.
  begin
    perform public.update_pms_reservation_occupants(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
      date '2014-06-10', date '2014-06-12', 2, 0, null, 'overnight',
      null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
      '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1,"nationality":"DE"}]'::jsonb, null);
    raise exception 'E6 changing a locked occupant nationality should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT426' then raise exception 'E6 wrong nat error: %', v_sqlstate; end if;
  end;
  -- An IDENTICAL resubmit (no change) is allowed.
  perform public.update_pms_reservation_occupants(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
    date '2014-06-10', date '2014-06-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1,"nationality":"AT"}]'::jsonb, null);
  select slot_key into v_slot from public.reservation_occupants where reservation_id = v_res and guest_id = 'a9111111-0000-0000-0000-000000000002';
  if v_slot <> 'adult-1' then raise exception 'E6 locked occupant moved despite rejection'; end if;
  raise notice 'E6 locked occupant cannot be moved / reclassified / re-nationalized (PT426); an identical resubmit is allowed';
end $$;

-- ── E7: an occupant edit never overwrites unrelated reservation fields ─────────
do $$
declare v_res uuid; v_notes text; v_board uuid := 'a7111111-0000-0000-0000-0000000000b1';
begin
  -- A real hotel-A board type so the created reservation carries a non-null
  -- classification field the occupant edit must preserve (the seed has none).
  insert into public.board_types(id, hotel_id, code, name)
  values (v_board, 'aaaaaaaa-0000-0000-0000-00000000000a', 'BB-E7', 'Bed & Breakfast')
  on conflict do nothing;
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2014-07-10', date '2014-07-12', 2, 0, 'IMPORTANT NOTE', 'overnight',
    v_board, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null,
    '[{"guest_id":"a9111111-0000-0000-0000-000000000002","slot_key":"adult-1","kind":"adult","ordinal":1}]'::jsonb
  ))->>'reservation_id';
  -- Occupant edit passing NULL notes/board — the RPC preserves them from the row.
  perform public.update_pms_reservation_occupants(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'a0111111-0000-0000-0000-000000000101',
    date '2014-07-10', date '2014-07-12', 1, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, '[]'::jsonb, null);
  select notes, board_type_id into v_notes, v_board from public.reservations where id = v_res;
  if v_notes is distinct from 'IMPORTANT NOTE' or v_board is null then
    raise exception 'E7 occupant edit clobbered notes/board: notes=%, board=%', v_notes, v_board;
  end if;
  raise notice 'E7 an occupant edit preserves unrelated fields (notes / board) from the locked row';
end $$;

\echo 'ALL OCCUPANT-EDITING DO-BLOCK TESTS COMPLETED'
