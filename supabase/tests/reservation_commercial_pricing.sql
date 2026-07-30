-- Real PostgreSQL proof for the trusted commercial-pricing save
-- (migration 20260730120000). Run by tests/pms-reservation-integration.test.ts.
--
-- Covers: server RECOMPUTATION of the total from the nightly rows (a caller-claimed
-- total is ignored), immutable snapshot persistence, atomic rollback on an invalid
-- night (the prior snapshot survives), repricing optimistic concurrency, and
-- zero-price approval enforcement.

\set ON_ERROR_STOP on
select set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);

-- ── C1: total is RECOMPUTED from the nights; a tampered claimed total is ignored ─
do $$
declare v_res uuid; v_out jsonb; v_total integer; v_source text; v_snap jsonb; v_nights integer; v_ver text;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2071-01-10', date '2071-01-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, null
  ))->>'reservation_id';

  v_out := public.save_reservation_commercial_pricing(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, null, null, null, null,
    'EUR', 'EUR', 1, 'booking_date', date '2071-01-01', 'commercial-1', 'draft', null,
    -- snapshot claims a WRONG total; the RPC must ignore it.
    jsonb_build_object('totalForeignCents', 999999, 'candidate', jsonb_build_object('reason','agency_linked_contract')),
    jsonb_build_array(
      jsonb_build_object('stay_date','2071-01-10','original_base_cents',10000,'discount_cents',0,'tax_cents',1000,'final_cents',11000,'commission_cents',500,'source','rate_engine'),
      jsonb_build_object('stay_date','2071-01-11','original_base_cents',10000,'discount_cents',0,'tax_cents',1000,'final_cents',11000,'commission_cents',500,'source','rate_engine')
    )
  );
  if (v_out->>'total_cents')::integer <> 22000 then raise exception 'C1 recomputed total wrong: %', v_out->>'total_cents'; end if;

  select total_cents, pricing_source, commercial_snapshot, resolver_version into v_total, v_source, v_snap, v_ver
    from public.reservation_pricing where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and reservation_id=v_res;
  if v_total <> 22000 then raise exception 'C1 stored total not the sum of nights: %', v_total; end if;
  if v_source <> 'commercial' then raise exception 'C1 pricing_source not commercial: %', v_source; end if;
  if v_snap is null or v_ver <> 'commercial-1' then raise exception 'C1 snapshot/version not frozen'; end if;
  select count(*) into v_nights from public.reservation_night_prices where reservation_id=v_res;
  if v_nights <> 2 then raise exception 'C1 nightly rows not persisted: %', v_nights; end if;
  raise notice 'C1 trusted recompute: total summed from nights (tampered claim ignored), snapshot frozen, nights persisted';
end $$;

