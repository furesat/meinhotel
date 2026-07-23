-- Reservation-level nightly pricing snapshots and idempotent accommodation posting.
begin;

-- Prerequisites are explicit: this migration depends on the hardened PMS and
-- financial RPC layers instead of re-implementing their guards.
do $$ begin
  if to_regclass('public.reservations') is null then raise exception 'migration_prerequisite_missing: reservations'; end if;
  if to_regclass('public.rate_plans') is null then raise exception 'migration_prerequisite_missing: rate_plans'; end if;
  if to_regclass('public.folio_entries') is null then raise exception 'migration_prerequisite_missing: folio_entries'; end if;
  if to_regclass('public.financial_txn_idempotency') is null then raise exception 'migration_prerequisite_missing: financial_txn_idempotency — apply 20260721180000 first'; end if;
  if to_regprocedure('public.pms_folio_txn_guard(uuid, uuid, boolean)') is null then raise exception 'migration_prerequisite_missing: pms_folio_txn_guard'; end if;
  if to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is null then raise exception 'migration_prerequisite_missing: pms_txn_idem_claim'; end if;
  if to_regprocedure('public.pms_txn_idem_complete(uuid, text, text, jsonb, uuid, uuid[])') is null then raise exception 'migration_prerequisite_missing: pms_txn_idem_complete'; end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='folio_entries' and column_name='source') then raise exception 'migration_prerequisite_missing: folio_entries.source'; end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='folio_entries' and column_name='external_ref') then raise exception 'migration_prerequisite_missing: folio_entries.external_ref'; end if;
end $$;

create unique index if not exists reservations_hotel_id_id_unique on public.reservations(hotel_id,id);
create unique index if not exists rate_plans_hotel_id_id_unique on public.rate_plans(hotel_id,id);
create unique index if not exists folio_entries_hotel_id_id_unique on public.folio_entries(hotel_id,id);
create unique index if not exists folio_entries_hotel_reservation_id_unique on public.folio_entries(hotel_id,reservation_id,id);

