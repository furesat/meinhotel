-- Real PostgreSQL regression proof for accommodation posting after the
-- production migration catch-up (20260801130000_verify_pricing_production_deployment).
--
-- The production outage was invisible to every source-text and pure unit test:
-- reservation_night_prices carried a BEFORE UPDATE trigger that assigned
-- NEW.updated_by, a column the table does not have, so every posting UPDATE
-- aborted with 42703 and rolled the whole posting back. Only a live database can
-- prove the repair, so these DO blocks drive the real RPCs.
--
--   VP1  a night row can be UPDATEd although the table has no updated_by column
--   VP2  posting one accommodation night creates exactly ONE folio charge
--   VP3  full-stay posting creates one charge per POSITIVE night (zero → none)
--   VP4  posting is idempotent: replays create no second charge
--   VP5  posting updates posting_status and folio_entry_id (and the header)
--   VP6  a FAILED posting rolls back every affected night AND folio entry
--
-- Run by tests/pricing-posting-db.test.ts.

\set ON_ERROR_STOP on
select set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);

-- Ids are handed between DO blocks through a scratch table. Each top-level
-- statement is its own transaction, which also makes now() advance between
-- blocks — needed to prove updated_at really moves in VP1.
create table if not exists public.vp_ctx (k text primary key, v text not null);
truncate public.vp_ctx;

create or replace function public.vp_put(p_k text, p_v text) returns void language sql as $$
  insert into public.vp_ctx(k,v) values(p_k,p_v) on conflict(k) do update set v=excluded.v;
$$;
create or replace function public.vp_get(p_k text) returns text language sql stable as $$
  select v from public.vp_ctx where k=p_k;
$$;

-- A reservation for hotel A in room 101, owned by the seeded owner.
create or replace function public.vp_reservation(p_ci date, p_co date) returns uuid language sql as $$
  select (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', 'a0111111-0000-0000-0000-000000000101',
    'confirmed', p_ci, p_co, 2, 0, null, 'overnight',
    null, null, null, null, null, null, null, 'a9111111-0000-0000-0000-000000000001', null, null
  )->>'reservation_id')::uuid;
$$;

-- Nightly snapshot covering [ci, co) exactly. `p_zero_on` makes exactly that one
-- night cost nothing, which is how a legitimately free night is modelled.
create or replace function public.vp_price(p_res uuid, p_ci date, p_co date, p_cents integer, p_zero_on date default null)
returns void language plpgsql as $$
declare v_nights jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'stay_date', d::date, 'source', 'manual_nightly',
           'original_base_cents', case when d::date = p_zero_on then 0 else p_cents end,
           'discount_cents', 0, 'tax_cents', 0,
           'final_cents', case when d::date = p_zero_on then 0 else p_cents end) order by d), '[]'::jsonb)
    into v_nights
    from generate_series(p_ci, p_co - 1, interval '1 day') d;
  perform public.save_reservation_pricing_snapshot(
    'aaaaaaaa-0000-0000-0000-00000000000a', p_res, 'manual_nightly', null, 'EUR', 'confirmed', v_nights, 'regression fixture');
end $$;

-- ── VP1: a night row updates although reservation_night_prices has no updated_by ─
do $$
declare v_res uuid;
begin
  if exists (select 1 from information_schema.columns
              where table_schema='public' and table_name='reservation_night_prices' and column_name='updated_by') then
    raise exception 'VP1 precondition lost: reservation_night_prices now HAS updated_by, the regression no longer reproduces';
  end if;
  v_res := public.vp_reservation(date '2073-01-10', date '2073-01-13');
  perform public.vp_price(v_res, date '2073-01-10', date '2073-01-13', 10000);
  perform public.vp_put('vp1_res', v_res::text);
  perform public.vp_put('vp1_night', (select id::text from public.reservation_night_prices
                                       where reservation_id=v_res order by stay_date limit 1));
  perform public.vp_put('vp1_updated_at', (select updated_at::text from public.reservation_night_prices
                                            where id = (select id from public.reservation_night_prices
                                                         where reservation_id=v_res order by stay_date limit 1)));
