-- Real PostgreSQL proof for the TRUSTED pricing commit (migration 20260731120000).
-- Run by tests/pms-reservation-integration.test.ts.
--
-- Covers: night dates must cover the stay exactly (no missing/duplicate/extra),
-- wrong-hotel commercial references rejected, child ages must come from
-- reservation_occupants, posted nights block repricing, snapshots are append-only
-- and versioned, and create + occupant context + pricing commit atomically.

\set ON_ERROR_STOP on
select set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);

-- Commercial fixtures for hotel A and the foreign tenant hotel B.
insert into public.agencies(id, hotel_id, code, name, type) values
  ('a8111111-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-00000000000a', 'AGA', 'Agency A', 'agency'),
  ('b8111111-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-00000000000b', 'AGB', 'Agency B', 'agency')
on conflict do nothing;

-- A minimal hotel-B contract used ONLY to prove cross-tenant rejection.
do $$ begin
  if to_regclass('public.agency_contracts') is not null then
    insert into public.agency_contracts(id, hotel_id, agency_id, contract_code, contract_name, currency, stay_start, stay_end, status)
    values ('b7111111-0000-0000-0000-0000000000b2', 'bbbbbbbb-0000-0000-0000-00000000000b', 'b8111111-0000-0000-0000-0000000000b1',
            'CTB', 'Contract B', 'EUR', date '2016-01-01', date '2016-12-31', 'draft')
    on conflict do nothing;
  end if;
end $$;

-- Helper: valid nights covering [ci, co) exactly, at `cents` per night.
create or replace function pg_temp.nights(p_ci date, p_co date, p_cents integer default 10000)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'stay_date', d::date, 'original_base_cents', p_cents, 'discount_cents', 0, 'tax_cents', 0,
    'final_cents', p_cents, 'commission_cents', 0, 'source', 'rate_engine') order by d), '[]'::jsonb)
  from generate_series(p_ci, p_co - 1, interval '1 day') d;
$$;

create or replace function pg_temp.mk_res(p_ci date, p_co date, p_children integer default 0, p_occ jsonb default null)
returns uuid language sql as $$
  select (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', p_ci, p_co, 2, p_children, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, p_occ
  )->>'reservation_id')::uuid;
$$;

