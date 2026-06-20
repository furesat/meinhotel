-- Phase 9: Products / services catalog ("Artikel" / Tanımlar).
-- A per-hotel catalog of sellable products and services that can be added to a
-- folio (as invoice items). Prices are GROSS integer cents; the VAT rate is
-- resolved from the configurable public.tax_rates by `kind` when an item is
-- posted (never hardcoded here).
--
-- Depends on: hotels, public.set_updated_at(), public.is_hotel_member(uuid).

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text,
  name text not null,
  -- free-text group used purely for organising the catalog (Artikelgruppe)
  category text,
  -- maps to invoice_items.kind so the tax rate can be resolved on posting
  kind text not null default 'extra' check (kind in ('accommodation', 'food', 'extra', 'city_tax')),
  -- GROSS unit price (incl. VAT), integer cents
  unit_price_gross_cents integer not null default 0,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_hotel_id_idx on public.products(hotel_id);
create index if not exists products_hotel_id_active_idx on public.products(hotel_id, is_active);

drop trigger if exists set_products_updated_at on public.products;
create trigger set_products_updated_at
before update on public.products
for each row
execute function public.set_updated_at();

alter table public.products enable row level security;

create policy "members can select products" on public.products
  for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert products" on public.products
  for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update products" on public.products
  for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete products" on public.products
  for delete to authenticated using (public.is_hotel_member(hotel_id));
