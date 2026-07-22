-- Phase 9: Master definitions / Tanımlamalar center.
-- Tenant-scoped master data only; no POS, channel sync, KBS, or e-invoice integration.

alter table public.room_categories
  add column if not exists min_occupancy integer not null default 1,
  add column if not exists max_adults integer not null default 2,
  add column if not exists max_children integer not null default 0,
  add column if not exists b2c_closed boolean not null default false,
  add column if not exists b2b_closed boolean not null default false,
  add column if not exists image_url text;

alter table public.room_categories drop constraint if exists room_categories_min_occupancy_check;
alter table public.room_categories add constraint room_categories_min_occupancy_check check (min_occupancy >= 0);
alter table public.room_categories drop constraint if exists room_categories_max_adults_check;
alter table public.room_categories add constraint room_categories_max_adults_check check (max_adults >= 0);
alter table public.room_categories drop constraint if exists room_categories_max_children_check;
alter table public.room_categories add constraint room_categories_max_children_check check (max_children >= 0);

create table if not exists public.board_types (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  description text,
  adult_extra_price_cents integer not null default 0,
  child_extra_price_cents integer not null default 0,
  unit_extra_price_cents integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint board_types_unique_code unique (hotel_id, code),
  constraint board_types_adult_price_check check (adult_extra_price_cents >= 0),
  constraint board_types_child_price_check check (child_extra_price_cents >= 0),
  constraint board_types_unit_price_check check (unit_extra_price_cents >= 0)
);

create table if not exists public.rate_types (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  description text,
  currency text not null,
  is_active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rate_types_unique_code unique (hotel_id, code),
  constraint rate_types_currency_check check (currency ~ '^[A-Z]{3}$')
);
create unique index if not exists rate_types_one_default_per_hotel on public.rate_types(hotel_id) where is_default;

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  type text not null check (type in ('revenue','payment','operational')),
  default_revenue_code_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint departments_unique_code unique (hotel_id, code)
);

create table if not exists public.revenue_codes (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  department_id uuid references public.departments(id) on delete set null,
  kind text not null check (kind in ('accommodation','food','beverage','extra','city_tax','payment','refund')),
  tax_rate_id uuid references public.tax_rates(id) on delete set null,
  default_price_cents integer not null default 0,
  is_active boolean not null default true,
  posts_to_folio boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint revenue_codes_unique_code unique (hotel_id, code),
  constraint revenue_codes_price_check check (default_price_cents >= 0)
);

alter table public.departments drop constraint if exists departments_default_revenue_code_id_fkey;
alter table public.departments add constraint departments_default_revenue_code_id_fkey foreign key (default_revenue_code_id) references public.revenue_codes(id) on delete set null;

alter table public.products
  add column if not exists department_id uuid references public.departments(id) on delete set null,
  add column if not exists revenue_code_id uuid references public.revenue_codes(id) on delete set null,
  add column if not exists tax_rate_id uuid references public.tax_rates(id) on delete set null,
  add column if not exists price_gross_cents integer,
  add column if not exists unit text,
  add column if not exists description text;
update public.products set price_gross_cents = unit_price_gross_cents where price_gross_cents is null;
alter table public.products alter column price_gross_cents set default 0;
alter table public.products drop constraint if exists products_price_gross_cents_check;
alter table public.products add constraint products_price_gross_cents_check check (price_gross_cents is null or price_gross_cents >= 0);

create table if not exists public.agencies (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  type text not null check (type in ('agency','company','tour_operator','ota')),
  contact_person text,
  email text,
  phone text,
  address text,
  tax_id text,
  commission_percent numeric(5,2) not null default 0,
  default_rate_type_id uuid references public.rate_types(id) on delete set null,
  default_payment_terms text,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agencies_unique_code unique (hotel_id, code),
  constraint agencies_commission_check check (commission_percent >= 0 and commission_percent <= 100)
);

create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null,
  channel_type text not null,
  agency_id uuid references public.agencies(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.reservations
  add column if not exists board_type_id uuid references public.board_types(id) on delete set null,
  add column if not exists rate_type_id uuid references public.rate_types(id) on delete set null,
  add column if not exists agency_id uuid references public.agencies(id) on delete set null;

create index if not exists board_types_hotel_id_idx on public.board_types(hotel_id);
create index if not exists rate_types_hotel_id_idx on public.rate_types(hotel_id);
create index if not exists departments_hotel_id_idx on public.departments(hotel_id);
create index if not exists revenue_codes_hotel_id_idx on public.revenue_codes(hotel_id);
create index if not exists products_revenue_code_id_idx on public.products(revenue_code_id);
create index if not exists agencies_hotel_id_idx on public.agencies(hotel_id);
create index if not exists channels_hotel_id_idx on public.channels(hotel_id);
create index if not exists reservations_board_type_id_idx on public.reservations(board_type_id);
create index if not exists reservations_rate_type_id_idx on public.reservations(rate_type_id);
create index if not exists reservations_agency_id_idx on public.reservations(agency_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['board_types','rate_types','departments','revenue_codes','agencies','channels'] LOOP
    EXECUTE format('drop trigger if exists set_%I_updated_at on public.%I', t, t);
    EXECUTE format('create trigger set_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
    EXECUTE format('alter table public.%I enable row level security', t);
    EXECUTE format('drop policy if exists "%s_select_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_select_member" on public.%I for select to authenticated using (public.is_hotel_member(hotel_id))', t, t);
    EXECUTE format('drop policy if exists "%s_insert_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_insert_member" on public.%I for insert to authenticated with check (public.is_hotel_member(hotel_id))', t, t);
    EXECUTE format('drop policy if exists "%s_update_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_update_member" on public.%I for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id))', t, t);
    EXECUTE format('drop policy if exists "%s_delete_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_delete_member" on public.%I for delete to authenticated using (public.is_hotel_member(hotel_id))', t, t);
  END LOOP;
END $$;