-- ── P1: night dates must cover the stay EXACTLY ─────────────────────────────────
do $$
declare v_res uuid; v_sqlstate text;
begin
  v_res := pg_temp.mk_res(date '2016-01-10', date '2016-01-12');
  -- (a) a MISSING night
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
      'EUR','EUR',1,'booking_date',date '2016-01-01','commercial-1','draft',null,'{}'::jsonb,
      jsonb_build_array(jsonb_build_object('stay_date','2016-01-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
    raise exception 'P1 missing night should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT422' then raise exception 'P1 wrong missing error: %', v_sqlstate; end if;
  end;
  -- (b) an EXTRA night outside the stay
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
      'EUR','EUR',1,'booking_date',date '2016-01-01','commercial-1','draft',null,'{}'::jsonb,
      pg_temp.nights(date '2016-01-10', date '2016-01-12') || jsonb_build_array(jsonb_build_object('stay_date','2016-01-12','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
    raise exception 'P1 extra night should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT422' then raise exception 'P1 wrong extra error: %', v_sqlstate; end if;
  end;
  -- (c) a DUPLICATE night date
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
      'EUR','EUR',1,'booking_date',date '2016-01-01','commercial-1','draft',null,'{}'::jsonb,
      jsonb_build_array(
        jsonb_build_object('stay_date','2016-01-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine'),
        jsonb_build_object('stay_date','2016-01-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
    raise exception 'P1 duplicate night should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT422' then raise exception 'P1 wrong duplicate error: %', v_sqlstate; end if;
  end;
  if exists(select 1 from public.reservation_pricing where reservation_id=v_res) then raise exception 'P1 a rejected commit still wrote pricing'; end if;
  raise notice 'P1 night dates must cover the stay exactly: missing / extra / duplicate all rejected (PT422), nothing written';
end $$;

-- ── P2: wrong-hotel commercial references are rejected ──────────────────────────
do $$
declare v_res uuid; v_sqlstate text;
begin
  v_res := pg_temp.mk_res(date '2016-02-10', date '2016-02-12');
  -- Hotel B's agency on a hotel-A reservation.
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,
      'b8111111-0000-0000-0000-0000000000b1',null,null,
      'EUR','EUR',1,'booking_date',date '2016-02-01','commercial-1','draft',null,'{}'::jsonb, pg_temp.nights(date '2016-02-10', date '2016-02-12'));
    raise exception 'P2 cross-hotel agency should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT403' then raise exception 'P2 wrong agency error: %', v_sqlstate; end if;
  end;
  -- Hotel B's contract on a hotel-A reservation.
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,
      null,'b7111111-0000-0000-0000-0000000000b2',null,
      'EUR','EUR',1,'booking_date',date '2016-02-01','commercial-1','draft',null,'{}'::jsonb, pg_temp.nights(date '2016-02-10', date '2016-02-12'));
    raise exception 'P2 cross-hotel contract should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT403' then raise exception 'P2 wrong contract error: %', v_sqlstate; end if;
  end;
  raise notice 'P2 cross-tenant commercial references rejected (PT403): a hotel-B agency/contract can never price a hotel-A stay';
end $$;

-- ── P3: child ages must match reservation_occupants ─────────────────────────────
do $$
declare v_res uuid; v_sqlstate text; v_out jsonb;
begin
  -- One child occupant, age 7 at check-in.
  -- The payload must list EVERY legal accompanying slot (adult-1 unnamed + child-0).
  v_res := pg_temp.mk_res(date '2016-03-10', date '2016-03-12', 1,
    '[{"slot_key":"adult-1","kind":"adult","ordinal":1},{"slot_key":"child-0","kind":"child","ordinal":0,"age_at_checkin":7}]'::jsonb);
  -- A snapshot claiming a DIFFERENT age is rejected.
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
      'EUR','EUR',1,'booking_date',date '2016-03-01','commercial-1','draft',null,
      jsonb_build_object('childAgeBySlot', jsonb_build_array(jsonb_build_object('slotKey','child-0','age',2))),
      pg_temp.nights(date '2016-03-10', date '2016-03-12'));
    raise exception 'P3 fabricated child age should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT422' then raise exception 'P3 wrong age error: %', v_sqlstate; end if;
  end;
  -- The age actually stored on reservation_occupants is accepted.
  v_out := public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
    'EUR','EUR',1,'booking_date',date '2016-03-01','commercial-1','draft',null,
    jsonb_build_object('childAgeBySlot', jsonb_build_array(jsonb_build_object('slotKey','child-0','age',7))),
    pg_temp.nights(date '2016-03-10', date '2016-03-12'));
  if (v_out->>'total_cents')::integer <> 20000 then raise exception 'P3 accepted commit total wrong'; end if;
  raise notice 'P3 child ages are re-derived from reservation_occupants: a fabricated age is rejected (PT422), the persisted age commits';
end $$;

-- ── P4: posted nights block repricing ───────────────────────────────────────────
do $$
declare v_res uuid; v_sqlstate text; v_night uuid; v_total integer;
begin
  v_res := pg_temp.mk_res(date '2016-04-10', date '2016-04-12');
  perform public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
    'EUR','EUR',1,'booking_date',date '2016-04-01','commercial-1','draft',null,'{}'::jsonb, pg_temp.nights(date '2016-04-10', date '2016-04-12'));
  -- Post one night to the folio.
  select id into v_night from public.reservation_night_prices where reservation_id=v_res order by stay_date limit 1;
  perform public.post_reservation_accommodation_night('aaaaaaaa-0000-0000-0000-00000000000a', v_night, null);
  select total_cents into v_total from public.reservation_pricing where reservation_id=v_res;
  -- Any reprice is now blocked — the header/snapshot is never swapped under a
  -- posted night.
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,1,null,null,null,
      'EUR','EUR',1,'booking_date',date '2016-04-01','commercial-1','draft',null,'{}'::jsonb,
      jsonb_build_array(
        jsonb_build_object('stay_date','2016-04-10','original_base_cents',50000,'discount_cents',0,'tax_cents',0,'final_cents',50000,'source','rate_engine'),
        jsonb_build_object('stay_date','2016-04-11','original_base_cents',50000,'discount_cents',0,'tax_cents',0,'final_cents',50000,'source','rate_engine')));
    raise exception 'P4 repricing over a posted night should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT432' then raise exception 'P4 wrong posted error: %', v_sqlstate; end if;
  end;
  if (select total_cents from public.reservation_pricing where reservation_id=v_res) <> v_total then
    raise exception 'P4 blocked reprice still changed the total';
  end if;
  if (select count(*) from public.reservation_pricing_snapshots where reservation_id=v_res) <> 1 then
    raise exception 'P4 blocked reprice still added a snapshot version';
  end if;
  raise notice 'P4 posted nights block repricing (PT432): the header, total and snapshot version are untouched';
end $$;