end $$;

do $$
declare v_night uuid := public.vp_get('vp1_night')::uuid; v_before timestamptz := public.vp_get('vp1_updated_at')::timestamptz; v_after timestamptz;
begin
  -- Under the broken trigger this single statement aborts with
  -- 42703 'record "new" has no field "updated_by"'.
  update public.reservation_night_prices set source = 'manual_night_override' where id = v_night;
  select updated_at into v_after from public.reservation_night_prices where id = v_night;
  if v_after <= v_before then
    raise exception 'VP1 updated_at did not advance (% → %): the touch trigger did not fire', v_before, v_after;
  end if;
  raise notice 'PASS VP1 reservation_night_prices UPDATE succeeds without an updated_by column and updated_at advances';
end $$;

-- ── VP2: posting one accommodation night creates exactly one folio charge ──────
do $$
declare v_res uuid; v_night uuid; v_out jsonb; v_charges integer; v_entry uuid;
begin
  v_res := public.vp_reservation(date '2073-02-10', date '2073-02-13');
  perform public.vp_price(v_res, date '2073-02-10', date '2073-02-13', 12500);
  select id into v_night from public.reservation_night_prices where reservation_id=v_res order by stay_date limit 1;

  v_out := public.post_reservation_accommodation_night('aaaaaaaa-0000-0000-0000-00000000000a', v_night, 'VP2');

  select count(*) into v_charges from public.folio_entries where reservation_id=v_res and entry_type='charge';
  if v_charges <> 1 then raise exception 'VP2 expected exactly 1 folio charge, found %', v_charges; end if;
  v_entry := (v_out->>'folio_entry_id')::uuid;
  if v_entry is null then raise exception 'VP2 the RPC returned no folio_entry_id'; end if;
  if not exists (select 1 from public.folio_entries
                  where id=v_entry and reservation_id=v_res and amount_cents=12500
                    and source='accommodation' and posting_date=date '2073-02-10') then
    raise exception 'VP2 the folio charge does not describe the posted night';
  end if;
  -- The other two nights are untouched: posting one night posts exactly one night.
  if (select count(*) from public.reservation_night_prices where reservation_id=v_res and posting_status='unposted') <> 2 then
    raise exception 'VP2 posting one night changed the other nights';
  end if;
  perform public.vp_put('vp2_res', v_res::text);
  perform public.vp_put('vp2_night', v_night::text);
  perform public.vp_put('vp2_entry', v_entry::text);
  raise notice 'PASS VP2 one accommodation night → exactly one folio charge of the night amount';
end $$;

-- ── VP5: posting updated posting_status and folio_entry_id (and the header) ────
do $$
declare v_res uuid := public.vp_get('vp2_res')::uuid; v_night uuid := public.vp_get('vp2_night')::uuid; n public.reservation_night_prices%rowtype;
begin
  select * into n from public.reservation_night_prices where id=v_night;
  if n.posting_status <> 'posted' then raise exception 'VP5 posting_status is % (expected posted)', n.posting_status; end if;
  if n.folio_entry_id is distinct from public.vp_get('vp2_entry')::uuid then
    raise exception 'VP5 folio_entry_id is % (expected %)', n.folio_entry_id, public.vp_get('vp2_entry');
  end if;
  if n.posted_at is null then raise exception 'VP5 posted_at was not stamped'; end if;
  -- The header follows the nights: 1 of 3 posted → partially_posted.
  if (select posting_status from public.reservation_pricing where reservation_id=v_res) <> 'partially_posted' then
    raise exception 'VP5 header posting_status is % (expected partially_posted)',
      (select posting_status from public.reservation_pricing where reservation_id=v_res);
  end if;
  raise notice 'PASS VP5 posting stamps posting_status/folio_entry_id/posted_at and rolls the header up to partially_posted';
end $$;

-- ── VP4: posting is idempotent ─────────────────────────────────────────────────
do $$
declare v_res uuid := public.vp_get('vp2_res')::uuid; v_night uuid := public.vp_get('vp2_night')::uuid;
        v_out jsonb; v_charges integer; v_entries_before uuid[]; v_entries_after uuid[];
