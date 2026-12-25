<!-- ZERO-FRICTION-GLOBAL:2026-12-17 -->
## Zorunlu proje standardı
Her görevden önce [AGENTS.md](AGENTS.md) içindeki ZERO-FRICTION standardını oku ve uygula. Mevcut proje kurallarını koru.

# MeinHotel PMS — Project Notes for AI Sessions

Multi-tenant hotel PMS (Eptera/ElektraWeb parity goal) + public booking engine.
Owner communicates in Turkish; UI is Turkish-first (some German/English legacy).
**Target market: Austrian hotels.** Legal/fiscal features follow Austrian rules (Ortstaxe/Nächtigungsabgabe per Bundesland, Gästeverzeichnis/Meldewesen, RKSV cash-register signing, AT VAT). Turkish KBS is parked (the `/police-list` screen stays as-is; do not extend it).
Read this before working — it captures the flow, conventions and roadmap.

## Stack & Commands

- Next.js 15 App Router, React 19, TypeScript strict, Tailwind 3.4, Supabase (Postgres + RLS), Zod, npm.
- Verify EVERYTHING before committing: `npm run typecheck && npm run lint && npm test && npm run build`.
- Tests: `tsx --test tests/*.test.ts` (node:test). Add unit tests for every new pure module.

## Hard Conventions (do not break)

- **Tenancy**: every table row carries `hotel_id`; RLS via `public.is_hotel_member(hotel_id)`. New tables copy the RLS/trigger pattern from `202607030002_reservation_classification.sql`.
- **Migrations**: `supabase/migrations/` — applied AUTOMATICALLY after merge to main by `.github/workflows/db-migrate.yml` → `scripts/db-migrate.sh` (own ledger `meinhotel_meta.schema_migrations`, each file once, in name order, one transaction; needs repo secret `SUPABASE_DB_URL`; never use `supabase db push` — the live history uses different names). Use 14-digit timestamp names later than every existing file. They must be idempotent (guards around constraints), PG-version-safe (no `ON DELETE SET NULL (col)` syntax), and listed for the owner in the PR body.
- **Cross-tenant safety**: reference columns use same-hotel composite FKs `(hotel_id, x_id) REFERENCES t(hotel_id, id)` (needs `unique(hotel_id, id)` on the target).
- **Untyped tables**: generated types are stale; new tables/columns are accessed via `(supabase.from("x" as never) as any)` — do NOT regenerate types.
- **Schema resilience**: writes that include newly-migrated columns catch the missing-column PostgREST error and retry without them (see `isMissingClassificationColumnError` in `server/actions/reservations.ts`). Keep this pattern so deploys never depend on migration order.
- **Reads over 1,000 rows**: Supabase silently cuts every answer at 1,000 rows. Totals, reports and exports read through `fetchAllRows` / `fetchAllByIds` (`lib/supabase/fetch-all.ts`); capped lists show `ListLimitNote`.
- **Embeds**: tables joined by more than one FK need the hint (`reservations!payments_reservation_id_fkey(…)`), otherwise PostgREST refuses the query at run time. Guard: `tests/query-embeds-db.test.ts`.
- **Dates**: stored instants are UTC. Print them with `formatHotelDateTime`, take the day with `hotelDateOf`; dates and stays with `HotelDate` / `formatHotelDate(Range)` (`lib/dates/format.ts`). Never print ISO dates.
- **Messages**: server actions return English source texts; `lib/messages/action-messages.ts` translates them (DE/EN/TR). A new message needs its translation there (guard: `tests/action-messages.test.ts`). Forms that can be refused use `KeepValuesForm`, so nobody types twice.
- **Roles**: writes are limited per role in the database too (`20261224140000_role_bound_table_writes.sql`); server actions use `requireHotelPermission` / `requireFormPermission`.
- **Countries**: guest country and nationality are ISO codes; choose with `CountrySelect`, show with `countryLabel` (`lib/geo/countries.ts`), which also reads the older English texts.
- **Settings**: ~200 hotel settings live in `hotels.settings` JSONB under `hotelDefinition.<group>` (catalog: `lib/validations/hotel-definition-fields.ts`). A setting is only "done" when a flow READS it — pure reader modules in `lib/front-office/*` / `lib/booking/settings.ts` with unit tests. The owner's recurring request: "ölü tanımları canlandır" (bring dead settings to life).
- **Git**: work on `claude/hotel-definition-settings-2k816v`; after its PR merges, restart the branch from `origin/main` (`git checkout -B <branch> origin/main`). PRs only when the owner asks ("PR aç").
- Desktop reception UX is considered good — mobile-only fixes must not change desktop (use `sm:` breakpoints / `(pointer: coarse)` / `useIsPhone`-style guards).
- Touch: never start mouse-drag interactions on touch devices (see `coarsePointer()` in reception-screen — synthetic mouse events cause stuck drags).

