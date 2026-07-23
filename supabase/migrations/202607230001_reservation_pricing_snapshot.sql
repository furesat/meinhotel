-- Reservation-level nightly pricing snapshots and idempotent accommodation posting.
begin;

create unique index if not exists reservations_hotel_id_id_unique on public.reservations(hotel_id,id);
create unique index if not exists rate_plans_hotel_id_id_unique on public.rate_plans(hotel_id,id);
create unique index if not exists folio_entries_hotel_id_id_unique on public.folio_entries(hotel_id,id);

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
  constraint reservation_pricing_hotel_id_unique unique(hotel_id,id)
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
  constraint reservation_night_prices_hotel_pricing_fkey foreign key(hotel_id,reservation_pricing_id) references public.reservation_pricing(hotel_id,id) on delete cascade,
  constraint reservation_night_prices_hotel_folio_fkey foreign key(hotel_id,folio_entry_id) references public.folio_entries(hotel_id,id) on delete set null
);
create unique index if not exists reservation_night_prices_one_per_stay_date on public.reservation_night_prices(hotel_id,reservation_id,stay_date);
create unique index if not exists reservation_night_prices_folio_once on public.reservation_night_prices(hotel_id,folio_entry_id) where folio_entry_id is not null;
create index if not exists reservation_night_prices_due_idx on public.reservation_night_prices(hotel_id,reservation_id,posting_status,stay_date);

create table if not exists public.reservation_pricing_audit (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null, reservation_id uuid not null,
  reservation_pricing_id uuid references public.reservation_pricing(id) on delete set null,
  action text not null, reason text, old_values jsonb, new_values jsonb, changed_nights jsonb not null default '[]'::jsonb,
  posted_affected boolean not null default false, correction_folio_entry_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(), created_by uuid references auth.users(id),
  constraint reservation_pricing_audit_hotel_reservation_fkey foreign key(hotel_id,reservation_id) references public.reservations(hotel_id,id) on delete cascade
);
create index if not exists reservation_pricing_audit_reservation_idx on public.reservation_pricing_audit(hotel_id,reservation_id,created_at desc);

alter table public.reservation_pricing enable row level security;
alter table public.reservation_night_prices enable row level security;
alter table public.reservation_pricing_audit enable row level security;

create policy "members can select reservation pricing" on public.reservation_pricing for select to authenticated using(public.is_hotel_member(hotel_id));
create policy "members can select reservation night prices" on public.reservation_night_prices for select to authenticated using(public.is_hotel_member(hotel_id));
create policy "members can select reservation pricing audit" on public.reservation_pricing_audit for select to authenticated using(public.is_hotel_member(hotel_id));

create or replace function public.touch_reservation_pricing_updated_at() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at=now(); new.updated_by=auth.uid(); return new; end $$;
drop trigger if exists touch_reservation_pricing_updated_at on public.reservation_pricing;
create trigger touch_reservation_pricing_updated_at before update on public.reservation_pricing for each row execute function public.touch_reservation_pricing_updated_at();
drop trigger if exists touch_reservation_night_prices_updated_at on public.reservation_night_prices;
create trigger touch_reservation_night_prices_updated_at before update on public.reservation_night_prices for each row execute function public.touch_reservation_pricing_updated_at();

create or replace function public.recalculate_reservation_pricing_totals(p_pricing_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.reservation_pricing p set
    subtotal_cents=coalesce(x.subtotal,0), discount_cents=coalesce(x.discount,0), tax_cents=coalesce(x.tax,0), total_cents=coalesce(x.total,0),
    pricing_status=case when coalesce(x.total_nights,0)>0 and x.posted_nights=x.total_nights then 'fully_posted' when coalesce(x.posted_nights,0)>0 then 'partially_posted' else p.pricing_status end
  from (select reservation_pricing_id, sum(coalesce(manual_base_cents,original_base_cents)) subtotal, sum(discount_cents) discount, sum(tax_cents) tax, sum(final_cents) total, count(*) total_nights, count(*) filter(where posting_status in('posted','adjusted')) posted_nights from public.reservation_night_prices where reservation_pricing_id=p_pricing_id group by reservation_pricing_id) x
  where p.id=p_pricing_id and p.id=x.reservation_pricing_id;
end $$;

create or replace function public.post_reservation_accommodation_night(p_hotel_id uuid,p_reservation_night_price_id uuid,p_idempotency_key text,p_reason text default null) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare n public.reservation_night_prices%rowtype; r public.reservations%rowtype; f uuid; k text:=nullif(btrim(coalesce(p_idempotency_key,'')), '');
begin
  if k is null then raise exception 'pricing_idempotency_key_required' using errcode='PT400'; end if;
  if not public.is_hotel_member(p_hotel_id) then raise exception 'pricing_forbidden' using errcode='PT401'; end if;
  select * into n from public.reservation_night_prices where id=p_reservation_night_price_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  if n.posting_status in ('posted','adjusted') and n.folio_entry_id is not null then return jsonb_build_object('folio_entry_id',n.folio_entry_id,'created',false,'idempotent_replay',true); end if;
  select * into r from public.reservations where id=n.reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  insert into public.folio_entries(hotel_id,reservation_id,entry_type,description,quantity,unit_price_gross_cents,amount_cents,tax_rate_percent,posting_date,notes,audit_note,created_by)
  values(p_hotel_id,n.reservation_id,'charge','Accommodation '||n.stay_date::text,1,n.final_cents,n.final_cents,0,n.stay_date,jsonb_build_object('reservation_night_price_id',n.id,'source',n.source,'currency',n.currency,'idempotency_key',k)::text,p_reason,auth.uid()) returning id into f;
  update public.reservation_night_prices set posting_status='posted', folio_entry_id=f, posted_at=now() where id=n.id;
  perform public.recalculate_reservation_pricing_totals(n.reservation_pricing_id);
  insert into public.reservation_pricing_audit(hotel_id,reservation_id,reservation_pricing_id,action,reason,new_values,changed_nights,posted_affected,created_by) values(p_hotel_id,n.reservation_id,n.reservation_pricing_id,'post_night',p_reason,jsonb_build_object('folio_entry_id',f),jsonb_build_array(n.stay_date),true,auth.uid());
  return jsonb_build_object('folio_entry_id',f,'created',true,'idempotent_replay',false);
end $$;

grant execute on function public.recalculate_reservation_pricing_totals(uuid) to authenticated;
grant execute on function public.post_reservation_accommodation_night(uuid,uuid,text,text) to authenticated;
commit;