create table if not exists public.reservation_pricing (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null,
  reservation_id uuid not null,
  price_mode text not null check (price_mode in ('automatic','manual_nightly','manual_total')),
  rate_plan_id uuid,
  currency text not null check (currency = upper(currency) and currency ~ '^[A-Z]{3}$'),
  subtotal_cents integer not null default 0 check (subtotal_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  pricing_status text not null default 'draft' check (pricing_status in ('draft','confirmed','partially_posted','fully_posted')),
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  constraint reservation_pricing_hotel_reservation_fkey foreign key(hotel_id,reservation_id) references public.reservations(hotel_id,id) on delete cascade,
  constraint reservation_pricing_hotel_rate_plan_fkey foreign key(hotel_id,rate_plan_id) references public.rate_plans(hotel_id,id) on delete restrict,
  constraint reservation_pricing_hotel_id_unique unique(hotel_id,id),
  constraint reservation_pricing_hotel_reservation_id_unique unique(hotel_id,reservation_id,id)
);

create unique index if not exists reservation_pricing_one_active_per_reservation on public.reservation_pricing(hotel_id,reservation_id);
create index if not exists reservation_pricing_hotel_status_idx on public.reservation_pricing(hotel_id,pricing_status);

create table if not exists public.reservation_night_prices (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null,
  reservation_id uuid not null,
  reservation_pricing_id uuid not null,
  stay_date date not null,
  currency text not null check (currency = upper(currency) and currency ~ '^[A-Z]{3}$'),
  source text not null check (source in ('rate_engine','manual_nightly','manual_total','manual_night_override')),
  original_base_cents integer not null default 0 check (original_base_cents >= 0),
  manual_base_cents integer check (manual_base_cents is null or manual_base_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  final_cents integer not null check (final_cents >= 0),
  posting_status text not null default 'unposted' check (posting_status in ('unposted','posted','adjusted')),
  folio_entry_id uuid,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_night_prices_hotel_reservation_fkey foreign key(hotel_id,reservation_id) references public.reservations(hotel_id,id) on delete cascade,
  constraint reservation_night_prices_hotel_pricing_reservation_fkey foreign key(hotel_id,reservation_id,reservation_pricing_id) references public.reservation_pricing(hotel_id,reservation_id,id) on delete cascade,
  constraint reservation_night_prices_hotel_reservation_folio_fkey foreign key(hotel_id,reservation_id,folio_entry_id) references public.folio_entries(hotel_id,reservation_id,id) on delete set null,
  constraint reservation_night_prices_math_check check (final_cents = greatest(0, coalesce(manual_base_cents, original_base_cents) + tax_cents - discount_cents))
);
create unique index if not exists reservation_night_prices_one_per_stay_date on public.reservation_night_prices(hotel_id,reservation_id,stay_date);
create unique index if not exists reservation_night_prices_folio_once on public.reservation_night_prices(hotel_id,folio_entry_id) where folio_entry_id is not null;
create index if not exists reservation_night_prices_due_idx on public.reservation_night_prices(hotel_id,reservation_id,posting_status,stay_date);

create table if not exists public.reservation_pricing_audit (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null, reservation_id uuid not null,
  reservation_pricing_id uuid,
  action text not null, reason text, old_values jsonb, new_values jsonb, changed_nights jsonb not null default '[]'::jsonb,
  posted_affected boolean not null default false, correction_folio_entry_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(), created_by uuid references auth.users(id),
  constraint reservation_pricing_audit_hotel_pricing_reservation_fkey foreign key(hotel_id,reservation_id,reservation_pricing_id) references public.reservation_pricing(hotel_id,reservation_id,id) on delete cascade,
  constraint reservation_pricing_audit_hotel_reservation_fkey foreign key(hotel_id,reservation_id) references public.reservations(hotel_id,id) on delete cascade
);
create index if not exists reservation_pricing_audit_reservation_idx on public.reservation_pricing_audit(hotel_id,reservation_id,created_at desc);

alter table public.reservation_pricing enable row level security;
alter table public.reservation_night_prices enable row level security;
alter table public.reservation_pricing_audit enable row level security;

drop policy if exists "members can select reservation pricing" on public.reservation_pricing;
drop policy if exists "members can select reservation night prices" on public.reservation_night_prices;
drop policy if exists "members can select reservation pricing audit" on public.reservation_pricing_audit;
create policy "members can select reservation pricing" on public.reservation_pricing for select to authenticated using(public.is_hotel_member(hotel_id));
create policy "members can select reservation night prices" on public.reservation_night_prices for select to authenticated using(public.is_hotel_member(hotel_id));
create policy "members can select reservation pricing audit" on public.reservation_pricing_audit for select to authenticated using(public.is_hotel_member(hotel_id));

create or replace function public.touch_reservation_pricing_updated_at() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at=now(); new.updated_by=auth.uid(); return new; end $$;
drop trigger if exists touch_reservation_pricing_updated_at on public.reservation_pricing;
create trigger touch_reservation_pricing_updated_at before update on public.reservation_pricing for each row execute function public.touch_reservation_pricing_updated_at();
drop trigger if exists touch_reservation_night_prices_updated_at on public.reservation_night_prices;
create trigger touch_reservation_night_prices_updated_at before update on public.reservation_night_prices for each row execute function public.touch_reservation_pricing_updated_at();

create or replace function public.validate_reservation_night_price() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare p public.reservation_pricing%rowtype; r public.reservations%rowtype; f public.folio_entries%rowtype;
begin
  select * into p from public.reservation_pricing where id=new.reservation_pricing_id and hotel_id=new.hotel_id and reservation_id=new.reservation_id;
  if not found then raise exception 'pricing_header_mismatch' using errcode='PT409'; end if;
  if new.currency <> p.currency then raise exception 'pricing_currency_mismatch' using errcode='PT409'; end if;
  select * into r from public.reservations where id=new.reservation_id and hotel_id=new.hotel_id;
  if not found then raise exception 'pricing_reservation_not_found' using errcode='PT404'; end if;
  if new.stay_date < r.check_in or new.stay_date >= r.check_out then raise exception 'pricing_stay_date_outside_reservation' using errcode='PT422'; end if;
  if new.folio_entry_id is not null then
    select * into f from public.folio_entries where id=new.folio_entry_id and hotel_id=new.hotel_id and reservation_id=new.reservation_id;
    if not found then raise exception 'pricing_folio_mismatch' using errcode='PT409'; end if;
  end if;
  return new;
end $$;
drop trigger if exists validate_reservation_night_price on public.reservation_night_prices;
create trigger validate_reservation_night_price before insert or update on public.reservation_night_prices for each row execute function public.validate_reservation_night_price();

create or replace function public.recalculate_reservation_pricing_totals(p_pricing_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.reservation_pricing p set
    subtotal_cents=coalesce(x.subtotal,0), discount_cents=coalesce(x.discount,0), tax_cents=coalesce(x.tax,0), total_cents=coalesce(x.total,0),
    pricing_status=case when coalesce(x.total_nights,0)>0 and x.posted_nights=x.total_nights then 'fully_posted' when coalesce(x.posted_nights,0)>0 then 'partially_posted' else p.pricing_status end
  from (select reservation_pricing_id, sum(coalesce(manual_base_cents,original_base_cents)) subtotal, sum(discount_cents) discount, sum(tax_cents) tax, sum(final_cents) total, count(*) total_nights, count(*) filter(where posting_status in('posted','adjusted')) posted_nights from public.reservation_night_prices where reservation_pricing_id=p_pricing_id group by reservation_pricing_id) x
  where p.id=p_pricing_id and p.id=x.reservation_pricing_id;
end $$;
revoke all on function public.recalculate_reservation_pricing_totals(uuid) from public, anon, authenticated, service_role;

create or replace function public.save_reservation_pricing_snapshot(p_hotel_id uuid,p_reservation_id uuid,p_price_mode text,p_rate_plan_id uuid,p_currency text,p_pricing_status text,p_nights jsonb,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_res public.reservations%rowtype; v_pricing_id uuid; v_reason text:=nullif(btrim(coalesce(p_reason,'')), ''); v_old jsonb; v_has_discount boolean; v_has_manual boolean; n jsonb;
begin
  if auth.uid() is null then raise exception 'pricing_auth_required' using errcode='PT401'; end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then raise exception 'pricing_forbidden' using errcode='42501'; end if;
  select * into v_res from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  if v_res.folio_locked then raise exception 'folio_locked' using errcode='PT423'; end if;
  if p_rate_plan_id is not null and not exists(select 1 from public.rate_plans where id=p_rate_plan_id and hotel_id=p_hotel_id) then raise exception 'pricing_rate_plan_invalid' using errcode='PT403'; end if;
  if p_price_mode not in ('automatic','manual_nightly','manual_total') then raise exception 'pricing_mode_invalid' using errcode='PT422'; end if;
  if coalesce(p_pricing_status,'draft') not in ('draft','confirmed') then raise exception 'pricing_status_invalid' using errcode='PT422'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'pricing_currency_invalid' using errcode='PT422'; end if;
  if jsonb_typeof(p_nights) <> 'array' or jsonb_array_length(p_nights)=0 then raise exception 'pricing_nights_required' using errcode='PT422'; end if;
  select exists(select 1 from jsonb_array_elements(p_nights) x where coalesce((x->>'discount_cents')::integer,0)>0), exists(select 1 from jsonb_array_elements(p_nights) x where x ? 'manual_base_cents' and x->>'manual_base_cents' is not null) into v_has_discount, v_has_manual;
  if v_has_manual and not public.has_hotel_role(p_hotel_id, array['owner','manager']) then raise exception 'pricing_override_forbidden' using errcode='42501'; end if;
  if v_has_discount and not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then raise exception 'pricing_discount_forbidden' using errcode='42501'; end if;
  select to_jsonb(p.*) into v_old from public.reservation_pricing p where p.hotel_id=p_hotel_id and p.reservation_id=p_reservation_id;
  insert into public.reservation_pricing(hotel_id,reservation_id,price_mode,rate_plan_id,currency,pricing_status,locked_at,created_by,updated_by)
  values(p_hotel_id,p_reservation_id,p_price_mode,p_rate_plan_id,p_currency,coalesce(p_pricing_status,'draft'),case when p_pricing_status='confirmed' then now() else null end,auth.uid(),auth.uid())
  on conflict(hotel_id,reservation_id) do update set price_mode=excluded.price_mode, rate_plan_id=excluded.rate_plan_id, currency=excluded.currency, pricing_status=excluded.pricing_status, locked_at=excluded.locked_at, updated_by=auth.uid()
  returning id into v_pricing_id;
  delete from public.reservation_night_prices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and reservation_pricing_id=v_pricing_id and posting_status='unposted';
  for n in select * from jsonb_array_elements(p_nights) loop
    insert into public.reservation_night_prices(hotel_id,reservation_id,reservation_pricing_id,stay_date,currency,source,original_base_cents,manual_base_cents,discount_cents,tax_cents,final_cents,posting_status)
    values(p_hotel_id,p_reservation_id,v_pricing_id,(n->>'stay_date')::date,p_currency,coalesce(n->>'source','rate_engine'),coalesce((n->>'original_base_cents')::integer,0),case when n ? 'manual_base_cents' and n->>'manual_base_cents' is not null then (n->>'manual_base_cents')::integer else null end,coalesce((n->>'discount_cents')::integer,0),coalesce((n->>'tax_cents')::integer,0),coalesce((n->>'final_cents')::integer,0),'unposted')
    on conflict(hotel_id,reservation_id,stay_date) do update set source=excluded.source, original_base_cents=excluded.original_base_cents, manual_base_cents=excluded.manual_base_cents, discount_cents=excluded.discount_cents, tax_cents=excluded.tax_cents, final_cents=excluded.final_cents
    where public.reservation_night_prices.posting_status='unposted';
  end loop;
  perform public.recalculate_reservation_pricing_totals(v_pricing_id);
  insert into public.reservation_pricing_audit(hotel_id,reservation_id,reservation_pricing_id,action,reason,old_values,new_values,changed_nights,posted_affected,created_by)
  values(p_hotel_id,p_reservation_id,v_pricing_id,case when p_pricing_status='confirmed' then 'confirm_pricing' else 'save_pricing' end,v_reason,v_old,(select to_jsonb(p.*) from public.reservation_pricing p where p.id=v_pricing_id),p_nights,false,auth.uid());
  return jsonb_build_object('reservation_pricing_id',v_pricing_id,'created',v_old is null);
end $$;
revoke all on function public.save_reservation_pricing_snapshot(uuid,uuid,text,uuid,text,text,jsonb,text) from public, anon, service_role;
grant execute on function public.save_reservation_pricing_snapshot(uuid,uuid,text,uuid,text,text,jsonb,text) to authenticated;

create or replace function public.post_reservation_accommodation_night(p_hotel_id uuid,p_reservation_night_price_id uuid,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare n public.reservation_night_prices%rowtype; f uuid; v_key text; v_fp text; v_claim jsonb; v_result jsonb; v_ids uuid[] := '{}';
begin
  if auth.uid() is null then raise exception 'pricing_auth_required' using errcode='PT401'; end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then raise exception 'pricing_post_forbidden' using errcode='42501'; end if;
  select * into n from public.reservation_night_prices where id=p_reservation_night_price_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  perform public.pms_folio_txn_guard(p_hotel_id, n.reservation_id, false);
  v_key := 'accommodation:' || n.id::text;
  v_fp := md5(jsonb_build_object('op','reservation_accommodation_night','hotel',p_hotel_id,'reservation',n.reservation_id,'night',n.id,'stay_date',n.stay_date,'amount',n.final_cents,'currency',n.currency)::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'reservation_accommodation_night', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;
  if n.posting_status in ('posted','adjusted') then
    v_result := jsonb_build_object('folio_entry_id',n.folio_entry_id,'created',false,'zero_amount',n.final_cents=0);
    perform public.pms_txn_idem_complete(p_hotel_id,'reservation_accommodation_night',v_key,v_result,n.folio_entry_id,case when n.folio_entry_id is null then '{}'::uuid[] else array[n.folio_entry_id] end);
    return v_result || jsonb_build_object('idempotent_replay', true);
  end if;
  if n.final_cents > 0 then
    insert into public.folio_entries(hotel_id,reservation_id,entry_type,description,quantity,unit_price_gross_cents,amount_cents,tax_rate_percent,posting_date,notes,audit_note,source,external_ref,created_by)
    values(p_hotel_id,n.reservation_id,'charge','Accommodation '||n.stay_date::text,1,n.final_cents,n.final_cents,0,n.stay_date,jsonb_build_object('reservation_night_price_id',n.id,'source',n.source,'currency',n.currency)::text,p_reason,'accommodation',v_key,auth.uid()) returning id into f;
    v_ids := array[f];
  end if;
  update public.reservation_night_prices set posting_status='posted', folio_entry_id=f, posted_at=now() where id=n.id;
  perform public.recalculate_reservation_pricing_totals(n.reservation_pricing_id);
  insert into public.reservation_pricing_audit(hotel_id,reservation_id,reservation_pricing_id,action,reason,new_values,changed_nights,posted_affected,correction_folio_entry_ids,created_by) values(p_hotel_id,n.reservation_id,n.reservation_pricing_id,'post_night',p_reason,jsonb_build_object('folio_entry_id',f,'zero_amount',n.final_cents=0),jsonb_build_array(n.stay_date),true,v_ids,auth.uid());
  v_result := jsonb_build_object('folio_entry_id',f,'created',true,'zero_amount',n.final_cents=0);
  perform public.pms_txn_idem_complete(p_hotel_id,'reservation_accommodation_night',v_key,v_result,f,v_ids);
  return v_result || jsonb_build_object('idempotent_replay', false);
end $$;
revoke all on function public.post_reservation_accommodation_night(uuid,uuid,text) from public, anon, service_role;
grant execute on function public.post_reservation_accommodation_night(uuid,uuid,text) to authenticated;
commit;
