-- Trusted-only pricing commit: close the fabricated-payload hole, validate every
-- persisted fact against the database, block repricing over posted nights, and
-- make snapshots genuinely append-only/versioned.
--
-- WHY: 20260730120000 granted save_reservation_commercial_pricing to
-- `authenticated`, so any Data API client could POST arbitrary nights/amounts and
-- have them stored as a "contract price". This migration replaces it with an
-- INTERNAL function callable only by the service role (the trusted server path),
-- which re-validates everything it can against the reservation + occupant rows.
-- Idempotent + PG-version-safe.
begin;

do $$ begin
  if to_regclass('public.reservation_pricing') is null then raise exception 'migration_prerequisite_missing: reservation_pricing'; end if;
  if to_regclass('public.reservation_occupants') is null then raise exception 'migration_prerequisite_missing: reservation_occupants'; end if;
  if to_regprocedure('public.recalculate_reservation_pricing_totals(uuid)') is null then raise exception 'migration_prerequisite_missing: recalculate_reservation_pricing_totals'; end if;
  if to_regprocedure('public.create_pms_reservation(uuid,uuid,text,date,date,integer,integer,text,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,jsonb)') is null then raise exception 'migration_prerequisite_missing: create_pms_reservation'; end if;
end $$;

-- 0) Bug fix (202607230001): reservation_night_prices reused
--    touch_reservation_pricing_updated_at(), which assigns NEW.updated_by — a
--    column that table does not have. Every UPDATE therefore failed with
--    'record "new" has no field "updated_by"', so posting an accommodation night
--    was impossible. Give the night table its own updated_at-only trigger.
create or replace function public.touch_reservation_night_prices_updated_at() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists touch_reservation_night_prices_updated_at on public.reservation_night_prices;
create trigger touch_reservation_night_prices_updated_at before update on public.reservation_night_prices
  for each row execute function public.touch_reservation_night_prices_updated_at();

-- 1) The browser-callable save is withdrawn entirely (never trusted again).
drop function if exists public.save_reservation_commercial_pricing(uuid,uuid,timestamptz,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb);

-- 2) Append-only, versioned snapshots. A commit INSERTS a new version; rows are
--    never updated or deleted, so "immutable snapshot" is literally true and the
--    full price history is reconstructable independently of the audit table.
create table if not exists public.reservation_pricing_snapshots (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null,
  reservation_id uuid not null,
  version integer not null,
  pricing_source text not null default 'commercial',
  agency_id uuid,
  contract_id uuid,
  rate_plan_id uuid,
  currency text not null,
  foreign_currency text,
  exchange_rate numeric(18,8),
  exchange_rate_type text,
  exchange_rate_date date,
  subtotal_cents integer not null default 0,
  discount_cents integer not null default 0,
  tax_cents integer not null default 0,
  commission_cents integer not null default 0,
  total_cents integer not null default 0,
  zero_price_approved boolean not null default false,
  zero_price_reason text,
  resolver_version text,
  calculation_fingerprint text not null,
  nights jsonb not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint reservation_pricing_snapshots_hotel_reservation_fkey foreign key(hotel_id,reservation_id) references public.reservations(hotel_id,id) on delete cascade,
  constraint reservation_pricing_snapshots_version_unique unique(hotel_id,reservation_id,version),
  constraint reservation_pricing_snapshots_hotel_id_unique unique(hotel_id,id),
  constraint reservation_pricing_snapshots_total_check check (total_cents >= 0)
);
create index if not exists reservation_pricing_snapshots_reservation_idx on public.reservation_pricing_snapshots(hotel_id,reservation_id,version desc);

alter table public.reservation_pricing
  add column if not exists current_snapshot_id uuid,
  add column if not exists snapshot_version integer not null default 0;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='reservation_pricing_current_snapshot_fkey' and conrelid='public.reservation_pricing'::regclass) then
    alter table public.reservation_pricing add constraint reservation_pricing_current_snapshot_fkey
      foreign key(hotel_id,current_snapshot_id) references public.reservation_pricing_snapshots(hotel_id,id) on delete restrict;
  end if;
