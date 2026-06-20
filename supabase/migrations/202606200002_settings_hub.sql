-- Phase 7: Settings hub configuration data.

alter table public.hotels
  add column if not exists address_street text,
  add column if not exists address_zip text,
  add column if not exists address_city text,
  add column if not exists contact_phone text,
  add column if not exists contact_email text,
  add column if not exists website text,
  add column if not exists checkin_time time not null default '15:00',
  add column if not exists checkout_time time not null default '11:00',
  add column if not exists default_language text not null default 'de',
  add column if not exists commercial_register text,
  add column if not exists city_tax_cents integer not null default 0,
  add column if not exists settings jsonb not null default '{}'::jsonb;

alter table public.hotels drop constraint if exists hotels_default_language_check;
alter table public.hotels add constraint hotels_default_language_check check (default_language in ('de', 'tr'));
alter table public.hotels drop constraint if exists hotels_city_tax_cents_check;
alter table public.hotels add constraint hotels_city_tax_cents_check check (city_tax_cents >= 0);

alter table public.rooms add column if not exists is_active boolean not null default true;

create table if not exists public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null,
  rate_percent numeric(6,3) not null,
  kind text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tax_rates_kind_check check (kind in ('accommodation', 'food', 'other', 'city_tax')),
  constraint tax_rates_rate_percent_check check (rate_percent >= 0 and rate_percent <= 100)
);

create index if not exists tax_rates_hotel_id_idx on public.tax_rates(hotel_id);

drop trigger if exists set_tax_rates_updated_at on public.tax_rates;
create trigger set_tax_rates_updated_at before update on public.tax_rates for each row execute function public.set_updated_at();

alter table public.tax_rates enable row level security;
create policy "members can select tax rates" on public.tax_rates for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert tax rates" on public.tax_rates for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update tax rates" on public.tax_rates for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete tax rates" on public.tax_rates for delete to authenticated using (public.is_hotel_member(hotel_id));

-- Re-assert same-hotel member visibility for team settings.
drop policy if exists "members can select hotel memberships" on public.hotel_members;
create policy "members can select hotel memberships" on public.hotel_members for select to authenticated using (user_id = auth.uid() or public.is_hotel_member(hotel_id));
