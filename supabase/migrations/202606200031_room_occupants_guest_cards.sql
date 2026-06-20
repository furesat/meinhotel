-- Room occupants + stay-specific guest cards.
-- Adds a professional PMS layer without removing legacy reservation fields.

create table if not exists public.room_stays (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  room_id uuid not null references public.rooms(id),
  check_in date not null,
  check_out date not null,
  status text not null default 'reserved',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint room_stays_date_check check (check_out > check_in),
  constraint room_stays_status_check check (status in ('reserved','in_house','departed','cancelled','no_show'))
);

create table if not exists public.stay_guests (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  room_stay_id uuid not null references public.room_stays(id) on delete cascade,
  guest_id uuid not null references public.guests(id),
  role text not null default 'ACCOMPANYING',
  occupant_status text not null default 'EXPECTED',
  age_at_checkin integer,
  arrival_date date not null,
  departure_date date not null,
  folio_window text not null default 'main',
  is_payer boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stay_guests_role_check check (role in ('PRIMARY','ACCOMPANYING','CHILD','INFANT','TEEN','SHARER','PAYER')),
  constraint stay_guests_status_check check (occupant_status in ('EXPECTED','IN_HOUSE','DEPARTED','REMOVED','NO_SHOW')),
  constraint stay_guests_date_check check (departure_date > arrival_date),
  constraint stay_guests_child_age_check check (role not in ('CHILD','INFANT','TEEN') or age_at_checkin is not null),
  constraint stay_guests_age_nonnegative_check check (age_at_checkin is null or age_at_checkin >= 0)
);

create table if not exists public.guest_cards (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  room_stay_id uuid not null references public.room_stays(id) on delete cascade,
  stay_guest_id uuid not null references public.stay_guests(id) on delete cascade,
  guest_profile_id uuid not null references public.guests(id),
  legal_first_name text,
  legal_last_name text,
  birth_date date,
  nationality text,
  document_type text,
  document_number text,
  address_line text,
  city text,
  zip text,
  country text,
  arrival_date date not null,
  departure_date date not null,
  signature text,
  privacy_consent boolean not null default false,
  marketing_consent boolean not null default false,
  police_status text not null default 'NOT_READY',
  completion_status text not null default 'DRAFT',
  missing_required_fields jsonb not null default '[]'::jsonb,
  completed_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guest_cards_completion_status_check check (completion_status in ('DRAFT','COMPLETED','VERIFIED','CANCELLED')),
  constraint guest_cards_police_status_check check (police_status in ('NOT_READY','READY','SENT','ACCEPTED','REJECTED')),
  constraint guest_cards_date_check check (departure_date > arrival_date),
  constraint guest_cards_one_per_stay_guest unique (stay_guest_id)
);

alter table public.folio_entries add column if not exists stay_guest_id uuid references public.stay_guests(id) on delete set null;

create unique index if not exists room_stays_reservation_room_dates_uidx on public.room_stays(reservation_id, room_id, check_in, check_out);
create index if not exists room_stays_hotel_room_dates_idx on public.room_stays(hotel_id, room_id, check_in, check_out);
create index if not exists room_stays_reservation_idx on public.room_stays(reservation_id);
create unique index if not exists stay_guests_room_stay_guest_uidx on public.stay_guests(room_stay_id, guest_id) where occupant_status <> 'REMOVED';
create index if not exists stay_guests_room_stay_idx on public.stay_guests(room_stay_id);
create index if not exists stay_guests_reservation_idx on public.stay_guests(reservation_id);
create index if not exists stay_guests_guest_idx on public.stay_guests(guest_id);
create unique index if not exists stay_guests_one_active_primary_uidx on public.stay_guests(room_stay_id) where role = 'PRIMARY' and occupant_status <> 'REMOVED';
create index if not exists guest_cards_reservation_idx on public.guest_cards(hotel_id, reservation_id);
create index if not exists guest_cards_room_stay_idx on public.guest_cards(room_stay_id);
create index if not exists guest_cards_guest_profile_idx on public.guest_cards(guest_profile_id);
create index if not exists folio_entries_stay_guest_idx on public.folio_entries(stay_guest_id);

create extension if not exists btree_gist;
alter table public.room_stays drop constraint if exists room_stays_no_double_booking;
alter table public.room_stays
  add constraint room_stays_no_double_booking
  exclude using gist (room_id with =, daterange(check_in, check_out, '[)') with &&)
  where (status in ('reserved','in_house'));

