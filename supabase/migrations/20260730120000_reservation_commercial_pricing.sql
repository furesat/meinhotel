-- Trusted commercial-pricing snapshot for reservations.
--
-- The pure resolver (lib/commercial-pricing) runs in the SERVER action; this
-- migration adds (1) the immutable snapshot columns that freeze what was priced,
-- and (2) a SECURITY DEFINER RPC that persists the server-computed nightly
-- breakdown ATOMICALLY, RECOMPUTING the authoritative totals from the nights
-- (never trusting a caller-claimed total), enforcing zero-price approval and
-- optimistic concurrency. Idempotent + PG-version-safe.
begin;

do $$ begin
  if to_regclass('public.reservation_pricing') is null then raise exception 'migration_prerequisite_missing: reservation_pricing — apply 202607230001 first'; end if;
  if to_regclass('public.reservation_night_prices') is null then raise exception 'migration_prerequisite_missing: reservation_night_prices'; end if;
  if to_regprocedure('public.recalculate_reservation_pricing_totals(uuid)') is null then raise exception 'migration_prerequisite_missing: recalculate_reservation_pricing_totals'; end if;
end $$;

-- Immutable commercial snapshot facts, additive to the existing pricing header.
alter table public.reservation_pricing
  add column if not exists pricing_source text not null default 'manual',
  add column if not exists agency_id uuid,
  add column if not exists contract_id uuid,
  add column if not exists foreign_currency text,
  add column if not exists exchange_rate numeric(18,8),
  add column if not exists exchange_rate_type text,
  add column if not exists exchange_rate_date date,
  add column if not exists total_foreign_cents integer,
  add column if not exists commission_cents integer not null default 0,
  add column if not exists resolver_version text,
  add column if not exists calculation_fingerprint text,
  add column if not exists zero_price_approved boolean not null default false,
  add column if not exists zero_price_reason text,
  add column if not exists commercial_snapshot jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='reservation_pricing_source_check' and conrelid='public.reservation_pricing'::regclass) then
    alter table public.reservation_pricing add constraint reservation_pricing_source_check check (pricing_source in ('manual','rate_engine','commercial'));
  end if;
  if not exists (select 1 from pg_constraint where conname='reservation_pricing_commission_check' and conrelid='public.reservation_pricing'::regclass) then
    alter table public.reservation_pricing add constraint reservation_pricing_commission_check check (commission_cents >= 0);
  end if;
end $$;

