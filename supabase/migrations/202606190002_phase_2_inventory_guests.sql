-- Phase 2: room categories, rooms, and guests only.

create table if not exists public.room_categories (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null,
  code text,
  max_occupancy integer not null default 2,
  base_price_cents integer,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint room_categories_max_occupancy_check check (max_occupancy > 0),
  constraint room_categories_base_price_cents_check check (base_price_cents is null or base_price_cents >= 0)
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  category_id uuid not null references public.room_categories(id),
  number text not null,
  floor text,
  housekeeping_status text not null default 'clean',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_unique_hotel_number unique (hotel_id, number),
  constraint rooms_housekeeping_status_check check (housekeeping_status in ('clean', 'dirty', 'inspected', 'out_of_order'))
);

create table if not exists public.guests (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  first_name text,
  last_name text not null,
  email text,
  phone text,
  address_line text,
  city text,
  zip text,
  country text,
  date_of_birth date,
  nationality text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists room_categories_hotel_id_idx on public.room_categories(hotel_id);
create index if not exists rooms_hotel_id_idx on public.rooms(hotel_id);
create index if not exists rooms_category_id_idx on public.rooms(category_id);
create index if not exists guests_hotel_id_idx on public.guests(hotel_id);
create index if not exists guests_hotel_id_last_name_idx on public.guests(hotel_id, last_name);

drop trigger if exists set_room_categories_updated_at on public.room_categories;
create trigger set_room_categories_updated_at
before update on public.room_categories
for each row
execute function public.set_updated_at();

drop trigger if exists set_rooms_updated_at on public.rooms;
create trigger set_rooms_updated_at
before update on public.rooms
for each row
execute function public.set_updated_at();

drop trigger if exists set_guests_updated_at on public.guests;
create trigger set_guests_updated_at
before update on public.guests
for each row
execute function public.set_updated_at();

alter table public.room_categories enable row level security;
alter table public.rooms enable row level security;
alter table public.guests enable row level security;

create policy "members can select room categories" on public.room_categories for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert room categories" on public.room_categories for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update room categories" on public.room_categories for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete room categories" on public.room_categories for delete to authenticated using (public.is_hotel_member(hotel_id));

create policy "members can select rooms" on public.rooms for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert rooms" on public.rooms for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update rooms" on public.rooms for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete rooms" on public.rooms for delete to authenticated using (public.is_hotel_member(hotel_id));

create policy "members can select guests" on public.guests for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert guests" on public.guests for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update guests" on public.guests for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete guests" on public.guests for delete to authenticated using (public.is_hotel_member(hotel_id));
