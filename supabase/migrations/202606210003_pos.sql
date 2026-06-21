-- Point of Sale (POS) — extensible outlet / check / item model for bar,
-- restaurant and room-service sales. Checks settle either to a guest room
-- folio (via folio_entries, source='pos') or as a walk-in cash/card sale.

create table if not exists public.pos_outlets (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  default_department_id uuid references public.departments(id) on delete set null,
  default_revenue_code_id uuid references public.revenue_codes(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pos_outlets_unique_code unique (hotel_id, code),
  constraint pos_outlets_name_not_blank check (length(btrim(name)) > 0)
);

create table if not exists public.pos_checks (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  outlet_id uuid not null references public.pos_outlets(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete set null,
  table_label text,
  status text not null default 'open' check (status in ('open','settled','void')),
  settlement_method text check (settlement_method in ('room','cash','card')),
  notes text,
  opened_at timestamptz not null default now(),
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.pos_check_items (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  check_id uuid not null references public.pos_checks(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  department_id uuid references public.departments(id) on delete set null,
  revenue_code_id uuid references public.revenue_codes(id) on delete set null,
  description text not null,
  quantity numeric not null default 1 check (quantity > 0),
  unit_price_gross_cents integer not null default 0,
  tax_rate_percent numeric not null default 0,
  line_gross_cents integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

alter table public.pos_outlets enable row level security;
alter table public.pos_checks enable row level security;
alter table public.pos_check_items enable row level security;

drop policy if exists "hotel members manage pos outlets" on public.pos_outlets;
create policy "hotel members manage pos outlets" on public.pos_outlets for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
drop policy if exists "hotel members manage pos checks" on public.pos_checks;
create policy "hotel members manage pos checks" on public.pos_checks for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
drop policy if exists "hotel members manage pos check items" on public.pos_check_items;
create policy "hotel members manage pos check items" on public.pos_check_items for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));

drop trigger if exists pos_outlets_set_updated_at on public.pos_outlets;
create trigger pos_outlets_set_updated_at before update on public.pos_outlets
  for each row execute function public.set_updated_at();
drop trigger if exists pos_checks_set_updated_at on public.pos_checks;
create trigger pos_checks_set_updated_at before update on public.pos_checks
  for each row execute function public.set_updated_at();

create index if not exists pos_outlets_hotel_id_idx on public.pos_outlets(hotel_id);
create index if not exists pos_checks_hotel_status_idx on public.pos_checks(hotel_id, status);
create index if not exists pos_checks_outlet_id_idx on public.pos_checks(outlet_id);
create index if not exists pos_checks_reservation_id_idx on public.pos_checks(reservation_id);
create index if not exists pos_check_items_check_id_idx on public.pos_check_items(check_id);
create index if not exists pos_check_items_hotel_id_idx on public.pos_check_items(hotel_id);
