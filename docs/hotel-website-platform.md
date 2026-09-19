# Hotel Website Platform + Direct Booking Engine

One code base serves **every tenant's** public website and direct booking engine.
Nothing is hardcoded for a single hotel: the tenant is resolved per request, and
all content, branding, languages, rooms, prices and availability are read from
that tenant's own PMS data.

```
visitor → middleware (tenant routing) → /site/<tenant-key>/<locale>/…
                                            │
                    ┌───────────────────────┼──────────────────────────┐
                    │                       │                          │
           website configuration      marketing content          PMS truth
        (website_sites, domains)   (rooms/media/pages/offers)   (room_types,
                                                                 rate_plans,
                                                                 rate_calendar,
                                                                 rooms,
                                                                 reservations)
```

## 1. Routing — one site per tenant

`lib/website/hostname.ts` (pure, unit-tested) decides what a request is; the
middleware only rewrites. Three addressing modes, checked in this order:

| Address | Example | Resolution |
| --- | --- | --- |
| Path slug | `app.fures.tech/hotel/alpin-panorama/de/rooms` | slug → `website_sites.slug`, else `hotelDefinition.profile.subdomain`, else hotel id |
| Platform subdomain | `alpin-panorama.fures.tech/de/rooms` | first label = slug (root domain from `NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN`, default `fures.tech`) |
| Custom domain | `www.alpin-panorama.com/de/rooms` | exact match in `website_domains` (**verified only**) |

* A URL without a locale (`/rooms`) is resolved in **one** redirect by
  `/site/<tenant>/locale-redirect/…`, which combines the tenant's published
  locales with the visitor's `Accept-Language`.
* Ambiguity is never guessed: two hotels sharing a slug/hostname resolve to
  *nothing* (404) instead of the first match.
* The PMS hosts are never treated as a tenant: `localhost`, `*.netlify.app`
  (deploy previews), the bare root domain, anything in `NEXT_PUBLIC_APP_HOST` /
  `NEXT_PUBLIC_SITE_URL`, and every RESERVED subdomain label (`app.`, `www.`,
  `api.`, `admin.`, … — see `RESERVED_SUBDOMAIN_LABELS`). `app.fures.tech` is
  therefore the PMS even if no env var is configured. Websites stay reachable on
  those hosts through the `/hotel/<slug>` path form.
* Website requests short-circuit before the Supabase auth middleware — the public
  site has no session cost and cannot be redirected to the login page.

## 2. Configuration layer

`lib/website/config.ts` merges, per field:

1. `public.website_sites` (the website CMS row), then
2. `hotels` + `hotels.settings.hotelDefinition` (profile / theme / general / online).

**A hotel with no `website_sites` row still gets a complete website** from its PMS
data (name, logo, colours, description, contact, check-in/out times, subdomain,
default language). Everything a component needs is on `TenantWebsiteConfig` —
components never read settings themselves.

## 3. Data model (migration `20260915120000_hotel_website_platform.sql`)

| Table | Purpose |
| --- | --- |
| `website_sites` | one row per tenant: slug, locales, brand, content, contact, policies, facilities, SEO, payment modes, analytics ids |
| `website_domains` | hostname → tenant (globally unique, `verified` gate, one primary per hotel) |
| `website_room_content` | marketing layer for a PMS room type: slug, title, description, highlights, amenities, images, size/bed/view, SEO |
| `website_media` | hero / gallery / room / facility / offer images |
| `website_pages` | CMS foundation for extra pages (`/p/<slug>`), rendered from content blocks |
| `website_offers` | packages/campaigns, optionally bound to a rate plan or promo code |
| `website_extras` | bookable upsells with a pricing mode (`per_stay`, `per_night`, `per_person`, `per_person_night`, `per_room`, `per_room_night`) |
| `website_bookings` | the web transaction: reference, unguessable `public_token`, idempotency key, server-computed price snapshot, payment mode/status |
| `website_booking_rooms` | link to the REAL PMS reservation(s) this booking created |
| `website_booking_extras` | the extras bought, priced by the server |

