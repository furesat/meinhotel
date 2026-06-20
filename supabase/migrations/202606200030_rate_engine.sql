-- Configurable rate engine foundation: daily rates, policies, quote snapshots.

alter table public.hotels add column if not exists currency text not null default 'EUR';
alter table public.hotels add column if not exists timezone text not null default 'Europe/Vienna';

create table if not exists public.room_types (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null, code text, description text, standard_occupancy integer not null default 2,
  max_adults integer not null default 2, max_children integer not null default 2, max_total integer not null default 4,
  max_infants integer not null default 1, allows_extra_bed boolean not null default false, extra_bed_price_cents integer not null default 0,
  active boolean not null default true, created_at timestamptz not null default now(),
  constraint room_types_capacity_check check (standard_occupancy > 0 and max_adults > 0 and max_children >= 0 and max_total > 0 and max_infants >= 0 and extra_bed_price_cents >= 0)
);
create table if not exists public.age_bands (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null, min_age integer not null, max_age integer not null, guest_type text not null,
  counts_as_occupant boolean not null default true, counts_as_adult boolean not null default false, sort_order integer not null default 0, created_at timestamptz not null default now(),
  constraint age_bands_type_check check (guest_type in ('infant','child','teen','adult')), constraint age_bands_age_check check (min_age >= 0 and max_age >= min_age)
);
create table if not exists public.rate_plans (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null, code text not null, meal_plan text not null default 'RO', pricing_model text not null default 'PER_ROOM', is_refundable boolean not null default true,
  cancellation_policy text, parent_rate_plan_id uuid references public.rate_plans(id), derivation_type text, derivation_value numeric, active boolean not null default true, created_at timestamptz not null default now(),
  constraint rate_plans_pricing_model_check check (pricing_model in ('PER_ROOM','PER_PERSON','OCCUPANCY_BASED','DERIVED','PACKAGE')), constraint rate_plans_unique_code unique (hotel_id, code)
);
create table if not exists public.rate_calendar (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade,
  room_type_id uuid not null references public.room_types(id) on delete cascade, rate_plan_id uuid not null references public.rate_plans(id) on delete cascade,
  date date not null, base_price_cents integer not null, currency text not null default 'EUR', min_stay integer, max_stay integer,
  closed_to_arrival boolean not null default false, closed_to_departure boolean not null default false, stop_sell boolean not null default false,
  priority integer not null default 10, source text not null default 'manual', created_at timestamptz not null default now(),
  constraint rate_calendar_price_check check (base_price_cents >= 0), constraint rate_calendar_unique_priority unique (hotel_id, room_type_id, rate_plan_id, date, priority)
);
create table if not exists public.child_pricing_rules (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade,
  rate_plan_id uuid not null references public.rate_plans(id) on delete cascade, room_type_id uuid references public.room_types(id) on delete cascade, age_band_id uuid not null references public.age_bands(id) on delete cascade,
  pricing_type text not null, value_cents integer not null default 0, percentage numeric not null default 0, free_child_limit integer not null default 0, applies_per text not null default 'NIGHT', active boolean not null default true, created_at timestamptz not null default now(),
  constraint child_pricing_type_check check (pricing_type in ('FREE','FIXED','PERCENTAGE_OF_ADULT_EXTRA','PERCENTAGE_OF_BASE_RATE','MEAL_ONLY'))
);
create table if not exists public.occupancy_pricing_rules (id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade, room_type_id uuid not null references public.room_types(id) on delete cascade, rate_plan_id uuid not null references public.rate_plans(id) on delete cascade, occupancy integer not null, price_cents integer not null, active boolean not null default true, created_at timestamptz not null default now());
create table if not exists public.promotion_rules (id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade, name text not null, code text, promotion_type text not null, value numeric not null, min_nights integer, max_nights integer, booking_window_min_days integer, booking_window_max_days integer, stay_date_from date, stay_date_to date, stackable boolean not null default false, priority integer not null default 10, active boolean not null default true, created_at timestamptz not null default now(), constraint promotion_type_check check (promotion_type in ('PERCENTAGE','FIXED','STAY_PAY')));
create table if not exists public.tax_rules (id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade, name text not null, tax_type text not null, value numeric not null, applies_to text not null default 'TOTAL', min_age integer, max_age integer, included_in_price boolean not null default true, active boolean not null default true, created_at timestamptz not null default now(), constraint tax_type_check check (tax_type in ('PERCENTAGE','FIXED_PER_ROOM_PER_NIGHT','FIXED_PER_PERSON_PER_NIGHT','FIXED_PER_STAY')));
create table if not exists public.booking_quotes (id uuid primary key default gen_random_uuid(), hotel_id uuid not null references public.hotels(id) on delete cascade, room_type_id uuid references public.room_types(id), rate_plan_id uuid references public.rate_plans(id), check_in date not null, check_out date not null, adults integer not null, children jsonb not null default '[]'::jsonb, channel text not null default 'DIRECT', currency text not null default 'EUR', subtotal_cents integer not null, discount_cents integer not null default 0, tax_cents integer not null default 0, total_cents integer not null, breakdown jsonb not null, created_at timestamptz not null default now());
create table if not exists public.booking_quote_nights (id uuid primary key default gen_random_uuid(), quote_id uuid not null references public.booking_quotes(id) on delete cascade, date date not null, base_price_cents integer not null, adult_extra_cents integer not null default 0, child_cents integer not null default 0, meal_cents integer not null default 0, discount_cents integer not null default 0, tax_cents integer not null default 0, total_cents integer not null, applied_rules jsonb not null default '[]'::jsonb);