-- ── C2: an invalid night rolls the WHOLE save back; a prior snapshot survives ────
do $$
declare v_res uuid; v_upd timestamptz; v_total integer; v_after integer; v_sqlstate text; v_cnt integer;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2071-02-10', date '2071-02-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, null
  ))->>'reservation_id';
  -- A first VALID save.
  perform public.save_reservation_commercial_pricing(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, null, null, null, null,
    'EUR','EUR',1,'booking_date',date '2071-02-01','commercial-1','draft', null,
    jsonb_build_object('totalForeignCents',20000),
    jsonb_build_array(jsonb_build_object('stay_date','2071-02-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine'),
                      jsonb_build_object('stay_date','2071-02-11','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
  select updated_at, total_cents into v_upd, v_total from public.reservation_pricing where reservation_id=v_res;

  -- A re-save with a night whose final ≠ base + tax - discount must fail closed.
  begin
    perform public.save_reservation_commercial_pricing(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, v_upd, null, null, null,
      'EUR','EUR',1,'booking_date',date '2071-02-01','commercial-1','draft', null,
      jsonb_build_object('totalForeignCents',1),
      jsonb_build_array(jsonb_build_object('stay_date','2071-02-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',5000,'source','rate_engine')));
    raise exception 'C2 invalid night should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT422' then raise exception 'C2 wrong error: %', v_sqlstate; end if;
  end;
  select total_cents into v_after from public.reservation_pricing where reservation_id=v_res;
  if v_after <> v_total then raise exception 'C2 failed save changed the prior snapshot: % -> %', v_total, v_after; end if;
  select count(*) into v_cnt from public.reservation_night_prices where reservation_id=v_res;
  if v_cnt <> 2 then raise exception 'C2 failed save changed the nights: %', v_cnt; end if;
  raise notice 'C2 atomic rollback: an invalid night fails closed (PT422); the prior snapshot + nights are unchanged';
end $$;

-- ── C3: repricing optimistic concurrency ────────────────────────────────────────
do $$
declare v_res uuid; v_upd timestamptz; v_sqlstate text; v_out jsonb;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2071-03-10', date '2071-03-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, null
  ))->>'reservation_id';
  perform public.save_reservation_commercial_pricing(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, null, null, null, null,
    'EUR','EUR',1,'booking_date',date '2071-03-01','commercial-1','draft', null,
    jsonb_build_object('totalForeignCents',20000),
    jsonb_build_array(jsonb_build_object('stay_date','2071-03-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine'),
                      jsonb_build_object('stay_date','2071-03-11','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
  select updated_at into v_upd from public.reservation_pricing where reservation_id=v_res;
  -- A stale version is rejected.
  begin
    perform public.save_reservation_commercial_pricing(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, timestamptz '2000-01-01 00:00:00+00', null, null, null,
      'EUR','EUR',1,'booking_date',date '2071-03-01','commercial-1','draft', null,
      jsonb_build_object('totalForeignCents',30000),
      jsonb_build_array(jsonb_build_object('stay_date','2071-03-10','original_base_cents',15000,'discount_cents',0,'tax_cents',0,'final_cents',15000,'source','rate_engine'),
                        jsonb_build_object('stay_date','2071-03-11','original_base_cents',15000,'discount_cents',0,'tax_cents',0,'final_cents',15000,'source','rate_engine')));
    raise exception 'C3 stale version should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT428' then raise exception 'C3 wrong error: %', v_sqlstate; end if;
  end;
  -- The current version succeeds and reprices.
  v_out := public.save_reservation_commercial_pricing(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, v_upd, null, null, null,
    'EUR','EUR',1,'booking_date',date '2071-03-01','commercial-1','draft', null,
    jsonb_build_object('totalForeignCents',30000),
    jsonb_build_array(jsonb_build_object('stay_date','2071-03-10','original_base_cents',15000,'discount_cents',0,'tax_cents',0,'final_cents',15000,'source','rate_engine'),
                      jsonb_build_object('stay_date','2071-03-11','original_base_cents',15000,'discount_cents',0,'tax_cents',0,'final_cents',15000,'source','rate_engine')));
  if (v_out->>'total_cents')::integer <> 30000 then raise exception 'C3 reprice total wrong: %', v_out->>'total_cents'; end if;
  raise notice 'C3 optimistic concurrency: a stale reprice is rejected (PT428); the current version reprices to 30000';
end $$;

-- ── C4: a zero total requires an explicit approval reason ────────────────────────
do $$
declare v_res uuid; v_sqlstate text; v_out jsonb; v_approved boolean;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2071-04-10', date '2071-04-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, null
  ))->>'reservation_id';
  -- Zero total with NO reason → blocked.
  begin
    perform public.save_reservation_commercial_pricing(
      'aaaaaaaa-0000-0000-0000-00000000000a', v_res, null, null, null, null,
      'EUR','EUR',1,'booking_date',date '2071-04-01','commercial-1','draft', null,
      jsonb_build_object('totalForeignCents',0),
      jsonb_build_array(jsonb_build_object('stay_date','2071-04-10','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine'),
                        jsonb_build_object('stay_date','2071-04-11','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine')));
    raise exception 'C4 zero price without approval should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT429' then raise exception 'C4 wrong error: %', v_sqlstate; end if;
  end;
  if exists(select 1 from public.reservation_pricing where reservation_id=v_res) then raise exception 'C4 blocked zero-price save still wrote a row'; end if;
  -- Zero total WITH an approval reason → allowed and flagged.
  v_out := public.save_reservation_commercial_pricing(
    'aaaaaaaa-0000-0000-0000-00000000000a', v_res, null, null, null, null,
    'EUR','EUR',1,'booking_date',date '2071-04-01','commercial-1','draft', 'Complimentary — manager approved',
    jsonb_build_object('totalForeignCents',0),
    jsonb_build_array(jsonb_build_object('stay_date','2071-04-10','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine'),
                      jsonb_build_object('stay_date','2071-04-11','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine')));
  if (v_out->>'total_cents')::integer <> 0 then raise exception 'C4 approved zero total not zero'; end if;
  select zero_price_approved into v_approved from public.reservation_pricing where reservation_id=v_res;
  if v_approved is not true then raise exception 'C4 approved zero price not flagged'; end if;
  raise notice 'C4 zero-price approval: a zero total is blocked (PT429) without a reason, allowed + flagged with one';
end $$;

\echo 'ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED'
