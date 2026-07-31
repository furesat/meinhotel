-- Real PostgreSQL proof for the trusted commercial-pricing commit
-- (migrations 20260730120000 + 20260731120000). Run by
-- tests/pms-reservation-integration.test.ts.
--
-- Covers: the server RECOMPUTES the total from the nightly rows (a caller-claimed
-- total is ignored), the snapshot is persisted, an invalid night rolls the whole
-- commit back leaving the previous snapshot intact, and a zero total requires an
-- explicit approval reason. Date-coverage, tenant, child-age, posted-night,
-- append-only and atomic-create guarantees live in
-- reservation_pricing_trusted_commit.sql.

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

  v_out := public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-00000000000a', v_res, 0, null, null, null,
    'EUR', 'EUR', 1, 'booking_date', date '2071-01-01', 'commercial-1', 'draft', null,
    -- The snapshot claims a WRONG foreign total; the money still comes from the nights.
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
  -- The fingerprint is computed by the database, never accepted from the caller.
  if (v_out->>'calculation_fingerprint') is null then raise exception 'C1 no server fingerprint'; end if;
  raise notice 'C1 trusted recompute: total summed from nights (tampered claim ignored), snapshot frozen, nights persisted';
end $$;

-- ── C2: an invalid night rolls the WHOLE commit back; the prior snapshot survives ─
do $$
declare v_res uuid; v_total integer; v_after integer; v_sqlstate text; v_cnt integer; v_versions integer;
begin
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', date '2071-02-10', date '2071-02-12', 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, null
  ))->>'reservation_id';
  perform public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a', v_res, 0, null, null, null,
    'EUR','EUR',1,'booking_date',date '2071-02-01','commercial-1','draft', null, '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('stay_date','2071-02-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine'),
                      jsonb_build_object('stay_date','2071-02-11','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
  select total_cents into v_total from public.reservation_pricing where reservation_id=v_res;

  -- Correct dates, but a night whose final ≠ base + tax − discount must fail closed.
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a', v_res, 1, null, null, null,
      'EUR','EUR',1,'booking_date',date '2071-02-01','commercial-1','draft', null, '{}'::jsonb,
      jsonb_build_array(jsonb_build_object('stay_date','2071-02-10','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',5000,'source','rate_engine'),
                        jsonb_build_object('stay_date','2071-02-11','original_base_cents',10000,'discount_cents',0,'tax_cents',0,'final_cents',10000,'source','rate_engine')));
    raise exception 'C2 invalid night should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT422' then raise exception 'C2 wrong error: %', v_sqlstate; end if;
  end;
  select total_cents into v_after from public.reservation_pricing where reservation_id=v_res;
  if v_after <> v_total then raise exception 'C2 failed commit changed the prior snapshot: % -> %', v_total, v_after; end if;
  select count(*) into v_cnt from public.reservation_night_prices where reservation_id=v_res;
  if v_cnt <> 2 then raise exception 'C2 failed commit changed the nights: %', v_cnt; end if;
  select count(*) into v_versions from public.reservation_pricing_snapshots where reservation_id=v_res;
  if v_versions <> 1 then raise exception 'C2 failed commit appended a snapshot version: %', v_versions; end if;
  raise notice 'C2 atomic rollback: an invalid night fails closed (PT422); the prior snapshot, nights and version are unchanged';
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
  begin
    perform public.pms_commit_reservation_pricing_internal(
      '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a', v_res, 0, null, null, null,
      'EUR','EUR',1,'booking_date',date '2071-04-01','commercial-1','draft', null, '{}'::jsonb,
      jsonb_build_array(jsonb_build_object('stay_date','2071-04-10','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine'),
                        jsonb_build_object('stay_date','2071-04-11','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine')));
    raise exception 'C4 zero price without approval should have been rejected';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT429' then raise exception 'C4 wrong error: %', v_sqlstate; end if;
  end;
  if exists(select 1 from public.reservation_pricing where reservation_id=v_res) then raise exception 'C4 blocked zero-price commit still wrote a row'; end if;
  v_out := public.pms_commit_reservation_pricing_internal(
    '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a', v_res, 0, null, null, null,
    'EUR','EUR',1,'booking_date',date '2071-04-01','commercial-1','draft', 'Complimentary — manager approved', '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('stay_date','2071-04-10','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine'),
                      jsonb_build_object('stay_date','2071-04-11','original_base_cents',0,'discount_cents',0,'tax_cents',0,'final_cents',0,'source','rate_engine')));
  if (v_out->>'total_cents')::integer <> 0 then raise exception 'C4 approved zero total not zero'; end if;
  select zero_price_approved into v_approved from public.reservation_pricing where reservation_id=v_res;
  if v_approved is not true then raise exception 'C4 approved zero price not flagged'; end if;
  raise notice 'C4 zero-price approval: a zero total is blocked (PT429) without a reason, allowed + flagged with one';
end $$;

\echo 'ALL COMMERCIAL-PRICING DO-BLOCK TESTS COMPLETED'