create unique index if not exists room_types_hotel_code_uidx on public.room_types(hotel_id, code) where code is not null;
create unique index if not exists age_bands_hotel_name_uidx on public.age_bands(hotel_id, name);
create index if not exists rate_calendar_lookup_idx on public.rate_calendar(hotel_id, room_type_id, rate_plan_id, date, priority desc);

alter table public.room_types enable row level security; alter table public.age_bands enable row level security; alter table public.rate_plans enable row level security; alter table public.rate_calendar enable row level security; alter table public.child_pricing_rules enable row level security; alter table public.occupancy_pricing_rules enable row level security; alter table public.promotion_rules enable row level security; alter table public.tax_rules enable row level security; alter table public.booking_quotes enable row level security; alter table public.booking_quote_nights enable row level security;

do $$ declare t text; begin foreach t in array array['room_types','age_bands','rate_plans','rate_calendar','child_pricing_rules','occupancy_pricing_rules','promotion_rules','tax_rules','booking_quotes'] loop execute format('drop policy if exists "members can select %1$s" on public.%1$I; create policy "members can select %1$s" on public.%1$I for select to authenticated using (public.is_hotel_member(hotel_id));', t); execute format('drop policy if exists "members can insert %1$s" on public.%1$I; create policy "members can insert %1$s" on public.%1$I for insert to authenticated with check (public.is_hotel_member(hotel_id));', t); execute format('drop policy if exists "members can update %1$s" on public.%1$I; create policy "members can update %1$s" on public.%1$I for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));', t); execute format('drop policy if exists "members can delete %1$s" on public.%1$I; create policy "members can delete %1$s" on public.%1$I for delete to authenticated using (public.is_hotel_member(hotel_id));', t); end loop; end $$;
drop policy if exists "members can select quote nights" on public.booking_quote_nights;
create policy "members can select quote nights" on public.booking_quote_nights for select to authenticated using (exists (select 1 from public.booking_quotes q where q.id = quote_id and public.is_hotel_member(q.hotel_id)));
drop policy if exists "members can insert quote nights" on public.booking_quote_nights;
create policy "members can insert quote nights" on public.booking_quote_nights for insert to authenticated with check (exists (select 1 from public.booking_quotes q where q.id = quote_id and public.is_hotel_member(q.hotel_id)));