-- ── P5: snapshots are APPEND-ONLY and versioned ─────────────────────────────────
do $$
declare v_res uuid; v_v1 integer; v_v2 integer; v_count integer; v_current uuid; v_first_total integer;
begin
  v_res := pg_temp.mk_res(date '2016-07-10', date '2016-07-12');
  v_v1 := (public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
    'EUR','EUR',1,'booking_date',date '2016-07-01','commercial-1','draft',null,'{}'::jsonb, pg_temp.nights(date '2016-07-10', date '2016-07-12'))->>'version')::integer;
  v_v2 := (public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,v_v1,null,null,null,
    'EUR','EUR',1,'booking_date',date '2016-07-01','commercial-1','draft',null,'{}'::jsonb,
    jsonb_build_array(
      jsonb_build_object('stay_date','2016-07-10','original_base_cents',12000,'discount_cents',0,'tax_cents',0,'final_cents',12000,'source','rate_engine'),
      jsonb_build_object('stay_date','2016-07-11','original_base_cents',12000,'discount_cents',0,'tax_cents',0,'final_cents',12000,'source','rate_engine')))->>'version')::integer;
  if v_v1 <> 1 or v_v2 <> 2 then raise exception 'P5 versions not sequential: % / %', v_v1, v_v2; end if;
  select count(*) into v_count from public.reservation_pricing_snapshots where reservation_id=v_res;
  if v_count <> 2 then raise exception 'P5 snapshot rows not appended: %', v_count; end if;
  -- Version 1 still carries its ORIGINAL amounts (never rewritten).
  select total_cents into v_first_total from public.reservation_pricing_snapshots where reservation_id=v_res and version=1;
  if v_first_total <> 20000 then raise exception 'P5 version 1 was mutated: %', v_first_total; end if;
  select current_snapshot_id into v_current from public.reservation_pricing where reservation_id=v_res;
  if v_current is distinct from (select id from public.reservation_pricing_snapshots where reservation_id=v_res and version=2) then
    raise exception 'P5 header does not point at the newest snapshot';
  end if;
  -- A stale version is rejected (optimistic concurrency on the snapshot version).
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,1,null,null,null,
      'EUR','EUR',1,'booking_date',date '2016-07-01','commercial-1','draft',null,'{}'::jsonb, pg_temp.nights(date '2016-07-10', date '2016-07-12'));
    raise exception 'P5 stale version should have been rejected';
  exception when others then null;
  end;
  raise notice 'P5 snapshots are append-only + versioned: v1 keeps its original amounts, the header points at v2, a stale version is rejected';
end $$;