begin
  select array_agg(id order by id) into v_entries_before from public.folio_entries where reservation_id=v_res;
  v_out := public.post_reservation_accommodation_night('aaaaaaaa-0000-0000-0000-00000000000a', v_night, 'VP4 replay');
  if not coalesce((v_out->>'idempotent_replay')::boolean,false) then
    raise exception 'VP4 the replay was not reported as idempotent: %', v_out;
  end if;
  if (v_out->>'folio_entry_id')::uuid is distinct from public.vp_get('vp2_entry')::uuid then
    raise exception 'VP4 the replay returned a different folio entry: %', v_out;
  end if;
  select count(*) into v_charges from public.folio_entries where reservation_id=v_res and entry_type='charge';
  if v_charges <> 1 then raise exception 'VP4 the replay created a second charge (now %)', v_charges; end if;
  select array_agg(id order by id) into v_entries_after from public.folio_entries where reservation_id=v_res;
  if v_entries_before is distinct from v_entries_after then raise exception 'VP4 the folio ledger changed on replay'; end if;
  raise notice 'PASS VP4 re-posting the same night is an idempotent replay: no second folio charge';
end $$;

-- ── VP3: full-stay posting creates one charge per POSITIVE night ───────────────
do $$
declare v_res uuid; v_out jsonb; v_charges integer;
begin
  -- Four nights, the third one legitimately free.
  v_res := public.vp_reservation(date '2073-03-10', date '2073-03-14');
  perform public.vp_price(v_res, date '2073-03-10', date '2073-03-14', 20000, date '2073-03-12');

  v_out := public.post_full_reservation_stay('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'VP3');

  select count(*) into v_charges from public.folio_entries where reservation_id=v_res and entry_type='charge';
  if v_charges <> 3 then raise exception 'VP3 expected 3 charges for 3 positive nights, found %', v_charges; end if;
  if jsonb_array_length(v_out->'folio_entry_ids') <> 3 then raise exception 'VP3 the RPC reported % folio entries', jsonb_array_length(v_out->'folio_entry_ids'); end if;
  if jsonb_array_length(v_out->'zero_price_nights') <> 1 then raise exception 'VP3 the free night was not reported as skipped: %', v_out; end if;
  if (v_out->>'posted_amount_cents')::integer <> 60000 then raise exception 'VP3 posted amount is % (expected 60000)', v_out->>'posted_amount_cents'; end if;
  -- Every night is now posted, the free one WITHOUT a folio entry.
  if (select count(*) from public.reservation_night_prices where reservation_id=v_res and posting_status<>'posted') <> 0 then
    raise exception 'VP3 not every night was marked posted';
  end if;
  if (select folio_entry_id from public.reservation_night_prices where reservation_id=v_res and stay_date=date '2073-03-12') is not null then
    raise exception 'VP3 the zero-price night was given a folio entry';
  end if;
  if (select count(*) from public.reservation_night_prices where reservation_id=v_res and folio_entry_id is not null) <> 3 then
    raise exception 'VP3 the positive nights are not each linked to their own folio entry';
  end if;
  if (select posting_status from public.reservation_pricing where reservation_id=v_res) <> 'fully_posted' then
    raise exception 'VP3 the header did not roll up to fully_posted';
  end if;
  perform public.vp_put('vp3_res', v_res::text);
  raise notice 'PASS VP3 full-stay posting → one charge per positive night, zero-price night skipped, header fully_posted';
end $$;

-- ── VP4b: full-stay posting is idempotent too ──────────────────────────────────
do $$
declare v_res uuid := public.vp_get('vp3_res')::uuid; v_out jsonb; v_charges integer;
begin
  v_out := public.post_full_reservation_stay('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'VP4b replay');
  if jsonb_array_length(v_out->'night_ids') <> 0 then raise exception 'VP4b the replay re-posted nights: %', v_out; end if;
  if not coalesce((v_out->>'idempotent_replay')::boolean,false) then raise exception 'VP4b the replay was not reported as idempotent: %', v_out; end if;
  select count(*) into v_charges from public.folio_entries where reservation_id=v_res and entry_type='charge';
  if v_charges <> 3 then raise exception 'VP4b the replay changed the charge count to %', v_charges; end if;
  raise notice 'PASS VP4b replaying a fully posted stay creates nothing and reports an idempotent replay';
end $$;

-- ── VP6: a FAILED posting rolls back every affected night and folio entry ──────
-- A poison trigger rejects the charge of the LAST night, so the first nights have
-- already inserted their folio entries when the failure hits. Nothing may survive.
create or replace function public.vp_poison_folio() returns trigger language plpgsql as $$
begin
  if new.posting_date = coalesce(nullif(current_setting('vp.poison_date', true),'')::date, date '1900-01-01') then
    raise exception 'vp_poisoned_folio_insert' using errcode='PT500';
  end if;
  return new;
end $$;

do $$
declare v_res uuid; v_sqlstate text; v_charges integer; v_unposted integer;
begin
  v_res := public.vp_reservation(date '2073-04-10', date '2073-04-14');
  perform public.vp_price(v_res, date '2073-04-10', date '2073-04-14', 15000);
  perform set_config('vp.poison_date', '2073-04-13', false);

  execute 'drop trigger if exists vp_poison_folio on public.folio_entries';
  execute 'create trigger vp_poison_folio before insert on public.folio_entries for each row execute function public.vp_poison_folio()';

  begin
    perform public.post_full_reservation_stay('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'VP6');
    raise exception 'VP6 the poisoned full-stay posting should have failed';
  exception when others then
    get stacked diagnostics v_sqlstate = returned_sqlstate;
    if v_sqlstate <> 'PT500' then raise exception 'VP6 unexpected failure %: %', v_sqlstate, sqlerrm; end if;
  end;

  select count(*) into v_charges from public.folio_entries where reservation_id=v_res;
  if v_charges <> 0 then raise exception 'VP6 % folio entries survived a failed posting', v_charges; end if;
  select count(*) into v_unposted from public.reservation_night_prices where reservation_id=v_res and posting_status='unposted';
  if v_unposted <> 4 then raise exception 'VP6 only % of 4 nights rolled back to unposted', v_unposted; end if;
  if exists (select 1 from public.reservation_night_prices where reservation_id=v_res and (folio_entry_id is not null or posted_at is not null)) then
    raise exception 'VP6 a rolled-back night kept a folio link';
  end if;
  if (select posting_status from public.reservation_pricing where reservation_id=v_res) <> 'unposted' then
    raise exception 'VP6 the header did not stay unposted';
  end if;
  perform public.vp_put('vp6_res', v_res::text);
  raise notice 'PASS VP6 a failed full-stay posting rolls back ALL nights and ALL folio entries — no partial charge survives';
end $$;

-- The failure must not poison the reservation: once the cause is gone, the very
-- same stay posts cleanly. (A retry after a genuine outage has to work.)
do $$
declare v_res uuid := public.vp_get('vp6_res')::uuid; v_out jsonb;
begin
  execute 'drop trigger if exists vp_poison_folio on public.folio_entries';
  v_out := public.post_full_reservation_stay('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'VP6 retry');
  if (select count(*) from public.folio_entries where reservation_id=v_res and entry_type='charge') <> 4 then
    raise exception 'VP6b the retry did not post all 4 nights';
  end if;
  if (v_out->>'posted_amount_cents')::integer <> 60000 then raise exception 'VP6b retry amount is %', v_out->>'posted_amount_cents'; end if;
  raise notice 'PASS VP6b after the failure cause is removed the identical stay posts cleanly (4 charges, 60000)';
end $$;

drop function if exists public.vp_poison_folio() cascade;
drop function if exists public.vp_price(uuid,date,date,integer,date);
drop function if exists public.vp_reservation(date,date);
drop function if exists public.vp_get(text);
drop function if exists public.vp_put(text,text);
drop table if exists public.vp_ctx;

\echo 'ALL PRICING-POSTING REGRESSION DO-BLOCK TESTS COMPLETED'