-- Persist a server-computed commercial pricing snapshot for one reservation.
-- The authoritative money is RECOMPUTED here from p_nights; p_snapshot is frozen
-- for explainability only. Zero total requires an approval reason. Optimistic
-- concurrency via p_expected_updated_at (the reservation_pricing.updated_at the
-- caller loaded; null on the first save).
create or replace function public.save_reservation_commercial_pricing(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_expected_updated_at timestamptz,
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
  v_pricing_id uuid;
  v_old jsonb;
  v_subtotal integer; v_discount integer; v_tax integer; v_total integer; v_commission integer;
  v_reason text := nullif(btrim(coalesce(p_zero_price_reason,'')),'');
  v_fp text;
  n jsonb;
begin
  if auth.uid() is null then raise exception 'pricing_auth_required' using errcode='PT401'; end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then raise exception 'pricing_forbidden' using errcode='42501'; end if;
  select * into v_res from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  if v_res.folio_locked then raise exception 'folio_locked' using errcode='PT423'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'pricing_currency_invalid' using errcode='PT422'; end if;
  if jsonb_typeof(p_nights) <> 'array' or jsonb_array_length(p_nights)=0 then raise exception 'pricing_nights_required' using errcode='PT422'; end if;
  if coalesce(p_pricing_status,'draft') not in ('draft','confirmed') then raise exception 'pricing_status_invalid' using errcode='PT422'; end if;

  -- Optimistic concurrency: the loaded pricing version must still be current.
  select * into v_existing from public.reservation_pricing where hotel_id=p_hotel_id and reservation_id=p_reservation_id;
  if p_expected_updated_at is distinct from (case when v_existing.id is null then null else v_existing.updated_at end) then
    raise exception 'pricing_update_conflict' using errcode='PT428';
  end if;

  -- RECOMPUTE the authoritative totals from the nightly rows — a caller-claimed
  -- total is never trusted. Each night must satisfy final = base + tax - discount.
  select
    coalesce(sum(coalesce((x->>'manual_base_cents')::integer, (x->>'original_base_cents')::integer, 0)),0),
    coalesce(sum(coalesce((x->>'discount_cents')::integer,0)),0),
    coalesce(sum(coalesce((x->>'tax_cents')::integer,0)),0),
    coalesce(sum(coalesce((x->>'final_cents')::integer,0)),0),
    coalesce(sum(coalesce((x->>'commission_cents')::integer,0)),0)
  into v_subtotal, v_discount, v_tax, v_total, v_commission
  from jsonb_array_elements(p_nights) x;
  for n in select * from jsonb_array_elements(p_nights) loop
    if coalesce((n->>'final_cents')::integer,0) <> greatest(0, coalesce((n->>'manual_base_cents')::integer,(n->>'original_base_cents')::integer,0) + coalesce((n->>'tax_cents')::integer,0) - coalesce((n->>'discount_cents')::integer,0)) then
      raise exception 'pricing_night_math_invalid' using errcode='PT422';
    end if;
  end loop;

  -- A zero total is only legitimate with an explicit approval reason.
  if v_total = 0 and v_reason is null then raise exception 'zero_price_approval_required' using errcode='PT429'; end if;

  v_fp := md5(jsonb_build_object(
    'hotel',p_hotel_id,'reservation',p_reservation_id,'agency',p_agency_id,'contract',p_contract_id,'rate_plan',p_rate_plan_id,
    'currency',p_currency,'foreign_currency',p_foreign_currency,'exchange_rate',p_exchange_rate,'nights',p_nights
  )::text);

  select to_jsonb(p.*) into v_old from public.reservation_pricing p where p.hotel_id=p_hotel_id and p.reservation_id=p_reservation_id;

  insert into public.reservation_pricing(
    hotel_id,reservation_id,price_mode,pricing_source,rate_plan_id,agency_id,contract_id,currency,foreign_currency,
    exchange_rate,exchange_rate_type,exchange_rate_date,total_foreign_cents,commission_cents,resolver_version,
    calculation_fingerprint,zero_price_approved,zero_price_reason,commercial_snapshot,pricing_status,locked_at,created_by,updated_by
  ) values(
    p_hotel_id,p_reservation_id,'automatic','commercial',p_rate_plan_id,p_agency_id,p_contract_id,p_currency,p_foreign_currency,
    p_exchange_rate,p_exchange_rate_type,p_exchange_rate_date,coalesce((p_snapshot->>'totalForeignCents')::integer,v_total),v_commission,p_resolver_version,
    v_fp,(v_total=0 and v_reason is not null),v_reason,p_snapshot,coalesce(p_pricing_status,'draft'),
    case when p_pricing_status='confirmed' then now() else null end,auth.uid(),auth.uid()
  )
  on conflict(hotel_id,reservation_id) do update set
    price_mode='automatic', pricing_source='commercial', rate_plan_id=excluded.rate_plan_id, agency_id=excluded.agency_id,
    contract_id=excluded.contract_id, currency=excluded.currency, foreign_currency=excluded.foreign_currency,
    exchange_rate=excluded.exchange_rate, exchange_rate_type=excluded.exchange_rate_type, exchange_rate_date=excluded.exchange_rate_date,
    total_foreign_cents=excluded.total_foreign_cents, commission_cents=excluded.commission_cents, resolver_version=excluded.resolver_version,
    calculation_fingerprint=excluded.calculation_fingerprint, zero_price_approved=excluded.zero_price_approved,
    zero_price_reason=excluded.zero_price_reason, commercial_snapshot=excluded.commercial_snapshot, pricing_status=excluded.pricing_status,
    locked_at=excluded.locked_at, updated_by=auth.uid()
  returning id into v_pricing_id;

  -- Replace UNPOSTED nights only; posted nights (already on the folio) are immutable.
  delete from public.reservation_night_prices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and reservation_pricing_id=v_pricing_id and posting_status='unposted';
  for n in select * from jsonb_array_elements(p_nights) loop
    insert into public.reservation_night_prices(hotel_id,reservation_id,reservation_pricing_id,stay_date,currency,source,original_base_cents,manual_base_cents,discount_cents,tax_cents,final_cents,posting_status)
    values(p_hotel_id,p_reservation_id,v_pricing_id,(n->>'stay_date')::date,p_currency,coalesce(n->>'source','rate_engine'),coalesce((n->>'original_base_cents')::integer,0),
      case when n ? 'manual_base_cents' and n->>'manual_base_cents' is not null then (n->>'manual_base_cents')::integer else null end,
      coalesce((n->>'discount_cents')::integer,0),coalesce((n->>'tax_cents')::integer,0),coalesce((n->>'final_cents')::integer,0),'unposted')
    on conflict(hotel_id,reservation_id,stay_date) do update set source=excluded.source, original_base_cents=excluded.original_base_cents, manual_base_cents=excluded.manual_base_cents, discount_cents=excluded.discount_cents, tax_cents=excluded.tax_cents, final_cents=excluded.final_cents
    where public.reservation_night_prices.posting_status='unposted';
  end loop;

  -- Re-derive subtotal/discount/tax/total from the persisted nights (authoritative).
  perform public.recalculate_reservation_pricing_totals(v_pricing_id);

  insert into public.reservation_pricing_audit(hotel_id,reservation_id,reservation_pricing_id,action,reason,old_values,new_values,changed_nights,posted_affected,created_by)
  values(p_hotel_id,p_reservation_id,v_pricing_id,'commercial_pricing',v_reason,v_old,(select to_jsonb(p.*) from public.reservation_pricing p where p.id=v_pricing_id),p_nights,false,auth.uid());

  return jsonb_build_object(
    'reservation_pricing_id',v_pricing_id,
    'total_cents',v_total,
    'commission_cents',v_commission,
    'zero_price',(v_total=0),
    'calculation_fingerprint',v_fp,
    'updated_at',(select updated_at from public.reservation_pricing where id=v_pricing_id),
    'created',v_old is null
  );
end $$;
revoke all on function public.save_reservation_commercial_pricing(uuid,uuid,timestamptz,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) from public, anon, service_role;
grant execute on function public.save_reservation_commercial_pricing(uuid,uuid,timestamptz,uuid,uuid,uuid,text,text,numeric,text,date,text,text,text,jsonb,jsonb) to authenticated;

commit;
