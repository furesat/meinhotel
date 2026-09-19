-- Hotel Website Platform + Direct Booking Engine.
--
-- Adds the WEBSITE layer on top of the existing PMS. It deliberately owns only
-- marketing/website data and the web-booking transaction record; inventory,
-- pricing and reservations stay in the PMS tables and keep their own logic:
--   * availability  → rooms / room_categories / reservations (ARI snapshot)
--   * pricing       → rate_plans / rate_calendar / tax_rules (rate engine)
--   * reservations  → public.create_public_booking(...) (atomic, tenant-safe)
--
-- Every table is tenant scoped (hotel_id + RLS via public.is_hotel_member) and
-- every cross reference uses a SAME-HOTEL composite FK, so one tenant's website
-- can never point at another tenant's room type, rate plan or media.
--
-- Idempotent and PG-version safe: guards around every constraint/FK, no
-- "ON DELETE SET NULL (col)" syntax, safe to re-run in the Supabase SQL editor.

-- ─────────────────────────────────────────────────────────────────────────────
-- 0) Composite-unique targets needed by the same-hotel FKs below.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  spec record;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('rate_plans', 'rate_plans_hotel_id_id_key'),
      ('room_types', 'room_types_hotel_id_id_key')
    ) AS t(table_name, constraint_name)
  LOOP
    IF to_regclass('public.' || spec.table_name) IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conname = spec.constraint_name
           AND conrelid = ('public.' || spec.table_name)::regclass
       )
    THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (hotel_id, id)', spec.table_name, spec.constraint_name);
    END IF;
  END LOOP;
END $$;

-- reservations already carries a unique (hotel_id, id) index in every deployed
-- environment; create it defensively so the composite FK below always has a
-- target (a unique index is a valid FK target in Postgres).
create unique index if not exists reservations_hotel_id_id_unique on public.reservations(hotel_id, id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) website_sites — ONE row per tenant: the whole website configuration.
--    Branding, contact, content, policies, SEO and locales live here instead of
--    being scattered through components. A hotel without a row still gets a
--    working website: the app derives defaults from hotels + hotels.settings.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_sites (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  slug text not null,
  published boolean not null default true,
  default_locale text not null default 'de',
  locales text[] not null default array['de','en','tr']::text[],
  currency text,
  -- logo, favicon, colors, fonts, hero images
  brand jsonb not null default '{}'::jsonb,
  -- localized marketing copy: { "tagline": {"de": "...."}, "intro": {...}, ... }
  content jsonb not null default '{}'::jsonb,
  -- address, phone, email, social links, map coordinates
  contact jsonb not null default '{}'::jsonb,
  -- check-in/out times, cancellation / children / booking / tax policies
  policies jsonb not null default '{}'::jsonb,
  -- facility groups: [{ "code": "spa", "icon": "sparkles", "name": {...} }]
  facilities jsonb not null default '[]'::jsonb,
  -- title/description/og image/robots per locale
  seo jsonb not null default '{}'::jsonb,
  -- enabled payment modes, in the order they are offered to the guest
  payment_modes text[] not null default array['pay_at_hotel']::text[],
  -- provider-agnostic analytics ids ({"ga4":"G-...","plausible":"..."} )
  analytics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_sites_hotel_key unique (hotel_id),
  constraint website_sites_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  constraint website_sites_locales_not_empty check (array_length(locales, 1) >= 1)
);
create unique index if not exists website_sites_slug_uidx on public.website_sites(lower(slug));
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_sites_hotel_id_id_key' AND conrelid = 'public.website_sites'::regclass
  ) THEN
    ALTER TABLE public.website_sites ADD CONSTRAINT website_sites_hotel_id_id_key UNIQUE (hotel_id, id);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) website_domains — hostname → tenant. Globally unique so a hostname can
--    only ever resolve to ONE hotel (cross-tenant safety at the routing edge).
--    Covers both platform subdomains (hotel-a.fures.tech) and custom domains
--    (www.hotel-a.com). Unverified domains never resolve.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_domains (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  hostname text not null,
  is_primary boolean not null default false,
  verified boolean not null default false,
  verification_token text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_domains_hostname_format check (hostname ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$')
);
create unique index if not exists website_domains_hostname_uidx on public.website_domains(lower(hostname));
create index if not exists website_domains_hotel_idx on public.website_domains(hotel_id);
-- At most one primary domain per hotel (canonical URL / SEO).
create unique index if not exists website_domains_primary_uidx
  on public.website_domains(hotel_id) where is_primary;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) website_room_content — MARKETING content for a PMS room type. Operational
