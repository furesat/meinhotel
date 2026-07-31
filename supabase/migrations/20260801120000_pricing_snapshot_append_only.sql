-- Enforce append-only pricing snapshots at the DATABASE level.
--
-- RLS alone was not enough: `service_role` (the trusted server path) bypasses
-- RLS, so a bug or a mis-scoped server call could still UPDATE or DELETE a
-- committed snapshot. A row-level trigger binds every role — including
-- service_role and the table owner — so a historical price can never be
-- rewritten or quietly removed.
--
-- Rules enforced here:
--   * UPDATE  → always rejected (PT433).
--   * DELETE  → rejected, EXCEPT the referential cleanup that runs when the
--               owning reservation itself is deleted (ON DELETE CASCADE). A
--               snapshot dies with its reservation, never on its own.
--   * INSERT  → only from inside the internal commit, which sets a
--               transaction-local guard flag. A direct INSERT is rejected.
-- Idempotent + PG-version-safe.
begin;

do $$ begin
  if to_regclass('public.reservation_pricing_snapshots') is null then
    raise exception 'migration_prerequisite_missing: reservation_pricing_snapshots — apply 20260731120000 first';
  end if;
end $$;

create or replace function public.pms_pricing_snapshot_append_only() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'pricing_snapshot_immutable' using errcode='PT433',
      detail='a committed pricing snapshot can never be updated';
  end if;
  if tg_op = 'DELETE' then
    -- Allowed only as ON DELETE CASCADE cleanup: by the time this fires for a
    -- cascade the parent reservation row is already gone.
    if exists (select 1 from public.reservations where id = old.reservation_id) then
      raise exception 'pricing_snapshot_immutable' using errcode='PT433',
        detail='a committed pricing snapshot can never be deleted';
    end if;
    return old;
  end if;
  -- INSERT: only the internal commit may write, and it sets this transaction-
  -- local guard immediately before inserting.
  if coalesce(current_setting('pms.pricing_commit', true), '') <> 'on' then
    raise exception 'pricing_snapshot_direct_insert' using errcode='PT433',
      detail='pricing snapshots may only be written by the internal commit';
  end if;
  return new;
end $$;
revoke all on function public.pms_pricing_snapshot_append_only() from public, anon, authenticated, service_role;

drop trigger if exists pms_pricing_snapshot_append_only on public.reservation_pricing_snapshots;
create trigger pms_pricing_snapshot_append_only
  before insert or update or delete on public.reservation_pricing_snapshots
  for each row execute function public.pms_pricing_snapshot_append_only();

-- Belt and braces for the Data API: no write privilege at all for browsers.
revoke insert, update, delete on public.reservation_pricing_snapshots from anon, authenticated;

-- The internal commit now raises the guard flag around its snapshot INSERT.
-- (Recreated verbatim from 20260731120000 apart from the two set_config calls,
--  so applying this migration alone is sufficient.)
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

  select count(*) into v_posted from public.reservation_night_prices
   where hotel_id=p_hotel_id and reservation_id=p_reservation_id and posting_status in ('posted','adjusted');
  if v_posted > 0 then raise exception 'pricing_posted_locked' using errcode='PT432'; end if;

  select array_agg(d order by d) into v_dates from (select distinct (x->>'stay_date')::date d from jsonb_array_elements(p_nights) x) s;
  if coalesce(array_length(v_dates,1),0) <> jsonb_array_length(p_nights) then
    raise exception 'pricing_night_dates_invalid' using errcode='PT422', detail='duplicate stay_date';
  end if;
  select array_agg(d::date order by d) into v_expected from generate_series(v_res.check_in, v_res.check_out - 1, interval '1 day') d;
  if v_dates is distinct from v_expected then
    raise exception 'pricing_night_dates_invalid' using errcode='PT422', detail='night dates do not match the stay';
  end if;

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

  v_snap_total := nullif(p_snapshot->>'totalLocalCents','')::integer;
  if v_snap_total is not null and v_snap_total <> v_total then
    raise exception 'pricing_snapshot_mismatch' using errcode='PT422', detail='snapshot total does not match the nights';
  end if;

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

  if v_total = 0 and v_reason is null then raise exception 'zero_price_approval_required' using errcode='PT429'; end if;

  select * into v_existing from public.reservation_pricing where hotel_id=p_hotel_id and reservation_id=p_reservation_id;
  if coalesce(p_expected_version,0) is distinct from coalesce(v_existing.snapshot_version,0) then
    raise exception 'pricing_update_conflict' using errcode='PT428';
  end if;
  v_version := coalesce(v_existing.snapshot_version,0) + 1;

  v_fp := md5(jsonb_build_object('hotel',p_hotel_id,'reservation',p_reservation_id,'version',v_version,
    'agency',p_agency_id,'contract',p_contract_id,'rate_plan',p_rate_plan_id,'currency',p_currency,
    'foreign_currency',p_foreign_currency,'exchange_rate',p_exchange_rate,'nights',p_nights)::text);

  -- Raise the append-only guard for exactly this INSERT, then drop it again.
  perform set_config('pms.pricing_commit','on',true);
  insert into public.reservation_pricing_snapshots(
    hotel_id,reservation_id,version,agency_id,contract_id,rate_plan_id,currency,foreign_currency,exchange_rate,
    exchange_rate_type,exchange_rate_date,subtotal_cents,discount_cents,tax_cents,commission_cents,total_cents,
    zero_price_approved,zero_price_reason,resolver_version,calculation_fingerprint,nights,snapshot,created_by)
  values(p_hotel_id,p_reservation_id,v_version,p_agency_id,p_contract_id,p_rate_plan_id,p_currency,p_foreign_currency,p_exchange_rate,
    p_exchange_rate_type,p_exchange_rate_date,v_subtotal,v_discount,v_tax,v_commission,v_total,
    (v_total=0 and v_reason is not null),v_reason,p_resolver_version,v_fp,p_nights,p_snapshot,p_actor_id)
  returning id into v_snapshot_id;
  perform set_config('pms.pricing_commit','off',true);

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
revoke all on function public.pms_commit_reservation_pricing_internal(uuid,uuid,uuid,integer,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.pms_commit_reservation_pricing_internal(uuid,uuid,uuid,integer,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) to service_role;

commit;
