-- Editorial content blocks for the tenant websites.
--
-- The website tells a story in chapters: signature experiences, guest voices,
-- the two seasons, spa areas, courses on the menu, journey legs, FAQ entries.
-- They differ in how they are PRESENTED, not in what they are — a title, a line
-- of context, a paragraph, a list, a picture — so one table carries all of them
-- instead of eight near-identical ones. `kind` decides where a row is rendered.
--
-- Conventions kept from the rest of the schema: every row carries hotel_id,
-- RLS is public.is_hotel_member(hotel_id), the public website reads through the
-- service-role client, and the file is idempotent so it can be re-run in the
-- Supabase SQL editor.

create table if not exists public.website_stories (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  kind text not null,
  -- Stable handle inside a kind: "summer"/"winter" for the seasons, "airport"
  -- for a journey leg, the experience's URL slug. Optional — an FAQ entry or a
  -- testimonial is identified by its position alone.
  slug text,
  sort_order integer not null default 0,
  published boolean not null default true,
  title jsonb not null default '{}'::jsonb,
  subtitle jsonb not null default '{}'::jsonb,
  body jsonb not null default '{}'::jsonb,
  -- Localized list: {"de": ["Wandern", "Golf"], "en": [...]}.
  bullets jsonb not null default '{}'::jsonb,
  image_url text,
  image_alt jsonb not null default '{}'::jsonb,
  link_url text,
  -- Presentation details that belong to one kind only: {"rating": 5,
  -- "source": "Google"} on a testimonial, {"duration": "3 h", "price": "€ 45"}
  -- on an experience, {"distance": "70 km"} on a journey leg.
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_stories_kind_check check (
    kind in ('experience','testimonial','season','wellness','culinary','journey','faq','highlight')
  ),
  constraint website_stories_slug_format check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{0,80}$')
);

-- A slug is unique only WITHIN a kind: "summer" may be a season and, later, an
-- offer-like highlight without colliding. A plain constraint rather than a
-- partial index, because ON CONFLICT cannot use a partial index without
-- repeating its predicate — and Postgres already treats NULL slugs as distinct,
-- so rows identified only by their position (FAQ entries, guest voices) are
-- unaffected.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_stories_kind_slug_key'
      AND conrelid = 'public.website_stories'::regclass
  ) THEN
    ALTER TABLE public.website_stories
      ADD CONSTRAINT website_stories_kind_slug_key UNIQUE (hotel_id, kind, slug);
  END IF;
END $$;

create index if not exists website_stories_hotel_kind_idx
  on public.website_stories (hotel_id, kind, sort_order);

-- Same-hotel composite target, so anything that later references a story can
-- carry (hotel_id, story_id) and cross-tenant references stay impossible.
create unique index if not exists website_stories_hotel_id_id_key
  on public.website_stories (hotel_id, id);

drop trigger if exists set_updated_at on public.website_stories;
create trigger set_updated_at
  before update on public.website_stories
  for each row execute function public.set_updated_at();

alter table public.website_stories enable row level security;

drop policy if exists "members can select website_stories" on public.website_stories;
create policy "members can select website_stories"
  on public.website_stories for select to authenticated
  using (public.is_hotel_member(hotel_id));

drop policy if exists "members can insert website_stories" on public.website_stories;
create policy "members can insert website_stories"
  on public.website_stories for insert to authenticated
  with check (public.is_hotel_member(hotel_id));

drop policy if exists "members can update website_stories" on public.website_stories;
create policy "members can update website_stories"
  on public.website_stories for update to authenticated
  using (public.is_hotel_member(hotel_id))
  with check (public.is_hotel_member(hotel_id));

drop policy if exists "members can delete website_stories" on public.website_stories;
create policy "members can delete website_stories"
  on public.website_stories for delete to authenticated
  using (public.is_hotel_member(hotel_id));

-- ─────────────────────────────────────────────────────────────────────────────
-- "ab € …" on a room card.
--
-- The price shown on a marketing page must come from the SAME rate calendar the
-- booking engine sells from, or the site advertises a price the engine will not
-- honour. Computed in the database because the alternative — shipping a few
-- thousand calendar rows to the renderer on every request — is the expensive
-- way to learn one number per room type.
--
-- Read-only and scoped to one hotel id, which the caller resolves from routing;
-- the browser never supplies it.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.website_from_prices(
  p_hotel_id uuid,
  p_from date,
  p_to date
)
returns table (room_type_id uuid, min_price_cents integer, currency text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    rc.room_type_id,
    min(rc.base_price_cents)::int as min_price_cents,
    min(rc.currency) as currency
  from public.rate_calendar rc
  join public.rate_plans rp
    on rp.id = rc.rate_plan_id
   and rp.hotel_id = rc.hotel_id
  where rc.hotel_id = p_hotel_id
    and rc.date >= p_from
    and rc.date <= p_to
    and coalesce(rc.stop_sell, false) = false
    and rc.base_price_cents is not null
    and rc.base_price_cents > 0
    and coalesce(rp.active, true)
    and coalesce(rp.b2c_visible, true)
  group by rc.room_type_id;
$$;

revoke all on function public.website_from_prices(uuid, date, date) from public;
grant execute on function public.website_from_prices(uuid, date, date) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Newsletter sign-ups from the public website.
--
-- Stored as PENDING: this table records that someone asked to hear from the
-- hotel, it does not claim consent was confirmed. The confirmation mail (double
-- opt-in, which Austrian/German practice expects) is the hotel's own step, and
-- `confirmed_at` is where it lands when that is built.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.website_subscribers (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  email text not null,
  locale text,
  source text not null default 'website',
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint website_subscribers_email_format check (email ~* '^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$')
);

-- One row per address per hotel: submitting twice updates the existing row
-- instead of filling the table with duplicates. A plain (not expression) unique
-- constraint, because PostgREST's upsert matches conflict targets by column
-- name — the address is lower-cased before it is written.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'website_subscribers_hotel_email_key'
      AND conrelid = 'public.website_subscribers'::regclass
  ) THEN
    ALTER TABLE public.website_subscribers
      ADD CONSTRAINT website_subscribers_hotel_email_key UNIQUE (hotel_id, email);
  END IF;
END $$;

drop trigger if exists set_updated_at on public.website_subscribers;
create trigger set_updated_at
  before update on public.website_subscribers
  for each row execute function public.set_updated_at();

alter table public.website_subscribers enable row level security;

-- Guest e-mail addresses: hotel members read and manage them, nobody else. The
-- website writes through the service-role client, exactly like a booking.
drop policy if exists "members can select website_subscribers" on public.website_subscribers;
create policy "members can select website_subscribers"
  on public.website_subscribers for select to authenticated
  using (public.is_hotel_member(hotel_id));

drop policy if exists "members can update website_subscribers" on public.website_subscribers;
create policy "members can update website_subscribers"
  on public.website_subscribers for update to authenticated
  using (public.is_hotel_member(hotel_id))
  with check (public.is_hotel_member(hotel_id));

drop policy if exists "members can delete website_subscribers" on public.website_subscribers;
create policy "members can delete website_subscribers"
  on public.website_subscribers for delete to authenticated
  using (public.is_hotel_member(hotel_id));