--    data (capacity, inventory, prices) stays in room_types / room_categories;
--    this only adds what a website needs. One row per room type, max.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_room_content (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  room_type_id uuid not null,
  slug text not null,
  title jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  highlights jsonb not null default '[]'::jsonb,
  amenities jsonb not null default '[]'::jsonb,
  images jsonb not null default '[]'::jsonb,
  size_sqm integer,
  bed_setup text,
  view_label jsonb not null default '{}'::jsonb,
  seo jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_room_content_room_key unique (hotel_id, room_type_id),
  constraint website_room_content_slug_key unique (hotel_id, slug),
  constraint website_room_content_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
  constraint website_room_content_size_check check (size_sqm is null or size_sqm > 0)
);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_room_content_room_type_same_hotel_fk'
      AND conrelid = 'public.website_room_content'::regclass
  ) THEN
    ALTER TABLE public.website_room_content
      ADD CONSTRAINT website_room_content_room_type_same_hotel_fk
      FOREIGN KEY (hotel_id, room_type_id) REFERENCES public.room_types (hotel_id, id) ON DELETE CASCADE;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) website_media — gallery / hero images. collection groups them; an optional
--    room_type_id attaches a picture to a room type.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_media (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  collection text not null default 'gallery',
  room_type_id uuid,
  url text not null,
  alt jsonb not null default '{}'::jsonb,
  caption jsonb not null default '{}'::jsonb,
  width integer,
  height integer,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_media_collection_check check (collection in ('hero','gallery','room','facility','offer'))
);
create index if not exists website_media_hotel_collection_idx on public.website_media(hotel_id, collection, sort_order);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_media_room_type_same_hotel_fk'
      AND conrelid = 'public.website_media'::regclass
  ) THEN
    ALTER TABLE public.website_media
      ADD CONSTRAINT website_media_room_type_same_hotel_fk
      FOREIGN KEY (hotel_id, room_type_id) REFERENCES public.room_types (hotel_id, id);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5) website_pages — CMS foundation. The fixed pages (home, rooms, …) render
--    from config; this table lets a hotel add further pages later without a
--    deploy. Body is a list of content blocks.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_pages (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  slug text not null,
  kind text not null default 'custom',
  title jsonb not null default '{}'::jsonb,
  excerpt jsonb not null default '{}'::jsonb,
  blocks jsonb not null default '[]'::jsonb,
  seo jsonb not null default '{}'::jsonb,
  hero_image_url text,
  published boolean not null default true,
  show_in_nav boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_pages_slug_key unique (hotel_id, slug),
  constraint website_pages_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
  constraint website_pages_kind_check check (kind in ('custom','about','facilities','location','legal','offer'))
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 6) website_offers — packages / campaigns. An offer may point at a rate plan
--    (same hotel), which pre-selects that plan in the booking engine.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_offers (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  slug text not null,
  title jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  badge jsonb not null default '{}'::jsonb,
  terms jsonb not null default '{}'::jsonb,
  image_url text,
  rate_plan_id uuid,
  promo_code text,
  min_nights integer,
  valid_from date,
  valid_to date,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_offers_slug_key unique (hotel_id, slug),
  constraint website_offers_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
  constraint website_offers_min_nights_check check (min_nights is null or min_nights > 0)
);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_offers_rate_plan_same_hotel_fk'
      AND conrelid = 'public.website_offers'::regclass
  ) THEN
    ALTER TABLE public.website_offers
      ADD CONSTRAINT website_offers_rate_plan_same_hotel_fk
      FOREIGN KEY (hotel_id, rate_plan_id) REFERENCES public.rate_plans (hotel_id, id);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7) website_extras — bookable upsells (breakfast, parking, transfer, …).
