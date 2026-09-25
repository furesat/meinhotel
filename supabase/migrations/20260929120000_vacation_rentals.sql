-- Ferienwohnungen module, phase 1: portfolio + compliance + iCal channels.
--
-- * vr_properties: a holiday home / apartment house ("Objekt") with its own
--   address, municipality, EU 2024/1028 registration number, Vienna 90-day
--   rule, municipal Ortstaxe, arrival instructions, key-box code, owner and
--   commission. Each rentable apartment stays a normal room
--   (rooms.vr_property_id), so reservations, pricing, folio, invoices, the
--   booking engine, guest cards and the night audit work unchanged.
-- * vr_ical_feeds / vr_ical_exports: calendar sync with Airbnb, Booking.com,
--   Vrbo … over iCal — no partner API needed. Imported external bookings are
--   room_blocks of kind 'channel': the PMS conflict check already honours
--   every active block, and create_public_booking now counts channel blocks
--   as sold inventory next to out-of-order ones.
--
-- Idempotent. create_public_booking keeps its signature and grants.

create table if not exists public.vr_properties (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null,
  address_line text,
  zip text,
  city text,
  municipality text,
  country text not null default 'AT',
  registration_number text,
  vienna_day_cap boolean not null default false,
  city_tax_cents integer,
  check_in_time text,
  check_out_time text,
  arrival_instructions text,
  access_code text,
  wifi_name text,
  wifi_password text,
  owner_name text,
  owner_email text,
  owner_iban text,
  commission_percent numeric(5,2),
  cleaning_fee_cents integer,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vr_properties_hotel_id_id_key unique (hotel_id, id),
  constraint vr_properties_name_not_blank check (length(btrim(name)) > 0),
  constraint vr_properties_city_tax_check check (city_tax_cents is null or city_tax_cents >= 0),
  constraint vr_properties_commission_check check (commission_percent is null or (commission_percent >= 0 and commission_percent <= 100)),
  constraint vr_properties_cleaning_fee_check check (cleaning_fee_cents is null or cleaning_fee_cents >= 0)
);
create index if not exists vr_properties_hotel_idx on public.vr_properties (hotel_id, name);

drop trigger if exists set_vr_properties_updated_at on public.vr_properties;
create trigger set_vr_properties_updated_at before update on public.vr_properties
  for each row execute function public.set_updated_at();

alter table public.vr_properties enable row level security;
drop policy if exists "vr_properties_select_member" on public.vr_properties;
create policy "vr_properties_select_member" on public.vr_properties
  for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "vr_properties_write_manager" on public.vr_properties;
create policy "vr_properties_write_manager" on public.vr_properties
  for all to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager']));
grant select, insert, update, delete on public.vr_properties to authenticated;