Every table carries `hotel_id`, is RLS-protected via `public.is_hotel_member`, and
every cross reference is a **same-hotel composite FK** `(hotel_id, x_id)`.

## 4. Booking engine

Steps: stay → room & rate → extras → guest → review → confirmation. The summary
is persistent (sticky column on desktop, expandable bar on mobile) and only ever
shows **server-computed** money.

Server actions (`server/actions/website-booking.ts`):

| Action | Does |
| --- | --- |
| `searchWebsiteRooms` | live availability + prices (rate engine + ARI inventory snapshot), room marketing content, extras, payment modes |
| `quoteWebsiteBooking` | recomputes the authoritative total for the current selection |
| `confirmWebsiteBooking` | revalidates everything, then creates the reservation(s) |

Guarantees:

* **No hotel id ever crosses the wire.** The tenant comes from the routing key;
  Zod strips unknown keys (`lib/website/booking-input.ts`).
* **No price crosses the wire.** Rooms come from `lib/booking/search.ts` (rate
  engine + taxes + promotions), extras from `website_extras`.
* **Availability is rechecked twice**: in the action, and again *inside* the
  transaction by `create_public_booking` (advisory lock per hotel + room type).
* **Multi-room stays cannot oversell**: `create_website_booking` calls
  `create_public_booking` once per room inside ONE transaction, so room 2 already
  sees room 1's reservation.
* **Double submit is a no-op**: the idempotency key returns the original booking
  (pre-check + unique index + `unique_violation` handler).
* **Fail closed**: if the RPC is missing (migration not applied), the booking is
  refused — nothing is written outside the transaction.
* **Rate limited** per client IP: search 40/min, quote 80/min, booking 8/10 min.
* Reservation business logic is **not** duplicated: the website layer records the
  web transaction, the PMS creates the reservation.

The legacy `/book/<slug>` link still works — it redirects into this engine.

## 5. Localization

* App locales: `de`, `tr`, `en` (`lib/localization/registry.ts`).
* UI strings: `lib/website/i18n.ts` (German is the source of truth for the shape;
  a missing translation is a compile error). Values are plain strings with
  `{{placeholders}}` so the dictionary can be passed to Client Components.
* Hotel content: stored as localized JSON (`{"de": "...", "en": "..."}`) and
  resolved by `pickLocalized` with a deterministic fallback chain.
* Booking rules return **codes** (`bookingWindowIssueDetail`) that are rendered in
  the guest's language (`lib/website/messages.ts`).

## 6. SEO

