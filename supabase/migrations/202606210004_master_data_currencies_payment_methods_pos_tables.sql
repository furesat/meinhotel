-- Master data: configurable currencies (with exchange rates), payment methods,
-- and POS tables. All editable per hotel; seeded with sensible defaults on
-- hotel creation. Money stays integer cents elsewhere — exchange_rate is
-- reference data relative to the hotel's primary currency.

create table if not exists public.currencies (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  symbol text not null default '',
  decimals integer not null default 2,
  exchange_rate numeric(18,6) not null default 1,
  is_default boolean not null default false,
  auto_update boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint currencies_unique_code unique (hotel_id, code),
  constraint currencies_code_check check (code ~ '^[A-Z]{3}$'),
  constraint currencies_decimals_check check (decimals >= 0 and decimals <= 4),
  constraint currencies_rate_check check (exchange_rate > 0)
);
create unique index if not exists currencies_one_default_per_hotel on public.currencies(hotel_id) where is_default;

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  -- maps to payments.method so recorded payments stay on the existing enum
  kind text not null default 'cash' check (kind in ('cash','card','bank_transfer','online')),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_unique_code unique (hotel_id, code)
);

create table if not exists public.pos_tables (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  outlet_id uuid references public.pos_outlets(id) on delete set null,
  name text not null,
  capacity integer not null default 4,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pos_tables_capacity_check check (capacity > 0)
);

alter table public.currencies enable row level security;
alter table public.payment_methods enable row level security;
alter table public.pos_tables enable row level security;

drop policy if exists "hotel members manage currencies" on public.currencies;
create policy "hotel members manage currencies" on public.currencies for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
drop policy if exists "hotel members manage payment methods" on public.payment_methods;
create policy "hotel members manage payment methods" on public.payment_methods for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
drop policy if exists "hotel members manage pos tables" on public.pos_tables;
create policy "hotel members manage pos tables" on public.pos_tables for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));

drop trigger if exists currencies_set_updated_at on public.currencies;
create trigger currencies_set_updated_at before update on public.currencies
  for each row execute function public.set_updated_at();
drop trigger if exists payment_methods_set_updated_at on public.payment_methods;
create trigger payment_methods_set_updated_at before update on public.payment_methods
  for each row execute function public.set_updated_at();
drop trigger if exists pos_tables_set_updated_at on public.pos_tables;
create trigger pos_tables_set_updated_at before update on public.pos_tables
  for each row execute function public.set_updated_at();

create index if not exists currencies_hotel_id_idx on public.currencies(hotel_id);
create index if not exists payment_methods_hotel_id_idx on public.payment_methods(hotel_id);
create index if not exists pos_tables_hotel_id_idx on public.pos_tables(hotel_id);
create index if not exists pos_tables_outlet_id_idx on public.pos_tables(outlet_id);