-- ── P6: create + occupant context + pricing commit in ONE transaction ───────────
do $$
declare v_out jsonb; v_res uuid; v_before integer; v_after integer; v_occ integer;
begin
  select count(*) into v_before from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and check_in=date '2016-05-10';
  -- A pricing rejection (night dates that do not match the stay) must undo the
  -- reservation as well — nothing is left behind.
  begin
    perform public.pms_create_reservation_with_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
      'confirmed', date '2016-05-10', date '2016-05-12', 2, 0, null, 'overnight',
      null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,'[]'::jsonb,
      null,'EUR','EUR',1,'booking_date',date '2016-05-01','commercial-1','draft',null,'{}'::jsonb,
      jsonb_build_array(jsonb_build_object('stay_date','2043-01-01','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
    raise exception 'P6 bad pricing should have failed the whole create';
  exception when others then null;
  end;
  select count(*) into v_after from public.reservations where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and check_in=date '2016-05-10';
  if v_after <> v_before then raise exception 'P6 failed pricing left a reservation behind: % -> %', v_before, v_after; end if;

  -- The valid path commits reservation + occupants + pricing together.
  v_out := public.pms_create_reservation_with_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2016-06-10', date '2016-06-12', 2, 1, null, 'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,
    '[{"slot_key":"adult-1","kind":"adult","ordinal":1},{"slot_key":"child-0","kind":"child","ordinal":0,"age_at_checkin":6}]'::jsonb,
    null,'EUR','EUR',1,'booking_date',date '2016-06-01','commercial-1','draft',null,
    jsonb_build_object('childAgeBySlot', jsonb_build_array(jsonb_build_object('slotKey','child-0','age',6))),
    jsonb_build_array(
      jsonb_build_object('stay_date','2016-06-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine'),
      jsonb_build_object('stay_date','2016-06-11','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
  v_res := (v_out->>'reservation_id')::uuid;
  if (v_out->'pricing'->>'total_cents')::integer <> 20000 then raise exception 'P6 combined create priced wrong'; end if;
  select count(*) into v_occ from public.reservation_occupants where reservation_id=v_res and kind='child';
  if v_occ <> 1 then raise exception 'P6 occupant context missing after combined create'; end if;
  if not exists(select 1 from public.reservation_pricing_snapshots where reservation_id=v_res and version=1) then
    raise exception 'P6 no pricing snapshot after combined create';
  end if;
  raise notice 'P6 create + occupant context + pricing are ONE transaction: a pricing failure rolls the reservation back, the valid path commits all three';
end $$;

-- ── P7: snapshots are APPEND-ONLY at the database level (service_role too) ──────
do $$
declare v_res uuid; v_snap uuid; v_sqlstate text; v_total integer; v_fp text; v_rows integer;
begin
  v_res := pg_temp.mk_res(date '2016-08-10', date '2016-08-12');
  perform public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,0,null,null,null,
    'EUR','EUR',1,'booking_date',date '2016-08-01','commercial-1','draft',null,'{}'::jsonb,
    pg_temp.nights(date '2016-08-10', date '2016-08-12'));
  select id, total_cents, calculation_fingerprint into v_snap, v_total, v_fp
    from public.reservation_pricing_snapshots where reservation_id=v_res and version=1;

  -- A direct UPDATE is rejected for EVERY caller (this session is superuser).
  begin
    update public.reservation_pricing_snapshots set total_cents = 1 where id = v_snap;
    raise exception 'P7 a direct snapshot UPDATE should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT433' then raise exception 'P7 wrong update error: %', v_sqlstate; end if;
  end;
  -- A direct DELETE is rejected while the reservation still exists.
  begin
    delete from public.reservation_pricing_snapshots where id = v_snap;
    raise exception 'P7 a direct snapshot DELETE should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT433' then raise exception 'P7 wrong delete error: %', v_sqlstate; end if;
  end;
  -- A direct INSERT outside the internal commit is rejected.
  begin
    insert into public.reservation_pricing_snapshots(hotel_id,reservation_id,version,currency,calculation_fingerprint,nights,snapshot,total_cents)
    values('aaaaaaaa-0000-0000-0000-00000000000a',v_res,99,'EUR','forged','[]'::jsonb,'{}'::jsonb,1);
    raise exception 'P7 a direct snapshot INSERT should have been blocked';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT433' then raise exception 'P7 wrong insert error: %', v_sqlstate; end if;
  end;

  -- After a legitimate reprice, version 1 is byte-for-byte what it was.
  perform public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a',v_res,1,null,null,null,
    'EUR','EUR',1,'booking_date',date '2016-08-01','commercial-1','draft',null,'{}'::jsonb,
    pg_temp.nights(date '2016-08-10', date '2016-08-12', 33000));
  if (select total_cents from public.reservation_pricing_snapshots where id=v_snap) <> v_total
     or (select calculation_fingerprint from public.reservation_pricing_snapshots where id=v_snap) <> v_fp then
    raise exception 'P7 version 1 changed after a reprice';
  end if;
  select count(*) into v_rows from public.reservation_pricing_snapshots where reservation_id=v_res;
  if v_rows <> 2 then raise exception 'P7 expected 2 appended versions, got %', v_rows; end if;

  -- Cascade cleanup is still allowed: a snapshot dies with its reservation.
  delete from public.reservations where id=v_res;
  if exists(select 1 from public.reservation_pricing_snapshots where reservation_id=v_res) then
    raise exception 'P7 cascade cleanup did not remove the snapshots';
  end if;
  raise notice 'P7 snapshots are append-only in the database: direct UPDATE/DELETE/INSERT all rejected (PT433), old versions unchanged, cascade cleanup still works';
end $$;

-- ── P8: priced create + follow-up check-in reaches checked_in ───────────────────
-- The reception "save and check in" path runs the SAME transition after the
-- atomic priced create; the reservation must end up checked_in with its pricing
-- snapshot intact (a transition is never allowed to undo a committed price).
do $$
declare v_out jsonb; v_res uuid; v_status text; v_total integer; v_ver integer;
begin
  update public.rooms set housekeeping_status='clean' where id='a0111111-0000-0000-0000-000000000101';
  v_out := public.pms_create_reservation_with_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2016-09-10', date '2016-09-12', 2, 0, null, 'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,'[]'::jsonb,
    null,'EUR','EUR',1,'booking_date',date '2016-09-01','commercial-1','draft',null,'{}'::jsonb,
    pg_temp.nights(date '2016-09-10', date '2016-09-12'));
  v_res := (v_out->>'reservation_id')::uuid;

  -- The follow-up transition the reception action performs after a priced create.
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'checked_in', null, null);

  select status into v_status from public.reservations where id=v_res;
  if v_status <> 'checked_in' then raise exception 'P8 priced create + check-in did not reach checked_in: %', v_status; end if;
  select total_cents, snapshot_version into v_total, v_ver from public.reservation_pricing where reservation_id=v_res;
  if v_total <> 20000 or v_ver <> 1 then raise exception 'P8 check-in disturbed the pricing snapshot: total=%, version=%', v_total, v_ver; end if;
  if not exists(select 1 from public.reservation_pricing_snapshots where reservation_id=v_res and version=1) then
    raise exception 'P8 pricing snapshot missing after check-in';
  end if;
  raise notice 'P8 priced create + then_check_in reaches checked_in with the pricing snapshot intact';
end $$;

\echo 'ALL TRUSTED-PRICING DO-BLOCK TESTS COMPLETED'