Semantic HTML, per-page metadata, canonical + `hreflang` alternates (canonical
points at the hotel's verified primary domain), OpenGraph/Twitter, schema.org
`Hotel` / `HotelRoom` / `BreadcrumbList`, per-tenant `/sitemap.xml` and
`/robots.txt`. The booking funnel and confirmation pages are `noindex`; an
unpublished website is excluded entirely.

## 7. Analytics

`lib/website/analytics.ts` emits `booking_search`, `room_view`, `rate_selected`,
`extras_selected`, `booking_started`, `booking_completed`, `booking_abandoned` to
`window.dataLayer` (when present) and as a `meinhotel:website` DOM event. No
vendor is bundled and nothing is sent unless the hotel configures an id.

## 8. Payments

No payment provider exists yet, so nothing is faked. `website_bookings` models
`payment_mode` (`pay_at_hotel`, `card_guarantee`, `deposit`, `prepaid`) and
`payment_status`. Only `pay_at_hotel` can be offered until a PSP is wired up —
`availablePaymentModes()` refuses the rest even if a hotel enables them.

## 9. Setting up a tenant website

1. Apply the migration in the Supabase SQL editor.
2. Optional (defaults work without it) — create the website row:

```sql
insert into public.website_sites (hotel_id, slug, default_locale, locales, brand, content, contact, policies, facilities, seo)
values (
  '<hotel-id>', 'ninetales', 'tr', array['tr','de','en'],
  '{"primaryColor":"#1c3f39","accentColor":"#c2a25a","heroImages":[{"url":"https://…/hero.jpg"}]}'::jsonb,
  '{"tagline":{"tr":"Akdeniz''in kalbinde","de":"Im Herzen des Mittelmeers"},"intro":{"tr":"…"}}'::jsonb,
  '{"phone":"+90 …","addressLine":"…","city":"Antalya","social":{"instagram":"https://…"}}'::jsonb,
  '{"cancellation":{"tr":"Girişten 14 gün öncesine kadar ücretsiz iptal."},"askAddress":false}'::jsonb,
  '[{"code":"spa","name":{"tr":"Spa & Hamam","de":"Spa & Hamam"}}]'::jsonb,
  '{"title":{"tr":"Ninetales Hotel"},"indexable":true}'::jsonb
)
on conflict (hotel_id) do nothing;
```

3. Room marketing content / photos / extras / offers: rows in
   `website_room_content`, `website_media`, `website_extras`, `website_offers`.
4. Custom domain: add a `website_domains` row (`verified = true` only after DNS
   points at the deployment) and set `is_primary` for the canonical URL.

Settings → Booking Engine in the PMS shows the live website links per language,
the domains and the readiness checklist.

## 10. Environment variables

| Variable | Effect when missing |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | public websites/booking cannot read data (404 / "not available") |
| `NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN` | defaults to `fures.tech` for `<slug>.fures.tech` subdomain routing |
| `NEXT_PUBLIC_APP_HOST`, `NEXT_PUBLIC_SITE_URL` | extra PMS hostnames that must never resolve as a tenant |
| `RESEND_API_KEY`, `MAIL_FROM` | booking confirmation e-mails are skipped (booking still succeeds) |

## 11. The first live website — demo@fures.tech

`supabase/migrations/20260919120000_demo_hotel_website_seed.sql` builds the first
real website for the demo tenant (**Alpin Panorama Grand Resort | DEMO**). It
resolves the hotel from the demo user's membership — no hardcoded UUID — and
attaches content to what the PMS already has:

| Seeded | Bound to |
| --- | --- |
| `website_sites` (slug `alpin-panorama`, de/en/tr, brand, policies, 8 facilities, SEO) | the demo hotel |
| 5 × `website_room_content` | the hotel's EXISTING room types, matched by PMS code `STD`, `COM`, `DEL`, `JSU`, `PAN` |
| 6 × `website_extras` (parking, spa, transfer, late check-out, ski pass, dog) | pricing modes per night / person / stay / room |
| 3 × `website_offers` | the EXISTING rate plans `SAVER`, `WELLNESS`, `FAMILY` |
| 1 × `website_domains` (`alpin-panorama.fures.tech`, **unverified**) | flip `verified` to true once the wildcard DNS is live |

Rooms, prices and availability are NOT part of the seed: the site reads the 80
physical rooms, the 5 rate plans and the rate calendar straight from the PMS.

Live URLs (the path form works today; the subdomain needs the wildcard domain):

```
https://app.fures.tech/hotel/alpin-panorama/de     (de | en | tr)
https://alpin-panorama.fures.tech/de               (after *.fures.tech is added)
```

Photography is deliberately empty: a hotel's own photos belong to the hotel.
Until images exist in `website_media` (`collection = 'hero' | 'gallery' | 'room'`)
or in `website_room_content.images`, the site renders a designed brand
placeholder (gradient + monogram) instead of a broken frame. Adding one:

```sql
insert into public.website_media (hotel_id, collection, url, alt, sort_order)
values ('<hotel-id>', 'hero', 'https://…/hero.jpg', '{"de":"Außenansicht"}'::jsonb, 1);
```

## 12. Managing a website from the PMS (Settings → Website)

No SQL is needed to run a tenant website. `Settings → Website` edits everything
through the normal authenticated, RLS-aware client — the hotel comes from the
signed-in user's membership, never from the form:

| Panel | Writes |
| --- | --- |
| Website & languages | `website_sites` columns (slug, published, locales, default locale, currency, payment modes) |
| Brand, Copy, Contact, Conditions, SEO | the matching JSONB column, merged over what is stored (so fields the form does not render survive) |
| Room content | `website_room_content` for an EXISTING PMS room type — capacity and prices stay in the PMS |
| Extras | `website_extras` (price entered in major units, stored as cents) |
| Photos | uploads to the public `website-media` bucket under `<hotel_id>/<collection>/…`, then a `website_media` row |
| Domains | `website_domains`; a hostname is stored unverified and only routes once it is marked verified |

Localized fields render one input per published language. List fields
(highlights, amenities) are **translated line by line**: the first line of each
language belongs to the same item.

Photo storage (`20260919140000_website_media_storage.sql`) is a single public
bucket; isolation is by path and enforced by storage policies through
`public.owns_website_media_path()`, so a member can only ever write inside their
own hotel's folder. Deleting a photo removes the row and the file.

## 13. Production operations (app.fures.tech)

**Deployment.** One Netlify site (`fureshotel`) serves the PMS and every tenant
website. `netlify.toml` pins `@netlify/plugin-nextjs`; a deploy without that
runtime publishes `.next` as static files and every route answers "Page not
found" — that is exactly what happened on 2026-09-19 (deploy `6aaeec3d`,
`plugin_state: none`, zero functions). A healthy deploy reports **1 function**
(`___netlify-server-handler`) and **1 edge function** (the middleware that does
tenant routing).