-- Apartments = rooms, grouped into an Objekt (same hotel enforced).
alter table public.rooms add column if not exists vr_property_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_hotel_id_id_key') then
    alter table public.rooms add constraint rooms_hotel_id_id_key unique (hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_vr_property_same_hotel_fk') then
    alter table public.rooms add constraint rooms_vr_property_same_hotel_fk
      foreign key (hotel_id, vr_property_id) references public.vr_properties(hotel_id, id);
  end if;
end $$;
create index if not exists rooms_vr_property_idx on public.rooms (vr_property_id) where vr_property_id is not null;

-- iCal import feeds (one per apartment and channel).
create table if not exists public.vr_ical_feeds (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  room_id uuid not null,
  label text not null default 'iCal',
  url text not null,
  is_active boolean not null default true,
  last_synced_at timestamptz,
  last_status text,
  last_error text,
  last_event_count integer,
  created_at timestamptz not null default now(),
  constraint vr_ical_feeds_hotel_id_id_key unique (hotel_id, id),
  constraint vr_ical_feeds_url_https check (url ~* '^https://'),
  constraint vr_ical_feeds_status_check check (last_status is null or last_status in ('ok', 'error'))
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_ical_feeds_room_fk') then
    alter table public.vr_ical_feeds add constraint vr_ical_feeds_room_fk
      foreign key (hotel_id, room_id) references public.rooms(hotel_id, id) on delete cascade;
  end if;
end $$;
create index if not exists vr_ical_feeds_room_idx on public.vr_ical_feeds (hotel_id, room_id);

alter table public.vr_ical_feeds enable row level security;
drop policy if exists "vr_ical_feeds_select_member" on public.vr_ical_feeds;
create policy "vr_ical_feeds_select_member" on public.vr_ical_feeds
  for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "vr_ical_feeds_write_front" on public.vr_ical_feeds;
create policy "vr_ical_feeds_write_front" on public.vr_ical_feeds
  for all to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']));
grant select, insert, update, delete on public.vr_ical_feeds to authenticated;

-- iCal export: one secret, unguessable token per apartment. The public feed
-- endpoint reads it with the service role; members see it to copy the link.
create table if not exists public.vr_ical_exports (
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  room_id uuid not null,
  token text not null,
  created_at timestamptz not null default now(),
  primary key (hotel_id, room_id),
  constraint vr_ical_exports_token_key unique (token),
  constraint vr_ical_exports_token_format check (token ~ '^[0-9a-f]{40}$')
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_ical_exports_room_fk') then
    alter table public.vr_ical_exports add constraint vr_ical_exports_room_fk
      foreign key (hotel_id, room_id) references public.rooms(hotel_id, id) on delete cascade;
  end if;
end $$;
alter table public.vr_ical_exports enable row level security;
drop policy if exists "vr_ical_exports_select_manager" on public.vr_ical_exports;
create policy "vr_ical_exports_select_manager" on public.vr_ical_exports
  for select to authenticated using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']));
drop policy if exists "vr_ical_exports_write_manager" on public.vr_ical_exports;
create policy "vr_ical_exports_write_manager" on public.vr_ical_exports
  for all to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager']));
grant select, insert, update, delete on public.vr_ical_exports to authenticated;

-- Imported channel bookings live in room_blocks.
alter table public.room_blocks add column if not exists source_feed_id uuid;
alter table public.room_blocks add column if not exists external_uid text;
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'room_blocks_kind_check') then
    alter table public.room_blocks drop constraint room_blocks_kind_check;
  end if;
  alter table public.room_blocks add constraint room_blocks_kind_check
    check (kind in ('out_of_order', 'out_of_service', 'channel'));
  if not exists (select 1 from pg_constraint where conname = 'room_blocks_source_feed_fk') then
    alter table public.room_blocks add constraint room_blocks_source_feed_fk
      foreign key (hotel_id, source_feed_id) references public.vr_ical_feeds(hotel_id, id) on delete cascade;
  end if;
end $$;
create unique index if not exists room_blocks_feed_uid_active_key
  on public.room_blocks (source_feed_id, external_uid)
  where source_feed_id is not null and released_at is null;

-- The public booking race check counts channel blocks as sold inventory.
create or replace function public.create_public_booking(
  p_hotel_id uuid,
  p_room_type_id uuid,
  p_rate_plan_id uuid,
  p_agency_id uuid,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_children integer,
  p_status text,
  p_board_type_id uuid,
  p_rate_type_id uuid,
  p_market_id uuid,
  p_segment_id uuid,
  p_source_id uuid,
  p_notes text,
  p_guest_first_name text,
  p_guest_last_name text,
  p_guest_email text,
  p_guest_phone text,
  p_guest_birth_date date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_guest_id uuid;
  v_reservation_id uuid;
  v_physical integer;
  v_max_occupied integer;
  v_min_free integer;
begin
  -- Tenant + validity: room type and rate plan must belong to THIS hotel.
  if not exists (
    select 1 from public.room_types
    where id = p_room_type_id and hotel_id = p_hotel_id and active
  ) then
    raise exception 'invalid_room_type' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.rate_plans
    where id = p_rate_plan_id and hotel_id = p_hotel_id and active
  ) then
    raise exception 'invalid_rate_plan' using errcode = '23514';
  end if;

  -- Serialize concurrent bookings for the same hotel + room type so the
  -- availability recheck below cannot race. Different room types never block.
  perform pg_advisory_xact_lock(
    hashtextextended(p_hotel_id::text || ':' || p_room_type_id::text, 0)
  );

  -- Physical, in-service rooms bridged to this room type.
  select count(*)
    into v_physical
  from public.rooms r
  join public.room_categories rc on rc.id = r.category_id
  where r.hotel_id = p_hotel_id
    and rc.room_type_id = p_room_type_id
    and coalesce(r.housekeeping_status, '') <> 'out_of_order';

  -- Peak blocking occupancy over the requested nights. A reservation counts
  -- once: via its assigned room's category, else via its room_type_id.
  select coalesce(max(occ), 0)
    into v_max_occupied
  from (
    select (
      select count(*)
      from public.reservations res
      where res.hotel_id = p_hotel_id
        and res.status in ('inquiry', 'confirmed', 'checked_in')
        and res.check_in <= gs::date
        and res.check_out > gs::date
        and (
          (res.room_id is not null and exists (
            select 1
            from public.rooms r
            join public.room_categories rc on rc.id = r.category_id
            where r.id = res.room_id and rc.room_type_id = p_room_type_id
          ))
          or (res.room_id is null and res.room_type_id = p_room_type_id)
        )
    ) as occ
    from generate_series(p_check_in::timestamp, (p_check_out - 1)::timestamp, interval '1 day') gs
  ) nights;

  if v_physical - v_max_occupied < 1 then
    raise exception 'booking_sold_out' using errcode = 'P0001';
  end if;

  -- Date-ranged out-of-order blocks (room_blocks) take a room out of
  -- inventory on exactly the nights they cover. Evaluated per night, together
  -- with that night's occupancy, so a renovation in the middle of the stay is
  -- honoured. Skipped when the room_blocks migration is not applied yet.
  if to_regclass('public.room_blocks') is not null then
    execute $q$
      select coalesce(min(free), 1)
      from (
        select $1 - (
                 select count(distinct b.room_id)
                 from public.room_blocks b
                 join public.rooms r on r.id = b.room_id
                 join public.room_categories rc on rc.id = r.category_id
                 where b.hotel_id = $2
                   and b.released_at is null
                   and b.kind in ('out_of_order', 'channel')
                   and rc.room_type_id = $3
                   and coalesce(r.housekeeping_status, '') <> 'out_of_order'
                   and b.start_date <= gs::date
                   and b.end_date > gs::date
               ) - (
                 select count(*)
                 from public.reservations res
                 where res.hotel_id = $2
                   and res.status in ('inquiry', 'confirmed', 'checked_in')
                   and res.check_in <= gs::date
                   and res.check_out > gs::date
                   and (
                     (res.room_id is not null and exists (
                       select 1
                       from public.rooms r2
                       join public.room_categories rc2 on rc2.id = r2.category_id
                       where r2.id = res.room_id and rc2.room_type_id = $3
                     ))
                     or (res.room_id is null and res.room_type_id = $3)
                   )
               ) as free
        from generate_series($4::timestamp, ($5 - 1)::timestamp, interval '1 day') gs
      ) nights
    $q$
    into v_min_free
    using v_physical, p_hotel_id, p_room_type_id, p_check_in, p_check_out;
    if v_min_free < 1 then
      raise exception 'booking_sold_out' using errcode = 'P0001';
    end if;
  end if;

  -- Find-or-create the guest by e-mail (same hotel) inside this transaction.
  select id
    into v_guest_id
  from public.guests
  where hotel_id = p_hotel_id and lower(email) = lower(p_guest_email)
  limit 1;
  if v_guest_id is null then
    insert into public.guests (hotel_id, first_name, last_name, email, phone, date_of_birth)
    values (p_hotel_id, p_guest_first_name, p_guest_last_name, p_guest_email, p_guest_phone, p_guest_birth_date)
    returning id into v_guest_id;
  end if;

  -- Floating reservation that allocates one unit of the room type.
  insert into public.reservations (
    hotel_id, primary_guest_id, status, check_in, check_out, adults, children, notes,
    reservation_type, rate_plan_id, board_type_id, rate_type_id, agency_id,
    market_id, segment_id, source_id, room_type_id
  )
  values (
    p_hotel_id, v_guest_id, p_status, p_check_in, p_check_out, p_adults, p_children, p_notes,
    'overnight', p_rate_plan_id, p_board_type_id, p_rate_type_id, p_agency_id,
    p_market_id, p_segment_id, p_source_id, p_room_type_id
  )
  returning id into v_reservation_id;

  return v_reservation_id;
end;
$$;