--    pricing_mode decides how the quantity is priced; the server recomputes
--    every amount, the browser's numbers are never trusted.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_extras (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  pricing_mode text not null default 'per_stay',
  price_cents integer not null default 0,
  currency text,
  max_quantity integer not null default 1,
  image_url text,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_extras_code_key unique (hotel_id, code),
  constraint website_extras_price_check check (price_cents >= 0),
  constraint website_extras_quantity_check check (max_quantity > 0),
  constraint website_extras_pricing_mode_check
    check (pricing_mode in ('per_stay','per_night','per_person','per_person_night','per_room','per_room_night'))
);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_extras_hotel_id_id_key' AND conrelid = 'public.website_extras'::regclass
  ) THEN
    ALTER TABLE public.website_extras ADD CONSTRAINT website_extras_hotel_id_id_key UNIQUE (hotel_id, id);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8) website_bookings — the WEB TRANSACTION behind one or more real PMS
--    reservations: guest-facing reference + unguessable token (confirmation
--    page lookup without auth), the server-computed price snapshot, the chosen
--    payment mode and the idempotency key that makes a double submit a no-op.
--    Reservation business logic is NOT duplicated here.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_bookings (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reference text not null,
  public_token uuid not null default gen_random_uuid(),
  idempotency_key text,
  locale text not null default 'de',
  status text not null default 'confirmed',
  check_in date not null,
  check_out date not null,
  nights integer not null,
  rooms integer not null default 1,
  adults integer not null,
  child_ages jsonb not null default '[]'::jsonb,
  guest_first_name text not null,
  guest_last_name text not null,
  guest_email text not null,
  guest_phone text not null,
  guest_country text,
  guest_address text,
  special_requests text,
  currency text not null,
  rooms_total_cents integer not null default 0,
  extras_total_cents integer not null default 0,
  tax_cents integer not null default 0,
  total_cents integer not null default 0,
  payment_mode text not null default 'pay_at_hotel',
  payment_status text not null default 'due_at_hotel',
  payment_reference text,
  -- Full server-side quote snapshot (per-room, per-extra, policies) so the
  -- confirmation page and later e-mails never recompute a historical price.
  quote jsonb not null default '{}'::jsonb,
  source text not null default 'website',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_bookings_reference_key unique (hotel_id, reference),
  constraint website_bookings_token_key unique (public_token),
  constraint website_bookings_nights_check check (nights > 0 and check_out > check_in),
  constraint website_bookings_rooms_check check (rooms > 0),
  constraint website_bookings_totals_check check (rooms_total_cents >= 0 and extras_total_cents >= 0 and total_cents >= 0),
  constraint website_bookings_status_check check (status in ('pending','confirmed','cancelled')),
  constraint website_bookings_payment_mode_check
    check (payment_mode in ('pay_at_hotel','card_guarantee','deposit','prepaid')),
  constraint website_bookings_payment_status_check
    check (payment_status in ('due_at_hotel','pending','authorized','partially_paid','paid','failed'))
);
create unique index if not exists website_bookings_idempotency_uidx
  on public.website_bookings(hotel_id, idempotency_key) where idempotency_key is not null;
create index if not exists website_bookings_hotel_created_idx on public.website_bookings(hotel_id, created_at desc);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_bookings_hotel_id_id_key' AND conrelid = 'public.website_bookings'::regclass
  ) THEN
    ALTER TABLE public.website_bookings ADD CONSTRAINT website_bookings_hotel_id_id_key UNIQUE (hotel_id, id);
  END IF;
END $$;

-- One row per PMS reservation created by the web booking (multi-room stays
-- create several reservations — each one is a real PMS reservation).
create table if not exists public.website_booking_rooms (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  booking_id uuid not null,
  reservation_id uuid not null,
  room_type_id uuid not null,
  rate_plan_id uuid not null,
  room_label text,
  rate_label text,
  adults integer not null,
  child_ages jsonb not null default '[]'::jsonb,
  total_cents integer not null default 0,
  tax_cents integer not null default 0,
  created_at timestamptz not null default now(),
  constraint website_booking_rooms_reservation_key unique (hotel_id, reservation_id)
);
create index if not exists website_booking_rooms_booking_idx on public.website_booking_rooms(booking_id);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_booking_rooms_booking_same_hotel_fk'
      AND conrelid = 'public.website_booking_rooms'::regclass
  ) THEN
    ALTER TABLE public.website_booking_rooms
      ADD CONSTRAINT website_booking_rooms_booking_same_hotel_fk
      FOREIGN KEY (hotel_id, booking_id) REFERENCES public.website_bookings (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_booking_rooms_reservation_same_hotel_fk'
      AND conrelid = 'public.website_booking_rooms'::regclass
  ) THEN
    ALTER TABLE public.website_booking_rooms
      ADD CONSTRAINT website_booking_rooms_reservation_same_hotel_fk
      FOREIGN KEY (hotel_id, reservation_id) REFERENCES public.reservations (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_booking_rooms_room_type_same_hotel_fk'
      AND conrelid = 'public.website_booking_rooms'::regclass
  ) THEN
    ALTER TABLE public.website_booking_rooms
      ADD CONSTRAINT website_booking_rooms_room_type_same_hotel_fk
      FOREIGN KEY (hotel_id, room_type_id) REFERENCES public.room_types (hotel_id, id);
  END IF;