drop trigger if exists set_room_stays_updated_at on public.room_stays;
create trigger set_room_stays_updated_at before update on public.room_stays for each row execute function public.set_updated_at();
drop trigger if exists set_stay_guests_updated_at on public.stay_guests;
create trigger set_stay_guests_updated_at before update on public.stay_guests for each row execute function public.set_updated_at();
drop trigger if exists set_guest_cards_updated_at on public.guest_cards;
create trigger set_guest_cards_updated_at before update on public.guest_cards for each row execute function public.set_updated_at();

create or replace function public.enforce_stay_guest_dates_inside_room_stay()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  rs record;
begin
  select hotel_id, reservation_id, check_in, check_out into rs from public.room_stays where id = new.room_stay_id;
  if not found then raise exception 'Room stay not found.' using errcode = '23503'; end if;
  if new.hotel_id <> rs.hotel_id or new.reservation_id <> rs.reservation_id then raise exception 'Stay guest must match room stay hotel and reservation.' using errcode = '23514'; end if;
  if new.arrival_date < rs.check_in or new.departure_date > rs.check_out then raise exception 'Guest dates must be inside room stay dates.' using errcode = '23514'; end if;
  return new;
end;
$$;

drop trigger if exists enforce_stay_guest_dates_inside_room_stay on public.stay_guests;
create trigger enforce_stay_guest_dates_inside_room_stay before insert or update on public.stay_guests for each row execute function public.enforce_stay_guest_dates_inside_room_stay();

alter table public.room_stays enable row level security;
alter table public.stay_guests enable row level security;
alter table public.guest_cards enable row level security;

do $$ declare t text; begin
  foreach t in array array['room_stays','stay_guests','guest_cards'] loop
    execute format('drop policy if exists "members can select %1$s" on public.%1$I; create policy "members can select %1$s" on public.%1$I for select to authenticated using (public.is_hotel_member(hotel_id));', t);
    execute format('drop policy if exists "members can insert %1$s" on public.%1$I; create policy "members can insert %1$s" on public.%1$I for insert to authenticated with check (public.is_hotel_member(hotel_id));', t);
    execute format('drop policy if exists "members can update %1$s" on public.%1$I; create policy "members can update %1$s" on public.%1$I for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));', t);
    execute format('drop policy if exists "members can delete %1$s" on public.%1$I; create policy "members can delete %1$s" on public.%1$I for delete to authenticated using (public.is_hotel_member(hotel_id));', t);
  end loop;
end $$;

insert into public.room_stays (hotel_id, reservation_id, room_id, check_in, check_out, status)
select r.hotel_id, r.id, r.room_id, r.check_in, r.check_out,
  case r.status when 'checked_in' then 'in_house' when 'checked_out' then 'departed' when 'cancelled' then 'cancelled' when 'no_show' then 'no_show' else 'reserved' end
from public.reservations r
where r.room_id is not null
  and not exists (select 1 from public.room_stays rs where rs.reservation_id = r.id and rs.room_id = r.room_id and rs.check_in = r.check_in and rs.check_out = r.check_out);

insert into public.stay_guests (hotel_id, reservation_id, room_stay_id, guest_id, role, occupant_status, arrival_date, departure_date, folio_window, is_payer)
select rs.hotel_id, rs.reservation_id, rs.id, r.primary_guest_id, 'PRIMARY',
  case when r.status = 'checked_in' then 'IN_HOUSE' when r.status = 'checked_out' then 'DEPARTED' when r.status = 'no_show' then 'NO_SHOW' else 'EXPECTED' end,
  rs.check_in, rs.check_out, 'main', true
from public.room_stays rs
join public.reservations r on r.id = rs.reservation_id
where not exists (select 1 from public.stay_guests sg where sg.room_stay_id = rs.id and sg.guest_id = r.primary_guest_id and sg.role = 'PRIMARY');

insert into public.stay_guests (hotel_id, reservation_id, room_stay_id, guest_id, role, occupant_status, arrival_date, departure_date, folio_window)
select rs.hotel_id, rs.reservation_id, rs.id, rg.guest_id, 'ACCOMPANYING',
  case when r.status = 'checked_in' then 'IN_HOUSE' when r.status = 'checked_out' then 'DEPARTED' when r.status = 'no_show' then 'NO_SHOW' else 'EXPECTED' end,
  rs.check_in, rs.check_out, 'main'
from public.room_stays rs
join public.reservations r on r.id = rs.reservation_id
join public.reservation_guests rg on rg.reservation_id = r.id
where not exists (select 1 from public.stay_guests sg where sg.room_stay_id = rs.id and sg.guest_id = rg.guest_id and sg.occupant_status <> 'REMOVED');
