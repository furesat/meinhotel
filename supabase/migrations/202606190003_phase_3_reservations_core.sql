-- Phase 3: reservations core only.

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  room_id uuid not null references public.rooms(id),
  primary_guest_id uuid not null references public.guests(id),
  status text not null default 'confirmed',
  check_in date not null,
  check_out date not null,
  adults integer not null default 1,
  children integer not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservations_check_out_after_check_in check (check_out > check_in),
  constraint reservations_adults_check check (adults >= 1),
  constraint reservations_children_check check (children >= 0),
  constraint reservations_status_check check (status in ('inquiry', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show'))
);

create table if not exists public.reservation_guests (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  guest_id uuid not null references public.guests(id),
  constraint reservation_guests_unique_reservation_guest unique (reservation_id, guest_id)
);

create index if not exists reservations_hotel_id_idx on public.reservations(hotel_id);
create index if not exists reservations_room_id_idx on public.reservations(room_id);
create index if not exists reservations_primary_guest_id_idx on public.reservations(primary_guest_id);
create index if not exists reservations_hotel_id_check_in_idx on public.reservations(hotel_id, check_in);
create index if not exists reservations_hotel_id_check_out_idx on public.reservations(hotel_id, check_out);

create index if not exists reservation_guests_hotel_id_idx on public.reservation_guests(hotel_id);
create index if not exists reservation_guests_reservation_id_idx on public.reservation_guests(reservation_id);
create index if not exists reservation_guests_guest_id_idx on public.reservation_guests(guest_id);

drop trigger if exists set_reservations_updated_at on public.reservations;
create trigger set_reservations_updated_at
before update on public.reservations
for each row
execute function public.set_updated_at();

create extension if not exists btree_gist;

alter table public.reservations drop constraint if exists reservations_no_double_booking;
alter table public.reservations
  add constraint reservations_no_double_booking
  exclude using gist (
    room_id with =,
    daterange(check_in, check_out, '[)') with &&
  )
  where (status in ('confirmed', 'checked_in'));

alter table public.reservations enable row level security;
alter table public.reservation_guests enable row level security;

create policy "members can select reservations" on public.reservations for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert reservations" on public.reservations for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update reservations" on public.reservations for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete reservations" on public.reservations for delete to authenticated using (public.is_hotel_member(hotel_id));

create policy "members can select reservation guests" on public.reservation_guests for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert reservation guests" on public.reservation_guests for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update reservation guests" on public.reservation_guests for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete reservation guests" on public.reservation_guests for delete to authenticated using (public.is_hotel_member(hotel_id));