end $$;

alter table public.reservation_pricing_snapshots enable row level security;
drop policy if exists "members can select reservation pricing snapshots" on public.reservation_pricing_snapshots;
create policy "members can select reservation pricing snapshots" on public.reservation_pricing_snapshots
  for select to authenticated using(public.is_hotel_member(hotel_id));
-- No insert/update/delete policy: writes happen ONLY through the SECURITY
-- DEFINER commit below, so a snapshot row can never be forged or rewritten.

-- 3) The INTERNAL trusted commit. Callable only by the service role; the actor is
--    passed explicitly (auth.uid() is null on the trusted server path) and its
--    hotel role is verified here. Every persisted fact is re-validated against
--    the reservation and its occupant rows.
create or replace function public.pms_commit_reservation_pricing_internal(
  p_actor_id uuid,
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_expected_version integer,
  p_agency_id uuid,
  p_contract_id uuid,
  p_rate_plan_id uuid,
  p_currency text,
  p_foreign_currency text,
  p_exchange_rate numeric,
  p_exchange_rate_type text,
  p_exchange_rate_date date,
  p_resolver_version text,
  p_pricing_status text,
  p_zero_price_reason text,
  p_snapshot jsonb,
  p_nights jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_res public.reservations%rowtype;
  v_existing public.reservation_pricing%rowtype;
  v_pricing_id uuid; v_snapshot_id uuid; v_version integer;
  v_subtotal integer; v_discount integer; v_tax integer; v_total integer; v_commission integer;
  v_reason text := nullif(btrim(coalesce(p_zero_price_reason,'')),'');
  v_fp text; v_dates date[]; v_expected date[]; v_posted integer; v_old jsonb;
  v_snap_total integer; v_child_expected jsonb; v_child_used jsonb;
  n jsonb;
begin
  if p_actor_id is null then raise exception 'pricing_auth_required' using errcode='PT401'; end if;
  -- Explicit actor authorization (auth.uid() is null under the service role).
  if not exists (
    select 1 from public.hotel_members hm
    where hm.hotel_id=p_hotel_id and hm.user_id=p_actor_id and hm.role = any(array['owner','manager','front_office'])
  ) then raise exception 'pricing_forbidden' using errcode='42501'; end if;

  select * into v_res from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  if v_res.folio_locked then raise exception 'folio_locked' using errcode='PT423'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'pricing_currency_invalid' using errcode='PT422'; end if;
  if p_foreign_currency is not null and p_foreign_currency !~ '^[A-Z]{3}$' then raise exception 'pricing_currency_invalid' using errcode='PT422'; end if;
  if p_exchange_rate is null or p_exchange_rate <= 0 then raise exception 'pricing_exchange_rate_invalid' using errcode='PT422'; end if;
  if coalesce(p_pricing_status,'draft') not in ('draft','confirmed') then raise exception 'pricing_status_invalid' using errcode='PT422'; end if;
  if jsonb_typeof(p_nights) <> 'array' or jsonb_array_length(p_nights)=0 then raise exception 'pricing_nights_required' using errcode='PT422'; end if;

  -- Same-hotel commercial references (a wrong-hotel contract can never be stored).
  if p_agency_id is not null and not exists(select 1 from public.agencies where id=p_agency_id and hotel_id=p_hotel_id) then
    raise exception 'pricing_agency_invalid' using errcode='PT403'; end if;
  if p_rate_plan_id is not null and not exists(select 1 from public.rate_plans where id=p_rate_plan_id and hotel_id=p_hotel_id) then
    raise exception 'pricing_rate_plan_invalid' using errcode='PT403'; end if;
  if p_contract_id is not null then
    if to_regclass('public.agency_contracts') is null then raise exception 'pricing_contract_invalid' using errcode='PT403'; end if;
    if not exists(select 1 from public.agency_contracts c where c.id=p_contract_id and c.hotel_id=p_hotel_id
                  and (p_agency_id is null or c.agency_id=p_agency_id)) then
      raise exception 'pricing_contract_invalid' using errcode='PT403'; end if;
  end if;

  -- Posted nights are folio history: never re-price underneath them.
  select count(*) into v_posted from public.reservation_night_prices
   where hotel_id=p_hotel_id and reservation_id=p_reservation_id and posting_status in ('posted','adjusted');
  if v_posted > 0 then raise exception 'pricing_posted_locked' using errcode='PT432'; end if;

  -- The night dates must cover the stay EXACTLY: no missing, duplicate or extra.
  select array_agg(d order by d) into v_dates from (select distinct (x->>'stay_date')::date d from jsonb_array_elements(p_nights) x) s;
  if coalesce(array_length(v_dates,1),0) <> jsonb_array_length(p_nights) then
    raise exception 'pricing_night_dates_invalid' using errcode='PT422', detail='duplicate stay_date';
  end if;
  select array_agg(d::date order by d) into v_expected from generate_series(v_res.check_in, v_res.check_out - 1, interval '1 day') d;
  if v_dates is distinct from v_expected then
    raise exception 'pricing_night_dates_invalid' using errcode='PT422', detail='night dates do not match the stay';
  end if;

  -- Per-night arithmetic + authoritative totals (a claimed total is never used).
  for n in select * from jsonb_array_elements(p_nights) loop
    if coalesce((n->>'final_cents')::integer,0) <> greatest(0, coalesce((n->>'manual_base_cents')::integer,(n->>'original_base_cents')::integer,0) + coalesce((n->>'tax_cents')::integer,0) - coalesce((n->>'discount_cents')::integer,0)) then
      raise exception 'pricing_night_math_invalid' using errcode='PT422';
    end if;
  end loop;
  select
    coalesce(sum(coalesce((x->>'manual_base_cents')::integer,(x->>'original_base_cents')::integer,0)),0),
    coalesce(sum(coalesce((x->>'discount_cents')::integer,0)),0),
    coalesce(sum(coalesce((x->>'tax_cents')::integer,0)),0),
    coalesce(sum(coalesce((x->>'final_cents')::integer,0)),0),
    coalesce(sum(coalesce((x->>'commission_cents')::integer,0)),0)
  into v_subtotal, v_discount, v_tax, v_total, v_commission from jsonb_array_elements(p_nights) x;

  -- The snapshot must agree with the nights it claims to explain.
  v_snap_total := nullif(p_snapshot->>'totalLocalCents','')::integer;
  if v_snap_total is not null and v_snap_total <> v_total then
    raise exception 'pricing_snapshot_mismatch' using errcode='PT422', detail='snapshot total does not match the nights';
  end if;

  -- Child ages MUST be the ones persisted on reservation_occupants (slot-keyed).
  select coalesce(jsonb_agg(jsonb_build_object('slotKey',slot_key,'age',
           coalesce(age_at_checkin, extract(year from age(v_res.check_in, date_of_birth))::integer)) order by slot_key), '[]'::jsonb)
    into v_child_expected
    from public.reservation_occupants
   where hotel_id=p_hotel_id and reservation_id=p_reservation_id and kind='child';
  select coalesce(jsonb_agg(jsonb_build_object('slotKey',x->>'slotKey','age',(x->>'age')::integer) order by x->>'slotKey'), '[]'::jsonb)
    into v_child_used from jsonb_array_elements(coalesce(p_snapshot->'childAgeBySlot','[]'::jsonb)) x;
  if v_child_expected is distinct from v_child_used then
    raise exception 'pricing_child_age_mismatch' using errcode='PT422', detail='child ages must come from reservation_occupants';
  end if;

  -- A zero total is only legitimate with an explicit approval reason.
  if v_total = 0 and v_reason is null then raise exception 'zero_price_approval_required' using errcode='PT429'; end if;

  -- Optimistic concurrency on the snapshot version the caller resolved against.
  select * into v_existing from public.reservation_pricing where hotel_id=p_hotel_id and reservation_id=p_reservation_id;
  if coalesce(p_expected_version,0) is distinct from coalesce(v_existing.snapshot_version,0) then
    raise exception 'pricing_update_conflict' using errcode='PT428';
  end if;
  v_version := coalesce(v_existing.snapshot_version,0) + 1;

  -- The fingerprint is computed HERE from the persisted facts, never accepted.
  v_fp := md5(jsonb_build_object('hotel',p_hotel_id,'reservation',p_reservation_id,'version',v_version,
    'agency',p_agency_id,'contract',p_contract_id,'rate_plan',p_rate_plan_id,'currency',p_currency,
    'foreign_currency',p_foreign_currency,'exchange_rate',p_exchange_rate,'nights',p_nights)::text);

  insert into public.reservation_pricing_snapshots(
    hotel_id,reservation_id,version,agency_id,contract_id,rate_plan_id,currency,foreign_currency,exchange_rate,
    exchange_rate_type,exchange_rate_date,subtotal_cents,discount_cents,tax_cents,commission_cents,total_cents,
    zero_price_approved,zero_price_reason,resolver_version,calculation_fingerprint,nights,snapshot,created_by)
  values(p_hotel_id,p_reservation_id,v_version,p_agency_id,p_contract_id,p_rate_plan_id,p_currency,p_foreign_currency,p_exchange_rate,
    p_exchange_rate_type,p_exchange_rate_date,v_subtotal,v_discount,v_tax,v_commission,v_total,
    (v_total=0 and v_reason is not null),v_reason,p_resolver_version,v_fp,p_nights,p_snapshot,p_actor_id)
  returning id into v_snapshot_id;

  select to_jsonb(p.*) into v_old from public.reservation_pricing p where p.hotel_id=p_hotel_id and p.reservation_id=p_reservation_id;

  insert into public.reservation_pricing(
    hotel_id,reservation_id,price_mode,pricing_source,rate_plan_id,agency_id,contract_id,currency,foreign_currency,
    exchange_rate,exchange_rate_type,exchange_rate_date,total_foreign_cents,commission_cents,resolver_version,
    calculation_fingerprint,zero_price_approved,zero_price_reason,commercial_snapshot,pricing_status,locked_at,
    current_snapshot_id,snapshot_version,created_by,updated_by)
  values(p_hotel_id,p_reservation_id,'automatic','commercial',p_rate_plan_id,p_agency_id,p_contract_id,p_currency,p_foreign_currency,
    p_exchange_rate,p_exchange_rate_type,p_exchange_rate_date,nullif(p_snapshot->>'totalForeignCents','')::integer,v_commission,p_resolver_version,
    v_fp,(v_total=0 and v_reason is not null),v_reason,p_snapshot,coalesce(p_pricing_status,'draft'),
    case when p_pricing_status='confirmed' then now() else null end,v_snapshot_id,v_version,p_actor_id,p_actor_id)
  on conflict(hotel_id,reservation_id) do update set
    price_mode='automatic', pricing_source='commercial', rate_plan_id=excluded.rate_plan_id, agency_id=excluded.agency_id,
    contract_id=excluded.contract_id, currency=excluded.currency, foreign_currency=excluded.foreign_currency,
    exchange_rate=excluded.exchange_rate, exchange_rate_type=excluded.exchange_rate_type, exchange_rate_date=excluded.exchange_rate_date,
    total_foreign_cents=excluded.total_foreign_cents, commission_cents=excluded.commission_cents, resolver_version=excluded.resolver_version,
    calculation_fingerprint=excluded.calculation_fingerprint, zero_price_approved=excluded.zero_price_approved,
    zero_price_reason=excluded.zero_price_reason, commercial_snapshot=excluded.commercial_snapshot, pricing_status=excluded.pricing_status,
    locked_at=excluded.locked_at, current_snapshot_id=excluded.current_snapshot_id, snapshot_version=excluded.snapshot_version,
    updated_by=p_actor_id
  returning id into v_pricing_id;

  delete from public.reservation_night_prices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and reservation_pricing_id=v_pricing_id and posting_status='unposted';
  for n in select * from jsonb_array_elements(p_nights) loop
    insert into public.reservation_night_prices(hotel_id,reservation_id,reservation_pricing_id,stay_date,currency,source,original_base_cents,manual_base_cents,discount_cents,tax_cents,final_cents,posting_status)
    values(p_hotel_id,p_reservation_id,v_pricing_id,(n->>'stay_date')::date,p_currency,coalesce(n->>'source','rate_engine'),coalesce((n->>'original_base_cents')::integer,0),
      case when n ? 'manual_base_cents' and n->>'manual_base_cents' is not null then (n->>'manual_base_cents')::integer else null end,
      coalesce((n->>'discount_cents')::integer,0),coalesce((n->>'tax_cents')::integer,0),coalesce((n->>'final_cents')::integer,0),'unposted');
  end loop;
  perform public.recalculate_reservation_pricing_totals(v_pricing_id);

  insert into public.reservation_pricing_audit(hotel_id,reservation_id,reservation_pricing_id,action,reason,old_values,new_values,changed_nights,posted_affected,created_by)
  values(p_hotel_id,p_reservation_id,v_pricing_id,'commercial_pricing',v_reason,v_old,
    (select to_jsonb(p.*) from public.reservation_pricing p where p.id=v_pricing_id),p_nights,false,p_actor_id);

  return jsonb_build_object('reservation_pricing_id',v_pricing_id,'snapshot_id',v_snapshot_id,'version',v_version,
    'total_cents',v_total,'commission_cents',v_commission,'zero_price',(v_total=0),'calculation_fingerprint',v_fp);
end $$;
-- Trusted server path ONLY: browsers (anon/authenticated) can never call this.
revoke all on function public.pms_commit_reservation_pricing_internal(uuid,uuid,uuid,integer,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.pms_commit_reservation_pricing_internal(uuid,uuid,uuid,integer,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) to service_role;

-- 4) Atomic create: reservation + occupant context + pricing in ONE transaction.
--    A pricing failure rolls the whole reservation back (a function body is atomic).
create or replace function public.pms_create_reservation_with_pricing_internal(
  p_actor_id uuid, p_hotel_id uuid, p_room_id uuid, p_status text, p_check_in date, p_check_out date,
  p_adults integer, p_children integer, p_notes text, p_reservation_type text,
  p_board_type_id uuid, p_rate_type_id uuid, p_agency_id uuid, p_market_id uuid, p_segment_id uuid,
  p_source_id uuid, p_rate_plan_id uuid, p_primary_guest_id uuid, p_guest jsonb, p_additional_guests jsonb,
  p_contract_id uuid, p_currency text, p_foreign_currency text, p_exchange_rate numeric,
  p_exchange_rate_type text, p_exchange_rate_date date, p_resolver_version text, p_pricing_status text,
  p_zero_price_reason text, p_snapshot jsonb, p_nights jsonb
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_created jsonb; v_reservation_id uuid; v_priced jsonb;
begin
  if p_actor_id is null then raise exception 'pricing_auth_required' using errcode='PT401'; end if;
  v_created := public.create_pms_reservation(
    p_hotel_id,p_room_id,p_status,p_check_in,p_check_out,p_adults,p_children,p_notes,p_reservation_type,
    p_board_type_id,p_rate_type_id,p_agency_id,p_market_id,p_segment_id,p_source_id,p_rate_plan_id,
    p_primary_guest_id,p_guest,p_additional_guests);
  v_reservation_id := (v_created->>'reservation_id')::uuid;
  -- Same transaction: any pricing rejection undoes the reservation as well.
  v_priced := public.pms_commit_reservation_pricing_internal(
    p_actor_id,p_hotel_id,v_reservation_id,0,p_agency_id,p_contract_id,p_rate_plan_id,p_currency,p_foreign_currency,
    p_exchange_rate,p_exchange_rate_type,p_exchange_rate_date,p_resolver_version,p_pricing_status,p_zero_price_reason,
    p_snapshot,p_nights);
  return v_created || jsonb_build_object('pricing', v_priced);
end $$;
revoke all on function public.pms_create_reservation_with_pricing_internal(uuid,uuid,uuid,text,date,date,integer,integer,text,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,jsonb,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.pms_create_reservation_with_pricing_internal(uuid,uuid,uuid,text,date,date,integer,integer,text,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb,jsonb,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) to service_role;

commit;