**Environment.** Set in the site, not in the repo:

| Variable | Why |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | PMS sign-in |
| `SUPABASE_SERVICE_ROLE_KEY` | public websites + booking engine. **Mark it "Contains secret values" in the Netlify UI** and scope it to Functions + Runtime; the API cannot set that flag. It bypasses RLS — never `NEXT_PUBLIC_`, never in the repo. |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_HOST` | canonical PMS host |
| `NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN` | `<slug>.fures.tech` websites |

**Custom / wildcard domains.** `<slug>.fures.tech` needs two things Netlify's API
cannot do for you: the wildcard `*.fures.tech` domain on the site (Domain
management → Add domain alias) and the matching DNS record at the registrar.
Only after that does a `website_domains` row deserve `verified = true` — an
unverified row never routes, and never becomes a canonical URL.

**Keeping a hotel sellable.** A night without a rate is not sellable, so the
booking engine stops at the end of the rate calendar. To roll a demo/test hotel
forward (copies each new day from 12 weeks earlier, so weekday pricing stays
aligned):

```sql
do $$
declare v_day date; v_last date; v_target date := date '2027-09-30';
        v_hotel uuid := '<hotel-id>';
begin
  select max(date) into v_last from public.rate_calendar where hotel_id = v_hotel;
  v_day := v_last + 1;
  while v_day <= v_target loop
    insert into public.rate_calendar (hotel_id, room_type_id, rate_plan_id, date, base_price_cents,
      currency, min_stay, max_stay, closed_to_arrival, closed_to_departure, stop_sell, priority, source)
    select hotel_id, room_type_id, rate_plan_id, v_day, base_price_cents, currency, min_stay, max_stay,
           closed_to_arrival, closed_to_departure, stop_sell, priority, 'demo_extension'
    from public.rate_calendar where hotel_id = v_hotel and date = v_day - 84
    on conflict do nothing;
    v_day := v_day + 1;
  end loop;
end $$;
```

A real hotel should price its season in `/dashboard/rates/calendar` instead;
rows written this way carry `source = 'demo_extension'` so they stay removable.