END $$;

-- The extras the guest bought, priced by the server at booking time.
create table if not exists public.website_booking_extras (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  booking_id uuid not null,
  extra_id uuid,
  code text not null,
  label text not null,
  pricing_mode text not null,
  quantity integer not null default 1,
  unit_price_cents integer not null default 0,
  total_cents integer not null default 0,
  created_at timestamptz not null default now(),
  constraint website_booking_extras_quantity_check check (quantity > 0),
  constraint website_booking_extras_amount_check check (unit_price_cents >= 0 and total_cents >= 0)
);
create index if not exists website_booking_extras_booking_idx on public.website_booking_extras(booking_id);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_booking_extras_booking_same_hotel_fk'
      AND conrelid = 'public.website_booking_extras'::regclass
  ) THEN
    ALTER TABLE public.website_booking_extras
      ADD CONSTRAINT website_booking_extras_booking_same_hotel_fk
      FOREIGN KEY (hotel_id, booking_id) REFERENCES public.website_bookings (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_booking_extras_extra_same_hotel_fk'
      AND conrelid = 'public.website_booking_extras'::regclass
  ) THEN
    ALTER TABLE public.website_booking_extras
      ADD CONSTRAINT website_booking_extras_extra_same_hotel_fk
      FOREIGN KEY (hotel_id, extra_id) REFERENCES public.website_extras (hotel_id, id);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 9) updated_at triggers + tenant RLS (members only; the public website reads
--    through the service-role client exactly like the existing booking engine).
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'website_sites','website_domains','website_room_content','website_media',
    'website_pages','website_offers','website_extras','website_bookings'
  ] LOOP
    EXECUTE format('drop trigger if exists set_updated_at on public.%I;', t);
    EXECUTE format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at();',
      t
    );
  END LOOP;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'website_sites','website_domains','website_room_content','website_media','website_pages',
    'website_offers','website_extras','website_bookings','website_booking_rooms','website_booking_extras'
  ] LOOP
    EXECUTE format('alter table public.%I enable row level security;', t);
    EXECUTE format('drop policy if exists "members can select %1$s" on public.%1$I; create policy "members can select %1$s" on public.%1$I for select to authenticated using (public.is_hotel_member(hotel_id));', t);
    EXECUTE format('drop policy if exists "members can insert %1$s" on public.%1$I; create policy "members can insert %1$s" on public.%1$I for insert to authenticated with check (public.is_hotel_member(hotel_id));', t);
    EXECUTE format('drop policy if exists "members can update %1$s" on public.%1$I; create policy "members can update %1$s" on public.%1$I for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));', t);
    EXECUTE format('drop policy if exists "members can delete %1$s" on public.%1$I; create policy "members can delete %1$s" on public.%1$I for delete to authenticated using (public.is_hotel_member(hotel_id));', t);
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 10) create_website_booking — ONE transaction for a whole web booking.
--
--     It does NOT re-implement reservation creation: for every requested room it
--     calls public.create_public_booking(...), which already takes the advisory
--     lock, rechecks availability against live PMS inventory and find-or-creates
--     the guest. Because all calls share this transaction, room 2 sees room 1's
--     reservation — so a multi-room request can never oversell.
--
--     Idempotency: a repeated submit with the same key returns the ORIGINAL
--     booking instead of creating a second one (double-click / retry safe).
--
--     Money is passed in already computed by the server-side quote (never by the
--     browser); this function only records it.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.create_website_booking(
  p_hotel_id uuid,
  p_idempotency_key text,
  p_locale text,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_child_ages jsonb,
  p_rooms jsonb,
  p_extras jsonb,
  p_guest jsonb,
  p_totals jsonb,
  p_payment_mode text,
  p_status text,
  p_reservation_defaults jsonb,
  p_quote jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.website_bookings%rowtype;
  v_booking_id uuid;
  v_reference text;
  v_token uuid;
  v_room jsonb;
  v_extra jsonb;
  v_reservation_id uuid;
  v_reservation_ids uuid[] := array[]::uuid[];
  v_nights integer;
  v_child_count integer;
  v_attempts integer := 0;
  v_payment_status text;
  v_notes text;
begin
  if p_check_out <= p_check_in then
    raise exception 'invalid_stay' using errcode = '23514';
  end if;
  if jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms) < 1 then
    raise exception 'invalid_rooms' using errcode = '23514';
  end if;

  -- Idempotent replay: return the original booking untouched.
  if p_idempotency_key is not null and p_idempotency_key <> '' then
    select * into v_existing
    from public.website_bookings
    where hotel_id = p_hotel_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object(
        'booking_id', v_existing.id,
        'reference', v_existing.reference,
        'token', v_existing.public_token,
        'duplicate', true,
        'reservation_ids', coalesce(
          (select jsonb_agg(r.reservation_id) from public.website_booking_rooms r where r.booking_id = v_existing.id),
          '[]'::jsonb
        )
      );
    end if;
  end if;

  v_nights := (p_check_out - p_check_in);
  v_child_count := case when jsonb_typeof(p_child_ages) = 'array' then jsonb_array_length(p_child_ages) else 0 end;
  v_payment_status := case when coalesce(p_payment_mode, 'pay_at_hotel') = 'pay_at_hotel' then 'due_at_hotel' else 'pending' end;

  -- Guest-facing reference, unique within the hotel.
  loop
    v_attempts := v_attempts + 1;
    v_reference := upper(substr(md5(gen_random_uuid()::text), 1, 8));
    exit when not exists (
      select 1 from public.website_bookings where hotel_id = p_hotel_id and reference = v_reference
    );
    if v_attempts > 10 then
      raise exception 'reference_generation_failed' using errcode = 'P0001';
    end if;
  end loop;

  -- Concurrent double submit: the unique idempotency index decides the winner
  -- and the loser returns the winner's booking instead of failing the guest.
  begin
    insert into public.website_bookings (
      hotel_id, reference, idempotency_key, locale, status, check_in, check_out, nights, rooms,
      adults, child_ages, guest_first_name, guest_last_name, guest_email, guest_phone,
      guest_country, guest_address, special_requests, currency,
      rooms_total_cents, extras_total_cents, tax_cents, total_cents,
      payment_mode, payment_status, quote
    )
    values (
      p_hotel_id, v_reference, nullif(p_idempotency_key, ''), coalesce(p_locale, 'de'),
      case when coalesce(p_status, 'confirmed') = 'inquiry' then 'pending' else 'confirmed' end,
      p_check_in, p_check_out, v_nights, jsonb_array_length(p_rooms),
      p_adults, coalesce(p_child_ages, '[]'::jsonb),
      p_guest->>'first_name', p_guest->>'last_name', p_guest->>'email', p_guest->>'phone',
      p_guest->>'country', p_guest->>'address', p_guest->>'special_requests',
      coalesce(p_totals->>'currency', 'EUR'),
      coalesce((p_totals->>'rooms_total_cents')::integer, 0),
      coalesce((p_totals->>'extras_total_cents')::integer, 0),
      coalesce((p_totals->>'tax_cents')::integer, 0),
      coalesce((p_totals->>'total_cents')::integer, 0),
      coalesce(p_payment_mode, 'pay_at_hotel'), v_payment_status,
      coalesce(p_quote, '{}'::jsonb)
    )
    returning id, public_token into v_booking_id, v_token;
  exception when unique_violation then
    select * into v_existing
    from public.website_bookings
    where hotel_id = p_hotel_id
      and idempotency_key = nullif(p_idempotency_key, '');
    if not found then
      raise;
    end if;
    return jsonb_build_object(
      'booking_id', v_existing.id,
      'reference', v_existing.reference,
      'token', v_existing.public_token,
      'duplicate', true,
      'reservation_ids', coalesce(
        (select jsonb_agg(r.reservation_id) from public.website_booking_rooms r where r.booking_id = v_existing.id),
        '[]'::jsonb
      )
    );
  end;

  -- One REAL PMS reservation per requested room, created by the existing
  -- atomic booking function (availability recheck + advisory lock included).
  for v_room in select * from jsonb_array_elements(p_rooms) loop
    v_notes := concat_ws(
      E'\n',
      format('Web rezervasyon %s · %s · %s', v_reference, coalesce(v_room->>'room_label', ''), coalesce(v_room->>'rate_label', '')),
      nullif(p_guest->>'special_requests', ''),
      case when coalesce(p_extras, '[]'::jsonb) <> '[]'::jsonb
        then 'Ekstralar: ' || (
          select string_agg(format('%s x%s', e->>'label', coalesce(e->>'quantity', '1')), ', ')
          from jsonb_array_elements(p_extras) e
        )
        else null end
    );

    v_reservation_id := public.create_public_booking(
      p_hotel_id,
      (v_room->>'room_type_id')::uuid,
      (v_room->>'rate_plan_id')::uuid,
      nullif(p_reservation_defaults->>'agency_id', '')::uuid,
      p_check_in,
      p_check_out,
      coalesce((v_room->>'adults')::integer, p_adults),
      coalesce(jsonb_array_length(coalesce(v_room->'child_ages', '[]'::jsonb)), 0),
      coalesce(p_status, 'confirmed'),
      nullif(v_room->>'board_type_id', '')::uuid,
      nullif(v_room->>'rate_type_id', '')::uuid,
      nullif(p_reservation_defaults->>'market_id', '')::uuid,
      nullif(p_reservation_defaults->>'segment_id', '')::uuid,
      nullif(p_reservation_defaults->>'source_id', '')::uuid,
      v_notes,
      p_guest->>'first_name',
      p_guest->>'last_name',
      p_guest->>'email',
      p_guest->>'phone',
      nullif(p_guest->>'birth_date', '')::date
    );

    v_reservation_ids := v_reservation_ids || v_reservation_id;

    insert into public.website_booking_rooms (
      hotel_id, booking_id, reservation_id, room_type_id, rate_plan_id, room_label, rate_label,
      adults, child_ages, total_cents, tax_cents
    ) values (
      p_hotel_id, v_booking_id, v_reservation_id,
      (v_room->>'room_type_id')::uuid, (v_room->>'rate_plan_id')::uuid,
      v_room->>'room_label', v_room->>'rate_label',
      coalesce((v_room->>'adults')::integer, p_adults),
      coalesce(v_room->'child_ages', '[]'::jsonb),
      coalesce((v_room->>'total_cents')::integer, 0),
      coalesce((v_room->>'tax_cents')::integer, 0)
    );
  end loop;

  if jsonb_typeof(coalesce(p_extras, '[]'::jsonb)) = 'array' then
    for v_extra in select * from jsonb_array_elements(p_extras) loop
      insert into public.website_booking_extras (
        hotel_id, booking_id, extra_id, code, label, pricing_mode, quantity, unit_price_cents, total_cents
      ) values (
        p_hotel_id, v_booking_id, nullif(v_extra->>'extra_id', '')::uuid,
        v_extra->>'code', v_extra->>'label', coalesce(v_extra->>'pricing_mode', 'per_stay'),
        coalesce((v_extra->>'quantity')::integer, 1),
        coalesce((v_extra->>'unit_price_cents')::integer, 0),
        coalesce((v_extra->>'total_cents')::integer, 0)
      );
    end loop;
  end if;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'reference', v_reference,
    'token', v_token,
    'duplicate', false,
    'reservation_ids', to_jsonb(v_reservation_ids)
  );
end;
$$;

-- Only the service role (the public website) may call it.
revoke all on function public.create_website_booking(
  uuid, text, text, date, date, integer, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, jsonb, jsonb
) from public;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'grant execute on function public.create_website_booking('
      || 'uuid, text, text, date, date, integer, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, jsonb, jsonb'
      || ') to service_role';
  END IF;
END $$;