create or replace function public.seed_rate_demo_data(target_hotel_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  rt uuid;
  rp uuid;
  infant uuid;
  child uuid;
  teen uuid;
begin
  if not public.is_hotel_member(target_hotel_id) then
    raise exception 'Hotel access denied' using errcode = '42501';
  end if;

  update public.hotels set name = coalesce(name, 'Dorana Art Hotel'), currency = 'EUR', timezone = 'Europe/Vienna' where id = target_hotel_id;

  insert into public.room_types (hotel_id, name, code, standard_occupancy, max_adults, max_children, max_total, max_infants, allows_extra_bed, extra_bed_price_cents)
  values (target_hotel_id, 'Deluxe Room', 'DLX', 2, 3, 2, 4, 1, true, 2500)
  on conflict (hotel_id, code) where code is not null do update set standard_occupancy = excluded.standard_occupancy, max_adults = excluded.max_adults, max_children = excluded.max_children, max_total = excluded.max_total, max_infants = excluded.max_infants, allows_extra_bed = excluded.allows_extra_bed, extra_bed_price_cents = excluded.extra_bed_price_cents;
  select id into rt from public.room_types where hotel_id = target_hotel_id and code = 'DLX' limit 1;

  insert into public.age_bands (hotel_id, name, min_age, max_age, guest_type, counts_as_occupant, counts_as_adult, sort_order) values
  (target_hotel_id, 'Infant', 0, 2, 'infant', false, false, 10),
  (target_hotel_id, 'Child', 3, 12, 'child', true, false, 20),
  (target_hotel_id, 'Teen', 13, 17, 'teen', true, false, 30),
  (target_hotel_id, 'Adult', 18, 99, 'adult', true, true, 40)
  on conflict (hotel_id, name) do update set min_age = excluded.min_age, max_age = excluded.max_age, guest_type = excluded.guest_type, counts_as_occupant = excluded.counts_as_occupant, counts_as_adult = excluded.counts_as_adult;
  select id into infant from public.age_bands where hotel_id = target_hotel_id and name = 'Infant' limit 1;
  select id into child from public.age_bands where hotel_id = target_hotel_id and name = 'Child' limit 1;
  select id into teen from public.age_bands where hotel_id = target_hotel_id and name = 'Teen' limit 1;

  insert into public.rate_plans (hotel_id, name, code, meal_plan, pricing_model, is_refundable)
  values (target_hotel_id, 'Best Available Rate', 'BAR', 'BB', 'PER_ROOM', true)
  on conflict (hotel_id, code) do update set meal_plan = excluded.meal_plan, pricing_model = excluded.pricing_model;
  select id into rp from public.rate_plans where hotel_id = target_hotel_id and code = 'BAR' limit 1;

  insert into public.rate_calendar (hotel_id, room_type_id, rate_plan_id, date, base_price_cents, currency, min_stay, stop_sell, priority, source)
  select target_hotel_id, rt, rp, current_date + offs, case when extract(isodow from current_date + offs) in (5,6) then 18000 else 16000 end, 'EUR', 1, false, 10, 'demo_seed'
  from generate_series(0, 29) offs
  on conflict (hotel_id, room_type_id, rate_plan_id, date, priority) do update set base_price_cents = excluded.base_price_cents;

  insert into public.child_pricing_rules (hotel_id, rate_plan_id, room_type_id, age_band_id, pricing_type, value_cents)
  values (target_hotel_id, rp, rt, infant, 'FREE', 0), (target_hotel_id, rp, rt, child, 'FIXED', 2500), (target_hotel_id, rp, rt, teen, 'FIXED', 4000)
  on conflict do nothing;

  insert into public.tax_rules (hotel_id, name, tax_type, value, included_in_price, active)
  values (target_hotel_id, 'VAT included', 'PERCENTAGE', 10, true, true)
  on conflict do nothing;
  insert into public.tax_rules (hotel_id, name, tax_type, value, min_age, included_in_price, active)
  values (target_hotel_id, 'City tax', 'FIXED_PER_PERSON_PER_NIGHT', 200, 15, false, true)
  on conflict do nothing;
end;
$$;
revoke all on function public.seed_rate_demo_data(uuid) from public;
grant execute on function public.seed_rate_demo_data(uuid) to authenticated;