## Architecture Map

- Ops screens: `app/(app)/…` (reception timeline = `components/front-office/reception-screen.tsx`, ~2600 lines).
- Server actions: `server/actions/*` (reservations, reception quick form, guests, booking, rates, settings…). Reservation create/update enforce: guest required fields, guest duplicates, market/segment/source requirements, duplicate-stay catch, cancellation reasons — all settings-driven.
- Pricing: rate engine `lib/rate-engine/*` (rate_plans / rate_calendar / age_bands / child_pricing_rules / board supplements). Bridges: `room_categories.room_type_id`, `rate_plans.board_type_id/rate_type_id`. UI: `/dashboard/rates/*`.
- Reservation price: money exists only as rows in `reservation_night_prices`. New reservations are priced on save (`server/reservation-pricing/price-stay.ts`, daily rates via `commercial-data.ts`); online bookings store the price the guest accepted (`record_website_booking_price`). An agreed price is never overwritten automatically; the night audit stays closed while an in-house guest has no price.
- Account: `/register`, `/login/forgot`, `/auth/confirm`, `/account`, team invitations (`lib/account/*`, `server/account/links.ts`); mails go out through `lib/mail/send.ts`. First setup: checklist + default pack (`lib/onboarding/*`, `lib/defaults/*`).
- Privacy: guest export and erasure on the guest card (`guest.privacy` permission, RPC `erase_guest_data`), `/datenschutz`, per-hotel legal page on websites, contract drafts in `docs/legal/`. Owner's open points before a sale: `docs/go-live.md`.
- Hotel websites + booking engine (public, no auth): multi-tenant. `middleware.ts` resolves the tenant from a custom domain, a platform subdomain or `/hotel/<slug>` (rules in `lib/website/hostname.ts`) and rewrites to `app/site/[tenant]/[locale]/*`. Config layer `lib/website/config.ts` (website_sites + hotels.settings fallback), content in `server/website/service.ts`, engine in `server/actions/website-booking.ts` + `components/website/booking-wizard.tsx`, pricing/availability still from `lib/booking/search.ts`. Reservations are written ONLY by the `create_website_booking` RPC, which calls the existing atomic `create_public_booking`. Legacy `/book/[slug]` redirects into this engine. Uses the service-role client (`lib/supabase/service.ts`). First live tenant site: demo@fures.tech → `/hotel/alpin-panorama` (seed: `20260919120000_demo_hotel_website_seed.sql`). Hotels edit their own site in Settings → Website (`components/settings/website.tsx` + `server/actions/website-settings.ts`, catalog in `lib/validations/website-settings.ts`); photos go to the `website-media` storage bucket. See `docs/hotel-website-platform.md`.
- Google Hotels: `lib/google-hotels/ari.ts` (pure ARI snapshot builder) + feed `GET /api/google/ari?hotel=…` (Bearer `GOOGLE_ARI_TOKEN`). Goal: prices/availability on Google Hotel listings.
- Mail: `lib/mail/send.ts` (Resend REST, no deps) + `lib/mail/booking-confirmation.ts`; booking sends guest confirmation + hotel notification (recipient = `general.reservationEmail` setting → `contact_email` fallback). Unconfigured mail = silent skip, booking never fails.
- RKSV (cash register): ready for a certified signer, see `lib/fiscalization/README.md`. Cash AND card are Barumsätze; receipts carry the VAT buckets; provider credentials live write-only in `fiscal_provider_secrets` (never in `hotels.settings`); readiness + "sign waiting receipts" in Settings → Operations. Only the `FiscalizationProvider` adapter is missing (needs the owner's provider account).
- Ferienwohnungen module (`/apartments`, ON by default; `hotels.settings.modules.vacationRentals = false` hides it): plan + research in `docs/ferienwohnungen-modul.md`. `vr_properties` (Objekt: address, municipality, EU 2024/1028 registration no., Vienna 90-night rule, Ortstaxe mode/rate, key-box code + `code_reveal_hours`, owner/commission, default cleaner); apartments stay rooms (`rooms.vr_property_id`). Channels via iCal (no partner API): export `GET /api/ical/<token>.ics` (`vr_ical_exports`), import `vr_ical_feeds` → `room_blocks` kind `channel` (counts as sold inventory: `INVENTORY_BLOCK_KINDS`, `create_public_booking`). Feed fetching is SSRF-guarded (`server/vacation-rentals/ical-fetch.ts`), sync in `server/vacation-rentals/sync.ts`. Tabs: portfolio, cleaning (turnover jobs = `housekeeping_assignments` with `source='vr_turnover'`), self check-in (public `/checkin/<token>`, `vr_checkin_links`, service-role I/O), owner statement (`vr_owner_entries`) + public owner portal (`/owner/<token>`, `vr_owner_links`, no guest data), Kaution (`vr_deposits`), evening cleaning e-mail (`vr_notification_log`, once per recipient/day), automations (self check-in link N days before arrival, monthly owner statement; `server/vacation-rentals/automation.ts`). Ortstaxe per Objekt feeds invoices (`applyPropertyCityTax`) and the Gästeverzeichnis (split by municipality). Scheduled job: `netlify/functions/vr-sync.mts` → `POST /api/cron/vr-sync` every 15 min (bearer = HMAC of the service-role key, `lib/vacation-rentals/cron.ts`).
- Readiness panel: Settings → Booking Engine (`components/settings/booking-engine.tsx`) shows the live booking URL + env/config checklist. Extend it whenever a new env/config dependency is added.

## Env Vars (all optional-degrade)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (public websites + booking), `NEXT_PUBLIC_SITE_URL` (`https://app.fures.tech`), `NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN` (`fures.tech`), `GOOGLE_ARI_TOKEN` (ARI feed), `RESEND_API_KEY` + `MAIL_FROM` (booking e-mails).

## Roadmap (owner-approved direction)

Done: definitions (Setup 01–06 + classification + reasons/cancellation rules) all enforced; pricing (plans, calendar, board/child pricing); booking engine MVP + ARI feed + booking e-mails; mobile touch/zoom fixes; perf pass; hotel website platform (per-tenant website, domains/subdomain routing, marketing content, extras, multi-step booking engine, confirmation, SEO/sitemap, analytics hooks, payment-mode architecture).

Next candidates (ask the owner which):
1. Room photos on the booking page (Supabase storage upload per room category).
2. Booking page multi-language (TR done; DE/EN via hotel default_language).
3. Real Google Hotel Center hookup (needs owner's Google account; ARI feed is ready to be adapted to Transaction/OTA messages).
4. Online payment on booking (deposit/prepayment) — deferred by the owner: online bookings are pay-at-hotel only; the other modes are shown locked in Settings → Website.
5. KBS (police reporting), housekeeping mobile — settings exist, modules unbuilt. (Day-end/night audit is built: `/night-audit`, `lib/night-audit/*`, `night_audits` table; business date = last closed audit + 1.)
6. Custom domain / real subdomain routing for the booking page (currently same-domain `/book/...`).

## Owner Workflow Notes

- Deployment is **Netlify** (`netlify.toml`, `@netlify/plugin-nextjs`); the PMS runs on `app.fures.tech` and tenant websites on `<slug>.fures.tech` (wildcard) or a custom domain. The owner tests there and on a phone — always check mobile viewport for UI work.
- After each phase: verify, commit (Turkish-friendly messages fine, body explains WHY), push, and tell the owner which migrations will auto-apply on merge and which env vars they must set. They merge PRs themselves ("marj ettim" = merged).
