# AGENTS.md — MeinHotel Project Guide

## Project overview
MeinHotel is a multi-tenant hotel PMS MVP built with Next.js App Router, TypeScript, Tailwind CSS, and Supabase Auth/Postgres/RLS. Phase 1 foundation, Phase 2 inventory/guest management, and Phase 3 reservations core are complete. Phase 4 read-only calendar/room plan is the next planned product phase. The product currently contains authentication, a protected PMS app shell, hotel onboarding, tenant membership foundations, room inventory management, guest profile management, reservation CRUD/status workflows/additional guests, and placeholder pages for calendar, dashboard, housekeeping, and settings until their phases are implemented.

## Current architecture map
- `app/` contains the Next.js App Router entry points.
  - `app/page.tsx` is the public landing redirect/entry page.
  - `app/(auth)/` contains public authentication UI.
  - `app/(app)/` contains protected PMS routes and must stay behind auth checks in its layout.
  - `app/(app)/rooms/page.tsx` manages room CRUD.
  - `app/(app)/rooms/categories/page.tsx` manages room category CRUD.
  - `app/(app)/guests/page.tsx` manages guest CRUD and first-name/last-name/email search.
  - `app/(app)/reservations/page.tsx` manages Phase 3 reservation CRUD, status workflow, room assignment, primary guest assignment, and additional reservation guests.
  - `app/(app)/calendar/page.tsx` is the protected placeholder/target route for the next Phase 4 read-only room plan.
  - `app/auth/confirm/route.ts` handles Supabase auth confirmation callbacks.
  - `app/sitemap.ts` and `app/robots.ts` define public crawl/discovery metadata.
- `components/` contains shared React UI and app-level composition.
  - `components/ui/` is for reusable primitives.
  - `components/create-hotel-form.tsx` submits to the server action for tenant bootstrap.
- `lib/` contains framework-agnostic helpers, auth helpers, validation, dates, and Supabase clients.
  - Supabase browser/server/middleware clients live under `lib/supabase/`.
  - Validation for hotel onboarding lives in `lib/validations/hotel.ts`.
  - Phase 2 validation for room categories, rooms, and guests lives in `lib/validations/phase2.ts`.
  - Phase 3 reservation validation lives in `lib/validations/reservations.ts`.
  - Phase 4 date-only calendar range helpers live in `lib/calendar/date-range.ts`.
- `server/actions/` contains server actions only.
  - Keep tenant bootstrap in `server/actions/hotel.ts`.
  - Phase 2 writes must go through `server/actions/room-categories.ts`, `server/actions/rooms.ts`, and `server/actions/guests.ts`.
  - Phase 3 reservation writes must go through `server/actions/reservations.ts`.
  - `server/actions/helpers.ts` contains small shared form/redirect helpers.
- `supabase/migrations/` contains database schema, RLS policies, triggers, indexes, and RPC definitions.
  - Phase 1 foundation is in `202606190001_phase_1_foundation.sql`.
  - Phase 2 inventory/guest tables are in `202606190002_phase_2_inventory_guests.sql`.
  - Phase 3 reservation tables, RLS, indexes, and double-booking protection are in `202606190003_phase_3_reservations_core.sql`.
- `types/database.ts` is the committed Supabase database type map used by typed clients.
- `types/domain.ts` contains shared domain-facing TypeScript types, including `HousekeepingStatus` and `ReservationStatus`.

## Implemented Phase 2 scope
- `room_categories`
  - Tenant-scoped by `hotel_id`.
  - CRUD UI at `/rooms/categories`.
  - Writes through `server/actions/room-categories.ts` only.
  - RLS policies require authenticated hotel membership for select/insert/update/delete.
- `rooms`
  - Tenant-scoped by `hotel_id`.
  - Belongs to `room_categories` through `category_id`.
  - Unique room number per hotel via `unique(hotel_id, number)`.
  - `housekeeping_status` is limited to `clean`, `dirty`, `inspected`, and `out_of_order` with a CHECK constraint.
  - CRUD UI at `/rooms`.
  - Writes through `server/actions/rooms.ts` only.
  - RLS policies require authenticated hotel membership for select/insert/update/delete.
- `guests`
  - Tenant-scoped by `hotel_id`.
  - CRUD and search UI at `/guests`.
  - Search covers `first_name`, `last_name`, and `email`.
  - Writes through `server/actions/guests.ts` only.
  - RLS policies require authenticated hotel membership for select/insert/update/delete.

## Implemented Phase 3 scope
- `reservations`
  - Tenant-scoped by `hotel_id`.
  - One reservation assigns one room to one primary guest for a half-open stay interval `[check_in, check_out)`.
  - CRUD UI at `/reservations` with simple list/forms only; no calendar grid or drag-and-drop.
  - Writes through `server/actions/reservations.ts` only.
  - Valid statuses are `inquiry`, `confirmed`, `checked_in`, `checked_out`, `cancelled`, and `no_show`.
  - Status workflow is enforced server-side: inquiry → confirmed/cancelled; confirmed → checked_in/cancelled/no_show; checked_in → checked_out; terminal statuses have no further transitions.
  - On `checked_out`, the related room is set to housekeeping status `dirty`.
  - Availability pre-check blocks overlapping `confirmed`/`checked_in` reservations and rooms currently marked `out_of_order`; PostgreSQL exclusion constraint remains the final double-booking guarantee.
- `reservation_guests`
  - Tenant-scoped by `hotel_id`.
  - Stores additional guests on a reservation and enforces `unique(reservation_id, guest_id)`.
  - Additional guests can be added/removed from `/reservations`.
- Double-booking rules
  - `confirmed` and `checked_in` reservations block availability.
  - `inquiry`, `cancelled`, `no_show`, and `checked_out` do not block availability.
  - Same-day checkout/check-in is allowed via `[check_in, check_out)` date ranges.

## Planned Phase 4 scope
- `/calendar` is a protected internal PMS room plan, not a public booking calendar.
- The view defaults to 14 days from the hotel timezone's current date, with `/calendar?start=YYYY-MM-DD` support and Previous/Today/Next navigation in 14-day increments.
- Rooms render as rows ordered by floor ascending with nulls last, then room number ascending. Each room row shows room number, category code/name, floor when available, and housekeeping badge.
- Reservations render as read-only horizontal bars using half-open stay intervals `[check_in, check_out)`, so checkout day is not occupied and same-day checkout/check-in remains valid.
- Calendar reservations include all statuses (`inquiry`, `confirmed`, `checked_in`, `checked_out`, `cancelled`, `no_show`) and are fetched only when they overlap the visible range (`check_in < visibleEnd` and `check_out > visibleStart`).
- Bars are clamped to the visible range and display continuation markers when a reservation starts before or ends after the current 14-day window.
- Status colors are intentionally visual-only; Phase 4 does not change reservation creation, editing, status workflow, double-booking rules, or availability logic.
- Clicking a reservation bar links to `/reservations`; there is no detail page, modal, drag/drop, resize, inline edit, booking engine, channel manager, invoice, or payment functionality in Phase 4.
- `/calendar` is protected and must not be added to `app/sitemap.ts`.

## Important conventions
- Keep TypeScript strict and fix build/type errors before handoff.
- Global styles live in `app/globals.css` and are imported from `app/layout.tsx`.
- Shared UI primitives live under `components/ui/`.
- App routes use route groups: `(auth)` for auth pages and `(app)` for protected PMS pages.
- Do not put `try/catch` blocks around imports.
- Do not add product features unless explicitly requested.
- Prefer small, focused changes that preserve the current MVP scope.
- Server Actions are the only write layer for app data; do not add API routes for Phase 2 or Phase 3 writes.

## Security and tenant-creation rules
- Keep RLS enabled on tenant tables.
- Never use the Supabase service role key from application code.
- Do not allow direct client inserts for tenant bootstrap.
- Hotel onboarding must call `public.create_hotel_with_owner(...)` via `server/actions/hotel.ts`; do not split hotel and owner membership creation into separate client/server inserts.
- The `public.create_hotel_with_owner(...)` RPC must remain `SECURITY DEFINER`, must set `search_path` explicitly, must use `auth.uid()` inside the function, and must return the created hotel UUID.
- The RPC validates database-level invariants and atomically inserts `hotels` plus the owner `hotel_members` row.
- Application code must validate form input with `lib/validations/hotel.ts` before calling the RPC.
- `types/database.ts` intentionally marks direct `Insert` types for `hotels` and `hotel_members` as `never` to discourage application-level direct bootstrap inserts.
- Read and write access to tenant data should go through RLS-aware authenticated Supabase clients using the anon key and user session.

## Database/RLS notes
- `public.hotels` stores hotel tenant records.
- `public.hotel_members` links Supabase auth users to hotels and currently supports `owner` and `staff` roles.
- `public.room_categories`, `public.rooms`, `public.guests`, `public.reservations`, and `public.reservation_guests` all include `hotel_id` and enforce tenant isolation through `public.is_hotel_member(hotel_id)` RLS policies.
- Helper functions such as `public.is_hotel_member(...)` are `SECURITY DEFINER` with explicit `search_path` to avoid recursive RLS policy problems.
- There must be no authenticated `INSERT` policy that permits direct tenant bootstrap on `hotels` or `hotel_members`.
- If future migrations add public/crawlable pages, update `app/sitemap.ts`; do not add protected app routes to the sitemap.

## Deployment notes
- Vercel build command is `npm run build`.
- Next.js is pinned to `15.5.7` to satisfy the current Vercel CVE-2025-66478 deployment gate.
- Required production environment variables:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Optional SEO canonical base URL:
  - `NEXT_PUBLIC_SITE_URL`

## SEO and discoverability checklist
- Follow the “SEO Perfect” principle for public pages: clear metadata, canonical URLs where applicable, crawlable content, and accurate sitemap entries.
- Keep `app/sitemap.ts` updated whenever a new public, crawlable route is added.
- Keep `app/robots.ts` pointing to the active sitemap.
- Prefer descriptive `metadata` per public page when pages become content-heavy.
- Do not include protected/authenticated app routes in the public sitemap; crawlers should only see public, crawlable URLs.
- At the end of each task, check whether sitemap changes are needed. If no public route was added or changed, leave `app/sitemap.ts` unchanged.

## Testing checklist
Run before committing:
- `npm run build`
- `npm run lint`
- `npm run typecheck`

## Notes for future AI agents
- Always read this file before editing. If there are nested `AGENTS.md` files, obey the most specific one for files you touch.
- At the end of every task, update this `AGENTS.md` so the next AI agent has an accurate project guide.
- At the end of every task, check whether sitemap changes are needed. Phase 2, Phase 3, and the planned Phase 4 routes are protected and must not be added to the public sitemap.
- Phase 4 calendar/room plan is planned as read-only. Do not implement drag/drop, resize, create reservation modal, dashboard metrics, invoices, payments, tax rates, guest registration/Meldewesen, channel manager, emails, pricing/rates, online check-in, public booking engine, housekeeping boards, or reports unless explicitly requested in a future phase.
- The previous deployment failure was caused by TypeScript not having committed CSS side-effect import declarations / Next environment typings for `app/globals.css`, plus TypeScript config drift around deprecated `baseUrl`.
- Phase 3 post-merge hardening is applied: the reservation exclusion constraint migration creates `btree_gist`, reservation edits cannot change status directly, the edit status select is disabled, `/reservations` displays query-load errors, and server actions reject adding the primary guest as an additional guest.
- `global.d.ts` declares `*.css` modules so TypeScript side-effect import checks accept the global stylesheet.
- `next-env.d.ts` is intentionally committed for Next.js type references.
- `.gitignore` excludes generated artifacts such as `.next/`, `node_modules/`, and `*.tsbuildinfo`.

## Phase 4.5 front-office professionalization notes (2026-06-19)
- Phase 4.5 shifts the protected PMS from basic CRUD screens toward daily front-office workflows while preserving the existing multi-tenant Supabase/RLS architecture and Server Actions write layer.
- `/reservations` is now a Reservation Center with a sticky enterprise table, bulk-selection checkboxes, status/housekeeping badges, filters for arrivals/departures/in-house/future/checked-out/cancelled/no-show, search across guest/room/reservation/contact data, sorting, pagination, and quick action buttons. Existing create/edit/additional-guest forms remain on the same protected page and continue using `server/actions/reservations.ts`.
- `/calendar` remains protected and now supports 7-day week, 14-day, and 30-day views with empty-cell links to the reservation creation anchor, stronger today highlighting, sticky room/date headers, status colors, hover tooltips, visual room housekeeping indicators, and continuation markers. It is still not public and must not be added to `app/sitemap.ts`.
- `/room-rack` is a new protected operational Room Rack route. It reads tenant-scoped rooms/reservations, shows card-level room number/category/housekeeping/current guest/occupancy/arrival/departure/out-of-order indicators, and links actions back to existing reservation and room workflows. No new database write layer was introduced.
- `/guests` has a Guest Registry table view plus profile edit sections. Future invoice/payment/document areas are represented only as UI hooks/placeholders; do not implement invoices, payments, channel manager, booking engine, or night audit unless explicitly requested.
- `/dashboard` now provides front-office widgets for arrivals, departures, in-house, available rooms, dirty rooms, out-of-order rooms, status breakdown, occupancy, upcoming arrivals, and housekeeping summary using current tenant-scoped data.
- `components/front-office-utils.tsx` contains shared front-office formatting and badge helpers. Prefer extending it for badge/status display consistency instead of duplicating classes across pages.
- `components/app-shell.tsx` includes the protected `/room-rack` navigation item. Protected operational routes remain excluded from the sitemap.
- Sitemap review for this phase: no public/crawlable routes were added; `app/sitemap.ts` intentionally remains unchanged.

## Phase 4.5 second-pass notes (2026-06-19)
- The second pass replaces the shallow one-file Phase 4.5 approach with reusable front-office modules while preserving protected routes, RLS-aware Supabase reads, and existing Server Actions as the only write layer.
- Calendar is split into `components/front-office/calendar.tsx` plus the small route loader at `app/(app)/calendar/page.tsx`. It now has a toolbar, sticky date header, category groups, room rows, reservation bars, a reservation drawer, and a create-from-cell drawer that pre-fills room and arrival/departure dates and submits through `createReservation`.
- Reservations are split into `components/front-office/reservations-table.tsx` and `components/front-office/reservation-form.tsx`, with route-level loading/filtering in `app/(app)/reservations/page.tsx`. The page now has meaningful query-driven filters, search, sort, pagination, a selected-reservation workspace, proper status workflow actions, deletion, edits, and additional guest management.
- `lib/front-office/metrics.ts` centralizes operational date/status calculations for reservation filtering, dashboard metrics, occupancy, arrivals/departures, guest names, and stay nights. Prefer extending this helper for future front-office calculations rather than duplicating date logic in pages.
- Room Rack now supports floor/category/status/occupancy filters, current-stay state, arrival/departure indicators, max occupancy display, real housekeeping status updates through `updateRoomHousekeepingStatusAction`, and links to concrete reservation/calendar workflows instead of placeholder labels.
- Guest Registry now derives last stay, upcoming stay, total stays, current guest, returning guest, and VIP-from-notes filters from tenant reservations; passport/reference search is supported through guest notes without adding new schema.
- Dashboard now uses `calculateDashboard(...)` for arrivals, departures, in-house, available rooms, dirty/out-of-order/clean/inspected room counts, occupancy tonight, future arrivals, and reservation status breakdown.
- Sitemap review for this second pass: no public/crawlable route was added; all new/changed routes are protected PMS routes, so `app/sitemap.ts` remains unchanged.

## Phase 4.5 functionality-fix notes (2026-06-19)
- Front-office calculations now use the active hotel's timezone via `hotelToday(...)`; do not reintroduce `new Date().toISOString()` for hotel-day operational metrics.
- Dashboard semantics are fixed to the Phase 4.5 definitions: arrivals today are confirmed reservations with `check_in === today`; departures today are `confirmed`/`checked_in` reservations with `check_out === today`; in-house is only `checked_in` reservations occupying `[check_in, check_out)`; available rooms subtract unique blocking occupied rooms plus `out_of_order` rooms; upcoming arrivals are future confirmed reservations only.
- Reservation Center defaults to `filter=all` and should not hide confirmed reservations by default. Keep pagination/search/filter links query-driven and preserve sort/search parameters when practical.
- Date inputs must receive normalized `YYYY-MM-DD` values. Use `normalizeDateInput(...)` for any date that may originate from query strings or localized UI text.
- Room Rack check-in/check-out controls must submit `changeReservationStatus` forms when a current reservation exists; if no current reservation exists, check-in/check-out controls stay disabled and the user can create a stay from the calendar create flow.
- Reservation status changes now revalidate `/reservations`, `/calendar`, `/dashboard`, `/room-rack`, and `/guests` so front-office screens do not show stale operational state after check-in/check-out/cancel/delete/add-guest changes.
- Sitemap review for this functionality pass: no public/crawlable route was added; `app/sitemap.ts` remains unchanged.

## Phase 5 professional housekeeping module (2026-06-20)
- `/housekeeping` is now a real operational board (no new DB tables). Structure: `app/(app)/housekeeping/page.tsx` is a small loader; the interactive board is `components/housekeeping/HousekeepingBoard.tsx` (client) composed of `HousekeepingFilters.tsx`, `HousekeepingRoomCard.tsx`, and `HousekeepingBulkActions.tsx`. Domain helpers live in `lib/housekeeping/status.ts` (status order, occupancy/group-by options, `HkLabels`) and `lib/housekeeping/room-state.ts` (`buildHkRooms` derives occupied / current guest / arrival-today / departure-today / next-arrival from confirmed+checked-in reservations using hotel-local `today` and `[check_in, check_out)`).
- Writes go through the NEW `server/actions/housekeeping.ts` → `setHousekeepingStatusAction` (handles single + bulk via comma-separated `room_ids`). It derives the hotel from the session (`getCurrentHotel(user.id)`) and never trusts a client `hotel_id`, validates with zod (`room_ids` uuids + `status` enum), scopes the update by `hotel_id` on top of RLS, and revalidates `/housekeeping`, `/room-rack`, `/rooms`, `/calendar`, `/dashboard`. The board uses `useOptimistic` for 1-tap feedback. The older `updateRoomHousekeepingStatusAction` (form `hotel_id`) still backs room-rack/calendar/rooms quick controls.
- Board features: status counts + arrivals/departures chips (clickable filters), group-by Status/Floor/Category, filters (floor, category, status, occupancy = vacant/occupied/arriving/departing/out_of_order), search (room/guest/category), multi-select with a sticky bulk bar (Clean/Dirty/Inspected/Out of Order; OOO confirms), and per-card quick status buttons. Mobile-first card grid, no wide table; filters sticky `top-14`, bulk bar sticky bottom.
- i18n: housekeeping terminology updated per spec — inspected = DE "Kontrolliert" / TR "Kontrol edildi"; out_of_order TR = "Kullanım dışı" (DE "Außer Betrieb", EN unchanged). Board strings added under the `housekeeping` namespace; the page passes a plain `HkLabels` object to the client board (no functions across the boundary). Internal enum values stay English.
- Check-out → dirty is unchanged (`server/actions/reservations.ts` `changeReservationStatus`) and verified.

## Phase 4.9 reservations grid + i18n completion / main integration (2026-06-20)
- This branch was re-synced with `main` after PRs #13 and #14 merged. Integration decisions: keep the richer i18n'd Guest Registry from #14 (`app/(app)/guests/page.tsx`); take #13's app-shell/calendar refinements; and replace the server reservations table with a new client-side grid (the user explicitly asked to remove the per-row actions column and add column filtering + customizable columns). `components/front-office/reservations-table.tsx` was removed.
- Reservations are now: `components/front-office/reservations-list.tsx` (client — instant search, preset tabs, **per-column filters** for status/room/guest, **sortable headers**, **show/hide columns** persisted in `localStorage` under `meinhotel_res_cols`, client pagination, whole-row click → `?selected=`) plus `components/front-office/reservation-detail.tsx` (server drawer — status workflow actions, edit form, additional guests, delete). The page renders the client grid full-width and the server drawer only when `?selected=` / `?selected=new` is present.
- `components/front-office/badges.tsx` holds client-safe color maps + `StatusPill`/`HousekeepingPill`. `components/front-office-utils.tsx` keeps the async localized `StatusBadge`/`HousekeepingBadge` (server-only) and re-exports the class maps. Client components must import pills/classes from `badges.tsx`, never the async badges.
- i18n is now complete on the primary surfaces including the onboarding form (`components/create-hotel-form.tsx`) and auth action/route messages (`server/actions/auth.ts`). Dictionary gained `reservations.columns`, `reservations.reset`, `reservations.clickRowHint` (from #13), and the `createHotel` namespace. Remaining English-only: the client crash screens (`app/(app)/error.tsx`, `app/global-error.tsx`).

## Phase 4.8 full-screen UX + i18n pass notes (2026-06-19)
- Layout: `components/app-shell.tsx` is now a client component with a collapsible sidebar (persisted in `localStorage` under `meinhotel_sidebar_open`, off-canvas on mobile, hamburger in a sticky top bar) and a **full-width** main area (the old `mx-auto max-w-6xl` cap is gone). Working screens must use the full width; narrow pages constrain their own cards. The protected layout passes `nav`/`shell` string slices (not the whole dictionary) so the client shell stays serializable.
- Right panels are closed by default and open on demand everywhere (calendar + reservations). The drawer is URL-param driven (`?reservationId=` / `?selected=` / `?selected=new`), so the grid/table is full-width until something is selected and "close" is a link that clears the param. Do not reintroduce always-on side panels.
- Calendar (`components/front-office/calendar.tsx`): day columns are flexible (`repeat(days, minmax(0,1fr))`) and fill the screen with horizontal scroll only when needed; reservation bars are **absolutely positioned with half-day offsets** (arrival starts mid-cell, departure ends mid-cell) computed from `clampReservationToRange`. Keep the half-open `[in, out)` semantics when touching bar geometry. Cancelled/no-show bars render at reduced opacity. Lane packing is retained.
- Reservations (`components/front-office/reservations-table.tsx`): full-width table, whole-row click opens the detail via `components/ui/row-link.tsx` (keyboard accessible), no per-row actions column (status/edit/delete live in the detail drawer), a small `+ New reservation` button opens the create drawer (`?selected=new`). Filter tabs + search + sort are preserved.
- i18n: `lib/i18n.ts` now holds a full nested DE/EN/TR dictionary (`Dictionary` type, German is the source of truth; interpolated entries are functions and must NOT be passed to Client Components). Use `getTranslations()` in Server Components and pass plain string slices to Client Components (e.g. calendar menus get `t.calendarMenu`). `StatusBadge`/`HousekeepingBadge` are async Server Components that localize internally — only render them inside Server Components. Internal enum values stay English.
- Remaining hardcoded text (documented gaps, English/German): `app/(app)/error.tsx` + `app/global-error.tsx` (client crash screens), `components/create-hotel-form.tsx` (onboarding form), and the `server/actions/auth.ts` / `auth/confirm` messages.

## Phase 4.7 production-hardening / audit pass notes (2026-06-19)
- This pass was an audit + bug/UX/safety fix pass over the existing front office. No new database tables, migrations, RLS, invoices, payments, booking engine, channel manager, or night audit were added.
- Error/loading boundaries now exist: `app/(app)/error.tsx`, `app/(app)/loading.tsx`, `app/global-error.tsx`, and `app/not-found.tsx`. The calendar route no longer `throw`s on query errors — it renders an inline error banner like the other pages. Prefer surfacing Supabase `error.message` in an inline red banner instead of throwing or silently rendering empty data.
- Destructive deletes (reservation, guest, room, category) now go through `components/ui/confirm-submit.tsx` (a client submit button that calls `window.confirm`). FK/unique violations are mapped to receptionist-friendly text via `describeDbError(...)` in `server/actions/helpers.ts`. Prefer Cancel over Delete for reservations — delete is for mistakes only and is blocked by FK when history exists.
- `server/actions/helpers.ts` adds `describeDbError(...)` and `safeRedirectPath(...)`. `createReservation` accepts an optional `redirect_to` form field (validated by `safeRedirectPath`) so the calendar create-from-cell flow returns to `/calendar` instead of bouncing to `/reservations`. `ReservationForm` takes a `redirectTo` prop that renders the hidden field.
- Reservation Center: removed the non-functional bulk-select checkbox column; the side panel no longer pre-loads an arbitrary reservation into an edit form (it shows a prompt until one is selected); status action buttons are verbs (`Confirm`, `Cancel`, `No-Show`, `Check In`, `Check Out`); selecting a row preserves the active `filter`/`sort`/`q`; the reservations query is bounded (`order check_in desc, limit 2000`) and re-sorted in memory.
- Guest Registry was rewritten from "render an editable form for every guest" to a table + single selected-guest editor (`/guests?selected=<id>`), which fixes a serious DOM/perf problem and duplicate-id a11y bug. Guest filters are `All / VIP / Returning / In-house / Past guest`.
- Calendar reservation bars now use greedy interval lane-packing (`packReservationLanes`) so non-overlapping reservations share a lane and rows stay compact. The create drawer opens whenever a room is provided (date defaults to today) so room-cell "New reservation" works.
- `/housekeeping` is now a real board (was a placeholder): rooms grouped/counted by housekeeping status with departures-today and stayover counts and per-room quick status updates through `updateRoomHousekeepingStatusAction`. That action now also revalidates `/housekeeping` and `/dashboard`; `revalidateFrontOffice()` also revalidates `/housekeeping`. `components/placeholder-page.tsx` was deleted (dead code).
- i18n: `app/layout.tsx` now sets `<html lang>` from the language cookie; the app shell chrome is fully localized (`noHotelYet`, `loggedInAs` added to `lib/i18n.ts`). Internal enum values stay English. Comprehensive per-screen string extraction (DE/EN/TR) for reservations/calendar/guests/rooms/dashboard remains the recommended next dedicated task; do not ship half-translated screens.
- Dashboard/Room Rack/Guests/Housekeeping now surface Supabase query errors instead of silently rendering empty data. The dashboard "Reservation status" card is labeled as active & upcoming (it only loads `check_out >= today`).
- Sitemap review for this pass: only protected PMS routes/components changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 4.6 calendar/front-office fix pass notes (2026-06-19)
- Phase 4.6 focuses on making the existing Phase 4.5 UI operational rather than redesigning it. No new database tables, invoices, payments, booking engine, channel manager, or night audit were added.
- Hotel-local date logic now lives in `lib/dates/hotel-day.ts`; keep operational dashboards, filters, calendar defaults, and date inputs on hotel-local `YYYY-MM-DD` values.
- Calendar rows no longer rely on hardcoded 14-day spans. The date area uses `daysInView` for `gridColumn` and `gridTemplateColumns`, so 7/14/30-day views render correctly.
- Calendar empty-cell interactions are handled by `components/front-office/calendar-interactions.tsx`: click/drag across cells opens the create drawer with `room_id`, `check_in`, and `check_out` query values; right-click opens functional context actions.
- Reservation bars now open the existing drawer on `/calendar` and expose right-click actions for details/edit/status/delete through existing Server Actions. Room rows and Room Rack cards also expose context menus for housekeeping status changes and reservation creation.
- Reservation Center filter and pagination links preserve `q`, `sort`, and `filter` via `URLSearchParams`; filter changes reset `page=1`. The main table column order is now Status, Arrival, Departure, Room, Guest, Nights, Adults, Children, Housekeeping, Actions; secondary ID/source/balance details remain in the detail panel.
- A minimal app language system was added with cookie persistence in `lib/i18n.ts`, `server/actions/i18n.ts`, `components/language-switcher.tsx`, and App Shell/Settings selectors. German is default; Turkish and English are available. Internal database enum values remain English.
- Sitemap review for Phase 4.6: only protected PMS routes/components were changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 4.9 front-office workspace usability pass notes (2026-06-19)
- This pass keeps the existing protected PMS scope and focuses on usable front-office screen real estate: the App Shell now defaults the sidebar closed on all screen sizes, remembers explicit user choice, and uses tighter main padding so operational grids can use the full viewport.
- Reservation Center keeps details/create closed by default and now opens them as a fixed right-side drawer only after a row or the small `+ New reservation` control is selected, so the table remains full-width for normal work. The table has a denser PMS-style header and lightweight per-column filter inputs for arrival, departure, room, and guest search affordances; no right-side actions column was added.
- Calendar keeps the half-day arrival/departure bar geometry and now uses a fixed right-side drawer for reservation details/create flows so the room plan grid is not squeezed when a reservation is selected.
- i18n note: reservation row-click helper text was added to DE/EN/TR. Continue adding full dictionary keys rather than hardcoding labels in front-office components.
- Sitemap review for this pass: only protected operational screens/components changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 4.10 performance/usability/guest-experience pass notes (2026-06-19)
- This pass stayed within the existing protected PMS workflows and did not add new modules, payments, invoices, booking engine, channel manager, or night audit.
- Guest Registry search is now evaluated against the already-loaded guest/stay working set so receptionist search covers first name, last name, email, phone, notes, and room numbers from reservation history without extra navigation.
- Guest profiles now show PMS-style personal details, stay metrics, returning/VIP/frequent/current indicators, and chronological reservation history with room, status, and nights; history links open the reservation drawer directly.
- Guest stay summaries are precomputed once per request in a guest-id map instead of repeatedly filtering all stays for every table row and selected profile.
- Reservation drawers now include quick operational forms for extend one night, shorten one night, duplicate to the next stay, and move room, all using existing Server Actions and fixed right-side drawers so tables/calendars do not resize.
- Sitemap review for Phase 4.10: only protected operational screens/components changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 6 professional guest profile / guest card module (2026-06-20)
- Phase 6 upgrades `/guests` from a simple registry into a professional PMS guest-card workflow while staying within protected app routes and existing Supabase/RLS tenancy. No invoices, payments, booking engine, channel manager, or night audit were added.
- Guest data model was expanded by migration `supabase/migrations/202606200001_phase_6_guest_profiles.sql`. New fields include personal flags/details (`gender`, `language`, `vip`, `blacklist`, `marketing_consent`), contact/address extensions (`secondary_phone`), identity/Meldeschein preparation fields (`document_type`, `document_number`, `document_issued_by`, `document_expiry_date`, `place_of_birth`), company fields, preference fields, and `internal_warning`. Existing `hotel_id`, RLS policies, and timestamp trigger behavior remain unchanged; new hotel-scoped indexes support receptionist search/filter workflows.
- `types/database.ts`, `lib/validations/phase2.ts`, and `server/actions/guests.ts` now understand the expanded guest profile. Guest writes are still Server Actions only and Zod-validated. Do not add client-side direct writes or API routes for guest data.
- `/guests` now supports professional registry filters and sorting: VIP, returning, current, upcoming, birthday-this-week, and warning/blacklist filters; sorting by name, last stay, upcoming stay, total stays, and birthday. Search includes name, email, phone, document number, company name, notes, internal warning, and room-number history. The selected guest panel shows profile data, stay metrics, badges, stay history with room/status/adult-child counts, and the expanded editable guest-card fields.
- Reservation flows read the richer guest fields. Reservation guest selection shows email/phone plus VIP/warning indicators; reservation details show VIP, warning/blacklist, and birthday-during-stay badges. The new-reservation drawer includes a quick guest creation form (`createGuestFromReservationAction`) that returns to `?selected=new&guest=<id>` so the newly created guest is immediately selected in the reservation form.
- Dashboard now loads tenant-scoped guest birthdays and shows a birthdays card for today plus the next seven hotel-local days. Keep birthday calculations hotel-local and avoid replacing them with raw UTC `new Date().toISOString()` logic.
- i18n keys for the guest-card module, reservation quick-create guest label, and dashboard birthdays exist in DE/EN/TR in `lib/i18n.ts`. Continue adding visible text there; do not hardcode user-facing labels in guest/reservation UI.
- Sitemap review for Phase 6: only protected PMS routes changed (`/guests`, `/reservations`, `/dashboard`); no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 5.1 PMS usability audit + Reservation Center polish (2026-06-20)
- A focused UX/workflow audit was recorded in `docs/pms-ux-audit-2026-06-20.md`. It covers Dashboard, Calendar, Reservation Center/Drawer, Guest Profiles, Room Rack, Housekeeping, Rooms, Categories, Settings, mobile/tablet, performance, i18n, and sitemap impact with Critical/High/Medium/Low priorities.
- Highest-value implementation in this pass stayed inside existing PMS modules: no invoices, payments, channel manager, rate/accounting/POS, new database tables, or new major modules were added.
- Reservation Center (`components/front-office/reservations-list.tsx`) now has an above-the-fold operational count strip, sticky grid headers, client-side quick filters for Today/Tomorrow/This Week/In House/VIP/Repeat Guests/Checked In/Checked Out/Due Out, a reset control, and it honors the initial `?filter=` intent from dashboard links via `app/(app)/reservations/page.tsx`.
- New i18n dictionary keys were added under `reservations.quick` and `reservations.stats` in DE/EN/TR. Continue adding dictionary keys instead of hardcoding UI strings.
- Calendar (`components/front-office/calendar.tsx`) now keeps the active hotel date visible in the toolbar and improves reservation-bar focus/hover affordance while preserving existing half-open stay geometry, drawers, and context-menu flows.
- Sitemap review for this pass: only protected PMS screens/internal docs changed; no public/crawlable route was added, so `app/sitemap.ts` intentionally remains unchanged.

## Phase 5.1 review fix notes (2026-06-20)
- Addressed PR review feedback on Reservation Center quick filters. `applyQuickFilter(...)` now receives the full reservations collection as `allReservations`, so Repeat Guest detection is calculated against all loaded reservations even when a tab/filter subset is active. The repeat guest count map is only built when the active quick filter is `repeat`.
- `app/(app)/reservations/page.tsx` keys `ReservationsList` by `params.filter ?? "all"`, forcing a remount when operators navigate between dashboard filter links such as arrivals and departures. This prevents stale client state from overriding the new dashboard intent.
- Sitemap review for this review fix: only protected Reservation Center code and handoff notes changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 5 audit/correctness pass (2026-06-20)
- Dashboard KPI calculations now use one sellable-room base: `sellableRooms = total rooms - out_of_order rooms`. Occupancy is `unique blocking occupied room ids / sellableRooms`, and available/empty rooms are derived from the same base by subtracting occupied + out-of-order rooms. The UI shows the transparent formula (e.g. `2 / 6 satılabilir oda`).
- Dashboard `Otelde / Im Haus / In House` semantics were clarified: the top KPI now shows in-house guest headcount (`adults + children`) for checked-in stays occupying `[check_in, check_out)`, while the occupancy card remains room-based.
- Dashboard housekeeping summary and the housekeeping board both derive their clean/dirty/inspected/out_of_order counts directly from the same tenant-scoped `rooms.housekeeping_status` query; the four statuses should always sum to total rooms.
- Dashboard reservation-status widget now includes only active statuses (`confirmed`, `checked_in`) with `check_out >= today`; cancelled/no-show/checked-out history is intentionally excluded so the title and data agree.
- Housekeeping room state remains grouped by room id and now exposes current stay dates alongside the guest name. If one guest legitimately has multiple rooms, the cards remain distinguishable by room number and stay dates.
- `getTodayInTimeZone(timezone, date?)` accepts an optional Date for regression testing midnight/timezone boundaries; production callers still default to the current instant.
- Added lightweight `tsx --test` regression tests in `tests/front-office.test.ts` for sellable-room occupancy/availability reconciliation, per-room occupied guest names, checkout-exclusive date semantics, hotel-timezone day boundaries, and static RLS/double-booking migration safeguards.
- Mobile dashboard KPIs are compact 2/3/6-column tiles, and housekeeping room cards were tightened to compact rows/buttons for larger 5–80 room boards while keeping one-tap status updates.
- Copy polish: removed implementation-leak phrasing such as “loaded operational horizon” and toned down dashboard “command center” language in DE/EN/TR. Continue adding visible strings to `lib/i18n.ts` with German, English, and Turkish parity.
- Sitemap review for this pass: only protected PMS routes/components and tests changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 7 Settings hub / configuration center notes (2026-06-20)
- The main App Shell navigation no longer includes the configuration-only `Odalar` item. Daily operations remain in the top-level nav: dashboard, reservations, calendar, room rack, guests, housekeeping, and settings. `/room-rack` remains operational and must not be moved into Settings.
- `/settings` is now the configuration hub with URL sections: `property`, `billing`, `categories`, `rooms`, `team`, and `operations`. Desktop uses a left sub-nav; mobile uses a horizontal section selector. Future-only cards for Meldewesen, payment methods, channel manager, and rate plans remain placeholders only.
- `/rooms` and `/rooms/categories` are retained only as protected redirects to `/settings?section=rooms` and `/settings?section=categories`; room/category create-edit-delete UI now lives in `app/(app)/settings/page.tsx` and continues using the existing Server Actions.
- New settings persistence lives in `server/actions/settings.ts` with Zod schemas in `lib/validations/settings.ts`. New Turkish/German settings strings are centralized in `lib/settings-i18n.ts`; keep adding settings-hub copy there (or migrate into the main dictionary in a future cleanup) instead of hardcoding UI text.
- Database changes for the hub are in `supabase/migrations/202606200002_settings_hub.sql`: extended `hotels` property/billing/settings columns, `rooms.is_active`, `tax_rates`, and same-hotel `hotel_members` visibility for team settings. Keep money values as integer cents.
- Room setup manages room identity/config only: number, floor, category, active flag, and notes. Housekeeping clean/dirty/inspected/out-of-order remains operational in Housekeeping / Room Rack. Deleting a room with reservation history is blocked; deactivate (`is_active=false`) instead.
- Category deletes are pre-checked and blocked when assigned rooms still exist. Tax rates are configuration data only; do not add invoice creation, numbering, PDF, payment, fiscalization, channel-manager, or rate-plan logic in this area.
- Operational settings are stored in `hotels.settings`: `auto_dirty_on_checkout`, `require_inspection_before_sellable`, and `default_reservation_status`. Reservation creation/status code respects these settings; do not reintroduce hardcoded checkout-dirties-room or default-confirmed behavior without checking this JSON.
- Sitemap review for this phase: no public/crawlable routes were added. Settings and room redirects are protected PMS routes, so `app/sitemap.ts` remains unchanged.

## Phase stabilization / Settings form hardening notes (2026-06-20)
- This pass audited the protected PMS surfaces against `PMS-MVP-Architektur-Plan.md` with a focus on stabilization rather than new feature domains. No new public pages, database tables, write layers, or business modules were added.
- Settings hub form markup was hardened: tax-rate and room-category update/delete controls no longer render nested `<form>` elements. Delete buttons now target sibling Server Action forms through `ConfirmSubmit` `formId`, avoiding invalid HTML, hydration differences, and accidental submit routing in the configuration center.
- Settings room management now renders a compact mobile card editor below `md` while preserving the existing desktop table/editor. This reduces horizontal overflow and makes room edits/deletes usable from phones without moving room setup out of `/settings`.
- Settings tax-kind labels are now sourced from `lib/settings-i18n.ts` for DE/TR instead of English literals in the UI. Continue adding settings-hub copy there until settings strings are migrated into the main dictionary.
- App Shell menu accessibility was corrected: overlay/close/toggle controls now use localized menu labels (`shell.menu`, `shell.closeMenu`) instead of hardcoded or incorrect logout labels. The sidebar remains closed by default to preserve operational workspace width.
- Validation for this pass: `npm run test`, `npm run typecheck`, `npm run lint`, and `npm run build` pass. `npm run build` still emits the known Supabase Edge Runtime warning from middleware and webpack cache large-string warnings; no app build failure.
- Sitemap review: only protected PMS/settings shell code changed. No public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 8 payments + fiscalization seam notes (2026-06-20)
- Payments are added as a protected PMS module at `/payments` plus internal receipts at `/payments/[id]/receipt`; the route is authenticated and must remain excluded from the public sitemap. `components/app-shell.tsx` includes the protected Payments nav item. No public/crawlable route was added, so `app/sitemap.ts` remains unchanged after review.
- Database changes live in `supabase/migrations/202606200004_payments_fiscalization.sql`. `public.payments` is tenant-scoped by `hotel_id`, links to `reservation_id` and/or `invoice_id`, stores positive integer `amount_cents` with `type = charge|refund`, supports methods `cash|card|bank_transfer|online`, and stores fiscal fields (`fiscal_receipt_id`, `fiscal_signature`, `fiscal_status`). RLS policies allow hotel members only. Payments are append-only via `enforce_payments_append_only`; UPDATE/DELETE is blocked except for a transaction-local bypass intended only for future controlled fiscalization-status updates. Corrections must be refunds, never edits/deletes.
- Payment writes go only through `server/actions/payments.ts` and are Zod-validated by `lib/validations/payments.ts`. The action derives `hotel_id` from the current session/hotel and never trusts a client hotel id. Cashless methods are marked `fiscal_status = not_required`; cash is rejected only when `cash_handling_enabled=false`; otherwise cash records successfully and is tagged by the active fiscalization seam.
- Balance helpers live in `lib/payments/balances.ts`: invoice open balance is `invoice.total_gross_cents - (charges - refunds)`, and invoice payment attribution includes direct invoice payments plus reservation deposits where `invoice_id IS NULL`. Reservation details show paid/open context and deposit/refund entry; invoice details show payment status (`unpaid`, `partially_paid`, `paid`, `overpaid`), balance, history, settlement/refund entry, and the cash warning.
- Fiscalization architecture lives in `lib/fiscalization/`. `FiscalizationProvider` is the seam; `NullFiscalizationProvider` is the ONLY implementation now. It never signs or fakes RKSV/TSE data, DEP chains, receipt chaining, QR codes, or monthly/yearly closing receipts. It records cash as `not_fiscalized` and `status().ready=false`. A future certified provider (for example Austrian fiskaltrust) should be added as one class selected in `getFiscalizationProvider()` when `hotels.settings.fiscalization_mode === "provider"` and external credentials are configured.
- Settings → Operations now stores payment/fiscalization config inside `hotels.settings`: `cash_handling_enabled` (default true), `fiscalization_mode` (`none` default, `provider` future), and provider name/credential placeholders. The UI displays a strong DE/TR warning that cash is currently recorded without a registered/certified cash register and is not legally official; operators must connect a certified solution and confirm obligations with their Steuerberater.
- Payment UI strings live in `lib/payments/i18n.ts` with German and Turkish parity. Settings strings for fiscalization live in `lib/settings-i18n.ts`. Continue adding visible copy to i18n files rather than hardcoding.
- Internal receipts for unfiscalized cash are plain operational confirmations only and must remain clearly marked as not legally official until a certified provider returns signatures/QR data. Do not implement Stripe, card storage, self-built signatures, DEP, TSE, receipt chaining, Meldezettel, accounting exports, pricing, channel manager, or provider SDKs unless explicitly requested in a future phase.

## Phase 8.1 payments UI + Folio / Account Card pass (2026-06-20)
- `/payments` is now a responsive operational payments workspace rather than a fixed split layout. The page uses the app shell width, bounded `max-w-7xl`, safe-area bottom padding, mobile card fallbacks for recent payments, compact fiscalization details, and daily method/net/refund summary cards. Keep protected payments routes out of `app/sitemap.ts`.
- Payment recording now uses `components/payments/payment-form.tsx`. It hides manual UUID fields when opened from a reservation or invoice context, uses selector dropdowns populated with searchable labels (guest/room/date/reservation ID or invoice number/guest/open balance), and converts a user-facing currency input (for example `150,00 €`) into integer cents before submitting. Server validation in `lib/validations/payments.ts` still enforces positive integer cents and requires either a reservation or invoice link.
- `server/actions/payments.ts` remains the only payments write layer. It derives the active hotel from the session, respects cash-enabled settings, keeps payments append-only via the database trigger, records refunds as new payment rows, and revalidates payments/invoices/reservations/dashboard/room-rack after inserts.
- Folio / Account Card logic lives in `lib/payments/folio.ts`; UI lives in `components/payments/folio-card.tsx`. The folio is derived from existing invoices, invoice_items, and payments only; it does not duplicate financial state. Debit rows cover invoice charges/items and refund outflows; credit rows cover payments/deposits and credit notes; open balance is debit minus credits using existing integer-cent payment helpers.
- Reservation details now show a Folio / Kontokarte / Hesap kartı section plus contextual deposit/payment/refund recording and invoice links. Invoice details now show the same folio concept, payment history/balance/status, and a contextual payment form without requiring staff to type IDs.
- Payment i18n was expanded in DE/TR/EN for folio/account-card terminology, payment selectors, daily summary, compact fiscalization warning text, deposits, refunds, open balance, and folio row types. Prefer extending `lib/payments/i18n.ts` for future payment/folio strings.
- Sitemap review for this pass: only protected PMS routes/components changed (`/payments`, `/reservations`, `/invoices/[id]`); no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 8.1 review follow-up notes (2026-06-20)
- Folio ledger calculation was corrected after review: when invoice items are available for an invoice, the invoice-level `invoice_charge` row is a document header with `debit_cents = 0` so the folio running balance is not double-counted. Invoice item rows now use the same computed invoice date (`issued_at ?? created_at`) as the invoice header to avoid ledger date mismatches.
- Payment amount entry was hardened: the visible currency input is submitted as `amount_display` as well as mirrored into hidden `amount_cents`, and both client (`parseCurrencyToCents`) and server (`displayToCents`) parsing use absolute values so staff can type refund amounts naturally as `-50` while `type=refund` controls the financial direction.
- Sitemap review for this follow-up: no route changed and no public/crawlable page was added; `app/sitemap.ts` remains unchanged.

## Phase 8.2 PMS desktop workspace architecture pass (2026-06-20)
- This pass audited the CRUD-to-front-office gap and introduced a desktop-style workspace architecture without adding business modules, database tables, public routes, branding changes, or a new write layer. The implementation is intentionally UI/workflow-focused and keeps existing Server Actions/RLS behavior intact.
- `components/pms-workspace-manager.tsx` is now the global PMS workspace manager, mounted from `components/app-shell.tsx`. It listens for `pms:open-workspace` and `pms:context-menu` browser events and can keep multiple Reservation, Folio, Invoice, and Guest Card windows open at once. Desktop windows are draggable, resizable, minimizable, and stacked; mobile/tablet falls back toward modal/sheet-style access instead of forcing desktop window controls.
- The right-side reservation drawer has been reduced to a quick-summary responsibility only. On `/reservations`, selected reservations now show guest name, status, arrival, departure, room, balance/payment placeholders, VIP, and quick guidance instead of embedding the full reservation edit/folio/payment workspace inside a narrow panel.
- Reservation rows in `components/front-office/reservations-list.tsx` now support desktop right-click, touch long-press, and double-click. Right-click/long-press opens the universal PMS context menu; double-click opens the Reservation Workspace. Single click still preserves existing selection URL behavior and summary-drawer workflow.
- Calendar interactions in `components/front-office/calendar-interactions.tsx` now open workspace windows from reservation context actions, and click-drag over cells creates a reservation draft workspace while staying on the calendar screen. Existing context actions that submit Server Actions (status changes, housekeeping updates, deletes) remain available.
- Calendar reservation bars in `components/front-office/calendar.tsx` support double-click to open the large Reservation Workspace while preserving existing half-day arrival/departure geometry and `[check_in, check_out)` semantics.
- The new Folio Workspace includes the hotel-style ledger shape requested for future expansion: Date, Reference, Description, Debit, Credit, and Balance with running-balance-ready rows. It is a workspace UI shell over existing payment/invoice/folio concepts and does not create duplicate accounting state.
- Universal context-menu actions are intentionally routed through workspace windows for non-finalized workflow areas such as folio, invoice, guest card, move room, change dates, notes, and VIP marking. Do not add new database tables or direct client writes for these actions; future persistence must continue through existing or carefully scoped Server Actions.
- Sitemap review for this pass: only protected PMS shell/components/routes changed and no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 8.2 mobile workspace/action-sheet/calendar fix pass (2026-06-20)
- Responsive PMS workspace rules are now centralized in `components/pms-workspace-manager.tsx`: desktop (`>=1024px`) keeps draggable/resizable PMS windows; tablet (`768px–1023px`) opens the active workspace as a centered modal capped at `95vw`/`90dvh`; mobile (`<768px`) opens Reservation/Folio/Invoice/Guest as full-screen `h-dvh` sheets with fixed header, horizontally scrollable tabs, scrollable content, sticky footer actions, and safe-area padding.
- Mobile long-press and context behavior now routes to bottom action sheets instead of desktop floating menus. The universal PMS context menu clamps desktop coordinates to the viewport, disables invalid status actions from the current reservation status, restores body scroll on cleanup, and uses translated action labels from `lib/i18n.ts` (`workspace.actions`).
- Reservation Center mobile layout now renders reservation cards below `md` rather than forcing the desktop grid. Cards contain status, guest, room, arrival/departure, nights/adult/child counts, housekeeping, and a quick action button; rows/cards use touch-safe long-press handling and `select-none`/`touch-manipulation` to avoid iOS native selection menus.
- Calendar mobile layout now defaults to 7 days for mobile user agents when no `view` query is provided, keeps 7/14/30 switching, uses a responsive sticky room column (`clamp(...)`), constrains horizontal overflow to the calendar scroller, clamps context menus/action sheets, and makes calendar drawers full-screen `h-dvh` sheets on mobile while preserving right-side drawers on larger screens.
- No public/crawlable routes were added in this pass. `/reservations`, `/calendar`, `/room-rack`, and the PMS workspace/action-sheet flows remain protected internal PMS UI, so `app/sitemap.ts` remains unchanged.

## Phase 8.3 mobile UX stabilization notes (2026-06-20)
- This pass was a bugfix/UX stabilization pass only: no new modules, branding redesign, database changes, public routes, or sitemap entries were added. Sitemap review: changed routes remain protected PMS routes (`/reservations`, `/calendar`, `/room-rack` interactions), so `app/sitemap.ts` remains unchanged.
- Responsive PMS workspaces now live in `components/pms-workspace-manager.tsx`: desktop (`>=1024px`) keeps draggable/resizable windows and quick summaries; tablet (`768–1023px`) uses a centered modal capped to 95vw/90dvh; mobile (`<768px`) uses a full-screen `h-dvh` sheet with fixed header, scrollable content, sticky footer actions, safe-area padding, and no drag/resize handles. Workspace body/menu scroll locking now restores body overflow/padding on cleanup.
- Mobile long-press/context behavior was hardened. `components/pms-workspace-manager.tsx` forces touch-origin menus to bottom action sheets on mobile, clamps desktop menus to the viewport, disables invalid status actions, uses large tap targets, and prevents iOS text callouts through `.touch-callout-none` in `app/globals.css`. `components/front-office/calendar-interactions.tsx` mirrors the same bottom-sheet pattern for calendar/room-rack menus and restores body scroll after close/unmount.
- Reservation Center mobile UX in `components/front-office/reservations-list.tsx` now renders cards below `md`, with status/guest/room/arrival/departure/nights/guest counts/housekeeping/actions contained inside each card. The desktop table remains `md+`; action buttons no longer float outside rows/cards. Mobile filters use compact horizontal chips, compact stats, and an advanced-filter `<details>` section.
- Calendar mobile hardening in `components/front-office/calendar.tsx` keeps the page width contained while the room-plan grid scrolls horizontally inside its own bordered container. The room column is narrower on phones, reservation bars use `touch-callout-none`, bars remain inside the grid, and the existing server-side user-agent fallback keeps mobile default view at 7 days with 14/30 switches still available.
- i18n additions: action labels remain sourced from `lib/i18n.ts` (`workspace.actions` and `calendarMenu`) for DE/EN/TR; common yes/no/payment-status labels were added so the reservation summary no longer hardcodes English. Do not add new hardcoded action labels in client components; extend the dictionary instead.

## Phase 5 calendar production crash fix (2026-06-20)
- Fixed a production Server Components render crash on `/calendar`: `components/front-office/calendar.tsx` is a Server Component and must not attach event handlers such as `onDoubleClick` directly to rendered elements or import browser-only workspace helpers. Calendar reservation bars now keep the normal link behavior to the URL-driven reservation drawer; browser-only workspace interactions remain in client components such as `components/front-office/calendar-interactions.tsx` and `components/front-office/reservations-list.tsx`.
- The console `background.js FrameDoesNotExistError` and `content-script.js AdUnit` messages shown in Chrome are browser extension/content-script noise, not application/server errors. The actionable app error was the Next.js Server Components render failure on `/calendar`.
- Sitemap review for this fix: only protected PMS calendar component behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 8.6 professional PMS workspace notes (2026-06-20)
- Reservation details now open as a large workspace modal (`size="workspace"`) rather than a narrow detail panel. The workspace keeps a left summary card for reservation number, guest, room, stay dates, persons, status/payment balance and notes, while the main pane adds PMS-style tabs (Overview, Guest, Rooms / Stay, Prices, Folio, Notes, History), a line-item stay table, and toolbar actions for save/print/email/duplicate/move/change/open folio/create invoice/record payment. Existing Server Actions remain the only write layer.
- `/reservations?selected=<id>&workspace=folio` opens a separate folio/account workspace window. `FolioCard` supports a `ledger` variant with debit/credit/running-balance account rows plus expanded ledger columns and bottom totals. It still uses the existing invoice/payment data and `buildFolio(...)`; no new ledger table was added.
- `/reservations?selected=<id>&workspace=article` opens a separate Article / Charge Picker workspace window. It is currently a PMS-style picker surface for accommodation, city tax, food, bar/bank/card payment, refund, and extra services; it intentionally avoids manual ID fields and does not introduce a new module or persistence path beyond the existing payment/invoice actions.
- The right drawer/quick surfaces should remain summary-first; detailed reservation, folio, invoice, and charge work should be routed into workspace windows or existing invoice pages. Desktop workspace modals are large and resizable; mobile remains full-screen via the existing modal behavior.
- Sitemap review for Phase 8.6: only protected PMS reservation/payment UI changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 9 master definitions center notes (2026-06-20)
- Settings now acts as the protected Definitions / Tanımlamalar center for master data only. It includes General Hotel Info, Users/Team, extended Room Types, Board Types / Pansiyon Tipleri, Rate Types / Fiyat Tipleri, Departments / Departmanlar, Revenue Codes / Gelir Kodları, Products / Articles / Ürünler, Agencies / Acenteler, Channels placeholder/master data, and KBS/E-Invoice placeholders.
- Database changes live in `supabase/migrations/202606200006_phase_9_definitions.sql`: all new definition tables are tenant-scoped by `hotel_id`, have RLS member policies, updated_at triggers, and active flags. Existing `room_categories`, `products`, and `reservations` are extended for later pricing/folio/reservation workflows. POS, real channel sync, KBS, and e-invoice integrations were intentionally not built.
- Settings writes remain Server Actions only in `server/actions/settings.ts` with Zod validation in `lib/validations/settings.ts`. Delete actions attempt hard delete first and fall back to deactivation when a record is already referenced.
- Reservation forms can now select board type, rate type, and agency. These are optional master-data links only; commission accounting and a rate engine are not implemented.
- Invoice/Folio product add-charge now reads active Products/Articles and uses linked revenue-code/tax-rate metadata where configured, while still posting through the existing invoice item action path.
- i18n for Phase 9 settings labels exists in DE/TR in `lib/settings-i18n.ts`. Protected settings routes remain excluded from the public sitemap; `app/sitemap.ts` remains unchanged.

## Phase 10.1 check-in/check-out + folio operations foundation (2026-06-20)
- Reservations can now be staged without a room at the database/type level (`reservations.room_id` nullable) and gain `reservation_type` (`overnight`/`day_use`) plus `checked_in_at`/`checked_out_at` timestamps through `202606200010_phase_10_1_folio_ops.sql`. Confirmed/check-in blocking flows still require a room and run the existing availability checks before status changes or assignment.
- `server/actions/reservations.ts` adds `assignReservationRoom(...)`; check-in is blocked with a clear message when no room is assigned, and check-in/check-out set operational timestamps. Check-out continues to respect `settings.auto_dirty_on_checkout !== false` and marks the assigned room dirty.
- A lightweight append-only folio ledger now exists as `folio_entries` with RLS and an update/delete blocking trigger. Writes go through `server/actions/folio.ts` (`postFolioCharge`, `postFolioCorrection`) and are validated by `lib/validations/folio.ts`; corrections (refund/discount/transfer/split) create new rows and never mutate financial history.
- `lib/payments/folio.ts` merges folio entries with existing invoice/payment rows for the account card. Folio row labels were expanded in DE/TR/EN in `lib/payments/i18n.ts`.
- Reservation workspace now exposes PMS toolbar actions for room assignment, check-in/check-out, folio, charge posting, payment, invoice creation, and basic print links. It also contains mobile-friendly folio charge/correction forms and an available-room assignment panel. The selector is intentionally server-action guarded; future work should make the visible room list pre-filtered by date/category before rendering.
- Sitemap review: only protected PMS routes/schema/actions changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 10.2 room plan lite + reservation card + front cash notes (2026-06-20)
- `/calendar` now acts as a Room Plan Lite control center with supported periods 3/7/14/21/31 days, start-date control, refresh, status filtering, forecast toggle, group-by-room-type toggle, show-unassigned toggle, find-available-rooms panel, and a Room Plan menu with legends/settings/special-days/quick-posting/front-cash/report entry points. Mobile can still use 7-day defaults through the existing user-agent fallback.
- Calendar room/category headers now surface category occupancy and base-price context, reservation bars show folio-balance color cues, and the forecast panel calculates occupied rooms, available rooms, arrivals, departures, in-house count, and occupancy percentage per day from loaded tenant-scoped data.
- Unassigned reservations are visible from the Room Plan and can be assigned through the existing `assignReservationRoom` Server Action. Drag/drop persistence is intentionally represented by safe selector assignment until browser drag hardening is completed; drag-create from empty cells remains in `components/front-office/calendar-interactions.tsx`.
- Reservation Card Lite now includes Guests/Pricing/Folio/Other workspace sections with agency/voucher/board/nationality/rate/occupancy fields, guest actions, daily-price foundation rows, manual price/discount/fixed-price UI hooks, and folio operations links. Credit-card guarantees and channel price sync remain TODO only.
- `/front-cash` is a protected Front Cash overview for selected-date cash/card/bank-transfer/online totals, refunds, net total, and transaction details. User/cashier split remains TODO until payments carry a cashier/user id.
- `/reports/folio-operations` is a protected basic folio operations report with date range and posting-type filtering plus charges/payments/refunds/discounts/balance totals. Agency/department/nationality filters are staged in the UI while joined option filtering is finalized.
- Quick posting from the Room Plan links into existing reservation folio/article posting flows and continues to use existing departments, revenue codes, products/articles foundations through the existing folio/invoice/payment Server Actions. Standalone no-reservation direct sale remains TODO until a fiscal-safe cash sale path exists.
- Sitemap review: only protected PMS routes were added or changed (`/front-cash`, `/reports/folio-operations`, `/calendar`, reservation workspace); `app/sitemap.ts` remains unchanged.

## Master PMS system blueprint notes (2026-06-20)
- `docs/PMS_SYSTEM_BLUEPRINT.md` is the canonical integration map for the connected PMS ecosystem. Read it before introducing cross-module behavior; it defines module dependencies, source-of-truth ownership, operational flow, financial flow, mobile/workspace rules, performance rules, and future phases.
- Financial UI surfaces should use shared folio helpers from `lib/payments/folio.ts`; do not add page-local balance calculations. Calendar now uses `buildReservationFolioBalances(...)` instead of its own balance reducer.
- Current source-of-truth rule: Reservation state remains in `reservations`, guest CRM data remains in `guests`, room/housekeeping state remains in `rooms`, invoice snapshots remain in `invoices`/`invoice_items`, payments remain append-only in `payments`, and folio/account balances are calculated from shared folio helpers.
- Sitemap review for this audit: only protected PMS documentation/helpers changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reservation balance/query compatibility fix notes (2026-06-20)
- `buildReservationFolioBalances(...)` in `lib/payments/folio.ts` now mirrors `buildFolio(...)` credit/debit semantics: negative folio entries plus `payment`, `discount`, and `refund` entry types reduce the reservation balance via `paid` instead of increasing `refunds`.
- `/reservations` now falls back to the base reservation select when Phase 9 definition columns (`board_type_id`, `rate_type_id`, `agency_id`) are absent in a target database, and missing definition tables resolve to empty option lists instead of blocking the Reservation Center load.
- Sitemap review: only protected PMS reservation/payment helper behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase fix — simplified reservation workspace tabs (2026-06-20)
- Reservation clicks now open a single URL-driven workspace modal on `/reservations?selected=<id>` with tabs controlled by `tab=info|guest|folio|pricing|invoices|payments|notes|history`; the default tab is `info` (Reservation Info).
- `components/front-office/reservation-detail.tsx` owns the tabbed workspace. Keep folio, pricing, invoices, payments, guest info, notes, and history as mutually exclusive tab content inside this one workspace; do not add separate overlapping folio/article/payment modals or nested drawers.
- The right/summary area inside the workspace is intentionally just a quick summary. Quick actions link to the relevant tab anchors (for example `tab=folio#add-charge` and `tab=payments#payment-form`) rather than opening new windows.
- Mobile behavior depends on the existing full-screen `Modal` plus horizontally scrollable tab bar; preserve the scrollable tabs and single-active-tab rendering when extending the workspace.
- Sitemap review for this phase fix: only protected PMS reservation workspace UI changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Iconography pass notes (2026-06-20)
- `lucide-react` is now a project dependency for operational PMS iconography. Use it sparingly and only where an icon clarifies navigation, search/filter/sort controls, paging, room/guest/contact metadata, or high-frequency front-office actions.
- `components/app-shell.tsx` now uses lucide icons in the protected sidebar/header: `Building2` for the hotel brand, `LayoutDashboard` for Dashboard, `ClipboardList` for Reservation Center, `Calendar` for Calendar, `Home` for Room Rack, `Users` for Guests, operational icons for housekeeping/invoices/payments/settings, and `LogOut` for logout. Keep these icons decorative with `aria-hidden="true"` because the localized labels remain the accessible names.
- `components/front-office/reservations-list.tsx` now uses `Search`, `SlidersHorizontal`, `ArrowUpDown`, `ChevronLeft`, `ChevronRight`, `User`, `Mail`, `Phone`, `DoorOpen`, and `AlertCircle` only in the Reservation Center controls and high-scan guest/room metadata. Continue avoiding icon clutter in dense data cells.
- Sitemap review for this iconography pass: no public/crawlable route was added or changed; only protected PMS UI components and package metadata changed, so `app/sitemap.ts` remains unchanged.

## Elektraweb parity — Phase 1: Front Office Control Panel (2026-06-20)
- New roadmap doc `docs/ELEKTRAWEB_PARITY_PLAN.md` maps the full `Allproject.md` (Elektraweb) feature set to phases; this is the source of truth for parity work. Update its status table per phase.
- Phase 1 upgraded the Reservation Center to mirror Elektraweb's Önbüro Kontrol Paneli §2–§4, with no schema change (all derived from existing fields + `reservations.created_at`).
- `lib/front-office/metrics.ts`: `ReservationFilter` now includes operational tabs (`waiting`, `reservation`, `expected_arrivals`, `arrived_today`, `expected_departures`, `departed_today`, `created_today`, `all_with_cancel`). `all` now means active lifecycle (excludes cancelled/no-show) — spec "Hepsi". New helpers: `isCreatedOn`, `countByFilter`, `buildRepeatCounts`, `reservationAccent` (central colour-coding: VIP=green row, repeat=yellow row by intensity, blacklist=dark name, internal_warning=red name).
- `components/front-office/reservations-list.tsx`: full operational tab bar with live count badges, row/card colour accents, collapsible advanced filter panel (arrival/departure date ranges, in-house-on-date, nationality), and a colour legend. Keep colour logic in `reservationAccent`, not inline.
- i18n: `reservations.filters` gained all operational tab keys; new `reservations.advanced` and `reservations.legend` groups added in DE/EN/TR.
- `app/(app)/reservations/page.tsx` selects `created_at` (with the existing definition-schema fallback) and `toReservationFilter` accepts the new tab keys.
- Sitemap review: only protected PMS UI + a docs file changed; no public/crawlable route added, so `app/sitemap.ts` is unchanged.

## Phase 3 Elektraweb folio & invoicing parity pass (2026-06-20)
- Phase 3 of `docs/ELEKTRAWEB_PARITY_PLAN.md` is now complete. It focused on front-office folio/invoice depth, not on public/SEO pages. All new routes are protected PMS routes and must stay out of `app/sitemap.ts`.
- `reservations.folio_locked` was added by `supabase/migrations/202606200006_folio_lock.sql` and reflected in `types/database.ts` / `lib/front-office/metrics.ts`. Locked folios are read-only in the UI; `server/actions/folio.ts` and `server/actions/payments.ts` reject posting charges/corrections/payments when the reservation folio is locked. Lock/unlock is handled by `lockFolio` / `unlockFolio` in `server/actions/reservations.ts` and revalidates front-office screens.
- Reservation quick actions now include direct "post charge" / "take payment" links to the selected reservation workspace and folio lock/unlock controls. `components/payments/folio-card.tsx` accepts `locked` and hides write actions when locked; `components/front-office/reservation-detail.tsx` shows lock warnings in Folio/Payments tabs.
- Proforma support is implemented without a new table: `app/(app)/reservations/[id]/folio/route.ts` accepts `?type=proforma`, and `lib/payments/folio-pdf.ts` stamps the folio PDF title as PROFORMA. This is a preview/account statement style PDF, not an issued fiscal invoice.
- New protected invoice work queues: `/invoices/bulk-create` lists invoice-less confirmed/checked-in/checked-out reservations and `bulkCreateInvoices` creates draft invoices for selected stays; `/invoices/credit-control` lists non-cancelled invoices with positive open balances. Both are linked from `/invoices` and use existing RLS-aware clients/actions.
- i18n additions for Phase 3 live in `lib/i18n.ts`, `lib/payments/i18n.ts`, and `lib/invoices-i18n.ts`. Keep adding DE/TR parity; `lib/invoices-i18n.ts` still intentionally falls English back to German.
- Sitemap review for this pass: `/invoices/bulk-create` and `/invoices/credit-control` are protected operational PMS routes, so `app/sitemap.ts` remains unchanged.

## Phase 4 group reservation starter pass (2026-06-20)
- Elektraweb parity Phase 4 has started with **group reservations**. New migration `supabase/migrations/202606200020_phase_4_group_reservations.sql` creates `public.reservation_groups` with `hotel_id` tenant scope, `name`, `notes`, timestamps, RLS through `public.is_hotel_member(hotel_id)`, and adds nullable `reservations.group_id` with `on delete set null`.
- New server actions live in `server/actions/reservation-groups.ts`: `createReservationGroup` and `assignReservationGroup`. They derive the current hotel from the authenticated session, validate UUID/name input with zod, verify group membership scope before assignment, revalidate `/reservations/groups`, `/reservations`, `/calendar`, and `/dashboard`, and never trust a client-supplied `hotel_id`.
- New protected route `/reservations/groups` lists group files, creates groups, assigns/removes existing reservations, links back to `?selected=<reservationId>`, and computes a first-pass group folio balance from existing `payments` + `folio_entries` via `buildReservationFolioBalances`. This is an internal PMS route and must stay out of `app/sitemap.ts`.
- Reservation action menus now include a link to `/reservations/groups`. DE/EN/TR dictionary strings were added under `reservationGroups` and `calendarMenu.groupReservations`; continue adding Phase 4 strings to `lib/i18n.ts` rather than hardcoding.
- Phase 4 remains incomplete. Next recommended steps: group folio routing, printable group name list, share-reservation links, periodic reservation creation, and deeper prepayment/deposit flows. Existing `payments` already supports reservation deposits (`type=charge` without `invoice_id`) and should be reused before adding a separate deposit table.
- Sitemap review for this pass: `/reservations/groups` is protected/authenticated PMS functionality, so `app/sitemap.ts` intentionally remains unchanged.

## Phase 4 group name-list continuation (2026-06-20)
- Phase 4 group reservations now includes a printable group name-list route at `/reservations/groups/[id]/name-list`. It is a protected PMS route that loads the active hotel via `requireUser()`/`getCurrentHotel()`, scopes `reservation_groups` and `reservations` by `hotel_id`, and renders primary plus additional reservation guests with room, stay dates, contact, nationality, and document number.
- `/reservations/groups` links each group to its name list. The print button is isolated in `app/(app)/reservations/groups/[id]/name-list/print-button.tsx` as a tiny Client Component; the name-list page remains a Server Component.
- i18n keys for group name-list labels live under `reservationGroups` in `lib/i18n.ts` for DE/EN/TR. Continue adding group/share/reservation strings there instead of hardcoding UI text.
- Sitemap review for this continuation: only protected PMS routes changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.
- Elektraweb parity plan status: Phase 4 still remains in progress. Group reservation basics and name-list printout are done; next Phase 4 work should focus on group folio routing and share-reservation links unless the user specifies a different Phase 4 item.


## Rate engine MVP foundation (2026-06-20)
- A configurable PMS rate foundation now exists with migration `supabase/migrations/202606200030_rate_engine.sql`. It adds tenant-scoped `room_types`, `age_bands`, `rate_plans`, `rate_calendar`, `child_pricing_rules`, `occupancy_pricing_rules`, `promotion_rules`, `tax_rules`, `booking_quotes`, and `booking_quote_nights` with RLS through `public.is_hotel_member(hotel_id)`. Existing `hotels.currency` and `hotels.timezone` remain the property-level source for money/timezone defaults; do not hardcode tax, child age, season/date, or meal-plan behavior in UI code.
- The pure rate engine lives under `lib/rate-engine/`: `date-utils.ts` keeps check-in-inclusive/check-out-exclusive stay-night logic, `guest-utils.ts` classifies children through hotel age bands and validates room capacity, `types.ts` defines audit-friendly quote/rule models, and `calculateQuote.ts` implements the MVP `PER_ROOM` calculation with daily priority rate selection, stop-sell/CTA/CTD/min/max-stay restrictions, extra-adult pricing, child pricing rules, non-stackable best-promo selection, tax/fee calculation, integer cents, and nightly breakdown output. Other pricing models are modeled in types/schema but intentionally throw until implemented.
- `app/api/rates/quote/route.ts` is the authenticated quote endpoint. It verifies hotel membership, fetches tenant-scoped setup rows, calls the pure engine, then snapshots the quote into `booking_quotes` and `booking_quote_nights` so later rate changes do not mutate old quote totals.
- Basic protected rate admin screens live under `/dashboard/rates`, `/dashboard/rates/calendar`, `/dashboard/rates/age-policy`, `/dashboard/rates/rate-plans`, and `/dashboard/rates/child-pricing`. They are intentionally protected PMS routes and must stay out of `app/sitemap.ts`. The main dashboard links to `/dashboard/rates`; no public/crawlable route was added.
- Rate admin writes live in `server/actions/rates.ts` and derive the active hotel from the authenticated session. The age-band action rejects overlapping bands for the same hotel. Calendar writes upsert daily rows by `(hotel_id, room_type_id, rate_plan_id, date, priority)`.
- Demo data is available through the migration helper `public.seed_rate_demo_data(target_hotel_id uuid)`, which seeds a Dorana-style Deluxe/BAR/BB setup, age bands, 30 days of rates, child pricing, VAT-included, and city-tax examples for an existing member hotel. It does not create direct tenant bootstrap rows from app code.
- Unit coverage for the rate engine is in `tests/rate-engine.test.ts`, including 2 adults, free infant, fixed child price, extra adult, varied nightly prices, stop sell, min stay, early bird, best non-stackable promotion, city-tax child exclusion, and checkout-date exclusion.
- Sitemap review for this pass: only protected dashboard/API rate functionality was added; `app/sitemap.ts` intentionally remains unchanged.

## Room occupants + stay-specific guest cards (2026-06-20)
- Room-occupant foundation is now implemented without rebuilding reservations/folios. Migration `supabase/migrations/202606200031_room_occupants_guest_cards.sql` adds `room_stays` (reservation→room/date stay), `stay_guests` (real occupants per room stay with PRIMARY/ACCOMPANYING/CHILD/INFANT/TEEN/SHARER/PAYER roles, EXPECTED/IN_HOUSE/DEPARTED/REMOVED/NO_SHOW statuses, child age, folio window, payer flag), and `guest_cards` (stay-specific legal snapshots). Existing `reservations.room_id`, `reservation_guests`, and folio tables remain for compatibility.
- Backfill in the migration creates one `room_stay` for each existing assigned reservation, one PRIMARY `stay_guest` from `reservations.primary_guest_id`, and ACCOMPANYING stay guests from legacy `reservation_guests`. Future reservation create/update/room assignment/status changes call `ensureDefaultRoomStay(...)` in `server/actions/reservations.ts` to keep the default room stay/primary occupant in sync during the compatibility phase.
- Room detail route `/rooms/[id]` is protected and operational. It loads the current hotel-local room stay, lists all active occupants with role/status/age/guest-card/folio-window display, links to guest profiles and guest cards, and provides add-existing/create-new guest forms plus Set Primary, Mark Arrived, Mark Departed, Assign Folio, Remove (soft REMOVED), Create/Complete/Verify Guest Card actions.
- Guest card route `/reservations/[id]/registration` now exists. It shows guest-card completion totals, primary-card status, stay guest list, editable stay-specific legal snapshot fields, missing required fields, police status, signature/consents, and Complete/Verify workflows. Guest-card snapshots are separate from mutable `guests` profiles; profile updates must not mutate old `guest_cards`.
- New write actions live in `server/actions/room-occupants.ts` and `server/actions/guest-cards.ts`; validation lives in `lib/validations/room-occupants.ts` and `lib/validations/guest-cards.ts`; read/status helpers live in `lib/room-occupants/current-occupants.ts` and `lib/guest-cards/status.ts`. Folio logic is reused: occupants carry `folio_window`, and `folio_entries` gains optional `stay_guest_id` while retaining `target_guest_id`/`target_window`.
- Reservation detail now shows grouped room stays and occupants in the Guest tab, including guest-card completion and folio window summary. Room Rack cards link to `/rooms/[id]` for the full occupant view.
- Sitemap review: `/rooms/[id]` and `/reservations/[id]/registration` are protected PMS routes; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 10.2 occupant-chain integration pass (2026-06-20)
- Reservation Server Actions now keep the transitional occupant chain in sync: create/update/room assignment/status changes ensure the first `room_stays` row exists, keep it aligned with `reservations.room_id` and dates, ensure the primary `stay_guests` occupant, and sync legacy `reservation_guests` into accompanying `stay_guests` where a room stay exists. Check-in also creates a primary guest card snapshot when missing and moves room stays/stay guests into in-house state; check-out moves them to departed while preserving guest cards and folio/payment/invoice history.
- `/room-rack` now prefers `room_stays` + `stay_guests` + `guest_cards` for the current stay/occupant/card summary and falls back to legacy reservation data for older records that have not been fully backfilled.
- `components/ui/icons.tsx` provides local SVG icons used by the app shell, reservation list, and room availability screens so builds do not depend on a missing `lucide-react` install in constrained environments. Keep future icon usage on this local wrapper unless the package installation state is fixed.
- No public/crawlable routes were added; protected PMS route changes only, so `app/sitemap.ts` remains unchanged.

## Translation/i18n terminology polish notes (2026-06-21)
- This pass focused on correcting translation gaps and mixed-language labels on the protected calendar/room-plan surface and shared `lib/i18n.ts` dictionary. The calendar toolbar/status filter, room-plan menu, forecast metrics, unassigned-reservation panel, available-room finder, and room assignment copy now use dictionary strings instead of hardcoded English/German/Turkish blends.
- Terminology cleanup: German navigation uses hotelier-facing terms such as `Zimmerstatus` for room rack and `Etage` for housekeeping; Turkish uses `Oda Durumu`, `Kat Hizmetleri`, `Ön rezervasyon`, `Check-in yapıldı`, `Check-out yapıldı`, `Kullanım dışı`, and `Müsait` consistently where appropriate.
- Keep future translations complete across DE/EN/TR in `lib/i18n.ts`; avoid mixed labels like `German / Turkish` in UI text. Prefer common hotel/PMS terminology per language rather than literal word-for-word translations.
- Sitemap review for this translation pass: only protected PMS UI text changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Performance audit pass notes (2026-06-21)
- Reservation Center clicks now provide immediate optimistic visual feedback: selecting a reservation highlights the row/card and renders a lightweight workspace skeleton while the URL-driven server modal loads. Keep this pattern for high-frequency workspace opens so the user sees feedback inside the 100ms click window even when Supabase/server rendering takes longer.
- `/reservations` no longer fetches heavy hidden-tab data for every selected reservation. The default Info tab skips folio/payment/invoice/room-stay/product queries; Folio loads payments, invoices, folio entries, and products only when `tab=folio`; Invoices loads invoice rows only when `tab=invoices`; Payments loads payment rows only when `tab=payments`; Guest loads room-stay/occupant rows only when `tab=guest`. Preserve this tab-scoped fetch pattern and do not reintroduce global selected-reservation refetches for hidden workspace tabs.
- Route-level loading skeletons were added for `/reservations` and `/calendar` so navigations, tab changes, calendar clicks, and room-plan refreshes have immediate shell feedback while server data resolves.
- Sitemap review for this performance pass: only protected PMS routes/components changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Newdesign shell integration notes (2026-06-21)
- The uploaded `newdesign/Resepsiyon.dc.html` reference has been reflected in the protected PMS shell via `components/app-shell.tsx`: top reception bar, KPI strip, full menu sidebar grouped by operation/front-office/finance-management, persistent light/dark theme toggle (`meinhotel_design_theme`), and compact/comfortable density toggle (`meinhotel_design_density`).
- Global design tokens for this shell live in `app/globals.css` under `--pms-*` variables and support both `html[data-pms-theme="dark"]` and `html[data-pms-theme="light"]`; extend these variables instead of hardcoding duplicate colors.
- `newdesign/**` is excluded from ESLint because it contains generated reference/runtime JavaScript, not application source. Do not import the generated runtime into the Next.js app; port needed patterns into React/Tailwind components.
- Sitemap review for this design pass: only protected PMS shell/navigation styling changed and no public/crawlable routes were added, so `app/sitemap.ts` remains unchanged.

## Newdesign dark-mode parity fix notes (2026-06-21)
- The protected shell now includes the newdesign command palette (`⌘`) and status legend from `Resepsiyon.dc.html` in `components/app-shell.tsx`; keep any future reception-shell interaction ports inside this React shell instead of importing the generated `.dc.html` runtime.
- Dark-mode parity requires both `--pms-*` tokens and the legacy Tailwind/shadcn HSL tokens (`--background`, `--card`, `--muted`, etc.) to be dark under `html[data-pms-theme="dark"]`; this prevents older screens that still use `bg-white`, `bg-card`, `bg-slate-*`, or form defaults from showing white panels inside the new dark design.
- `app/globals.css` contains scoped dark-mode compatibility overrides for common hardcoded legacy classes. Prefer migrating individual screens to `--pms-*`/semantic tokens over adding more one-off white backgrounds.
- Sitemap review for this parity fix: only protected shell/theme styling changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.


## Newdesign data-backed reception screen notes (2026-06-21)
- `/reception` no longer embeds the uploaded generated HTML/runtime. It is now a data-backed protected PMS route: `app/(app)/reception/page.tsx` fetches tenant-scoped rooms and overlapping reservations with the authenticated Supabase client, then renders `components/front-office/reception-screen.tsx`.
- `components/front-office/reception-screen.tsx` ports the `Resepsiyon.dc.html` UX into React using real MeinHotel data: KPI strip, operation filters, timeline/grid/list modes, color modes, right-click reservation/room context menu, detail drawer, search, housekeeping summary, and status/guest/housekeeping color coding.
- Timeline reservation bars intentionally start at `start + 0.5` day and use stay-width calculations so check-in/check-out occupy half cells visually while preserving half-open stay semantics. Keep this behavior when changing reception timeline geometry.
- Do not reintroduce iframe/public generated runtime copies for `/reception`; keep the uploaded `newdesign/Resepsiyon.dc.html` as reference only and port behavior into typed React components that use live tenant data.
- Sitemap review for this data-backed reception pass: `/reception` remains protected/internal and is not added to `app/sitemap.ts`.

## Reception instant-UX/data-flow refinement notes (2026-06-21)
- `AppShell` now receives real KPI counts from `app/(app)/layout.tsx` using hotel-local `today` and `calculateDashboard(...)`; keep shell KPI queries bounded and tenant-scoped.
- Shell navigation uses optimistic active state on mouse down/click plus development-only `performance.mark/measure` for menu click-to-active latency. Preserve instant visual feedback instead of waiting for the route payload.
- `/reception` intentionally omits the duplicated inner search/new-reservation controls from the uploaded design because the protected shell already owns those controls. The shell `+ Yeni Rezervasyon` button dispatches `meinhotel:new-reservation` while on `/reception`, opening the local workspace instead of navigating away.
- Reception right-click and empty-cell click flows open UI immediately: reservation bars open the summary drawer/context menu; empty timeline cells and vacant room cards open the new-reservation workspace with room/check-in/check-out defaults. The form still posts through the existing `createReservation` Server Action and redirects back to `/reception` after save.
- Reception visible reservation grouping/filtering is memoized; hidden heavy workspace tabs are not fetched on `/reception`. Detailed Folio/Invoice/Payments/Pricing workflows remain linked to existing dedicated routes/workspaces.

## Reception modal/power-list/offline notes (2026-06-21)
- `server/actions/reception.ts` provides a redirect-free reception create flow that can create the primary guest from first/last name only, optionally create up to four additional guests by name, and create reservations without a room assignment. Keep this Server Action as the local `/reception` quick-create path.
- Reception KPI cards are internal filters, not route links. Top global search is menu-only; reception has its own reservation search over loaded reservation data.
- The reception new-reservation workspace is a centered desktop modal and mobile full-screen sheet with tabs (`Rezervasyon`, `Misafirler`, `Konaklama`, `Fiyatlandırma`, `Notlar`) and a sticky footer. Do not reintroduce the narrow right-side creation panel.
- Reception list view includes a localStorage-backed column manager and width sliders (`meinhotel_reception_cols`, `meinhotel_reception_col_widths`). Extend this instead of replacing it with a static table.
- Reception offline mode uses browser online/offline events, displays an offline warning, caches the last loaded reception dataset to `localStorage`, and disables save while offline. Queueing writes remains intentionally unimplemented.

## Reception drag/date/modal fix notes (2026-06-21)
- Reception quick-create modal title is `Yeni Rezervasyon`; it accepts `guest_full_name` with comma-aware parsing (`First names, Last name`) in `server/actions/reception.ts` and still supports selected existing guest ids.
- Reception timeline now has start-date controls, custom PMS-styled date popover, 5/10/15/30/45 day periods, zoom controls, empty-cell drag-create, reservation drag-move, and simple edge resize handlers backed by `updateReceptionReservationPlacement(...)` with conflict checks for blocking reservations.
- Manual daily price is accepted in the reception modal and persisted into reservation notes when no rate is selected; it intentionally does not block reservation creation.
- Reception legend/KPI filters stay internal to `/reception`; do not turn them back into navigation links.

## Reception UX cleanup + drag-create pass notes (2026-06-21)
- Reception is now treated strictly as an operational workspace, not a dashboard. The `/reception` body header duplicate (hotel initials/name/date) and body KPI strip were removed; the single global app header remains the source for hotel identity, clock/date/shift affordance, menu search, new reservation, theme/density, command palette, window launcher, and user actions.
- `components/app-shell.tsx` now owns a persistent collapsible sidebar state in `localStorage` under `pms.sidebar` (`expanded` / `collapsed`). Desktop sidebar animates between 240px and 72px with 250ms ease-in-out transitions, keeps active items highlighted, hides labels while preserving icons, and exposes hover tooltips in collapsed mode. Mobile uses an off-canvas drawer with backdrop outside-click close and closes after menu selection. Sidebar state is pure UI state and must not trigger route changes or data refetches.
- `components/front-office/reception-screen.tsx` keeps the receptionist focus on filters, legend, date/zoom/view controls, room rows, timeline, reservation bars, room rack/list modes, and right-side reservation/new-reservation workspaces.
- Empty reception timeline cells support pointer drag-create for mouse and touch: press an empty room/date lane, drag left-to-right or right-to-left across dates, see a translucent snapped selection bar, and release to open the existing New Reservation workspace in-place with room, arrival, departure (`drag end + 1`), and room type context from the selected room. Blocking overlaps (`confirmed` / `checked_in`) tint the live selection with warning color. Existing reservation body drag remains reservation move, and edge controls remain resize-style date changes.
- Sitemap review for this pass: only protected PMS UI changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reception timeline interaction hardening notes (2026-06-21)
- The reception new-reservation modal now keeps hidden fallback `room_id`, `status`, `check_in`, `check_out`, `adults`, and `children` inputs mounted when users switch tabs, so submitting from Misafirler/Konaklama/Fiyatlandırma/Notlar no longer drops required stay fields.
- Reception timeline drag/move/resize logic is centralized in `components/front-office/reception-screen.tsx` around `TimelineDragState` (`drag-to-create`, `move`, `resize-start`, `resize-end`) and dynamic geometry (`cellWidth`, `rowHeight`, `roomColWidth`) derived from the active row/lane. Mousemove and mouseup are handled at `window` level; database writes happen only on mouseup after local conflict checks.
- PMS half-cell geometry is preserved for reservation bars: check-in begins at the middle of the arrival date cell and check-out ends at the middle of the departure date cell. Empty-cell drag-create uses a ghost draft only and does not mutate reservation data or navigate away.
- Move keeps duration fixed while changing both dates and the target room under the pointer; left-edge resize changes only `check_in`; right-edge resize changes only `check_out`; invalid overlaps revert locally and show a toast-style placement message.
- Sitemap review for this hardening pass: only protected reception behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reception timeline advanced PMS interaction notes (2026-06-21)
- Reception reservations now expose a frontend `isLocked` flag derived from `reservations.folio_locked` in `/reception`; locked reservations must not start body move or edge resize. Attempting to drag/resize a locked bar shows the placement toast and leaves state unchanged.
- Timeline drag previews now include dynamic collision warning: drag-to-create and move/resize preview bands use red warning styling when `hasConflict(...)` would reject the drop, and safe target ranges keep the existing accent preview.
- During move drag, the active `currentRoomId` row is lightly highlighted from `dragState`, so vertical room targeting is visible while the reservation duration remains fixed.
- Keep this logic state-driven: original reservation props are not mutated during drag; `placements` is updated only after mouseup validation and a successful `updateReceptionReservationPlacement(...)` call.
- Sitemap review for this advanced PMS interaction pass: only protected reception behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reception timeline QA follow-up notes (2026-06-21)
- Timeline move targeting now resolves the room under the actual mouse coordinates (`clientX`, `clientY`) instead of probing a fixed viewport X position, so horizontal scroll/viewport layout changes do not desync vertical room targeting.
- Mouseup no-op guard: clicking a reservation bar without changing room/date no longer calls `updateReceptionReservationPlacement(...)`; placement saves happen only when room, check-in, or check-out actually changed.
- Sitemap review for this QA pass: no public/crawlable route was added; `app/sitemap.ts` remains unchanged.

## Dashboard/reservation filters and reception date controls QA notes (2026-06-21)
- Reservation Center column persistence now uses `meinhotel_res_hidden_cols_v2`; do not reuse the old `meinhotel_res_cols` key because older builds stored a different visible-column shape there and could hide primary columns after upgrades.
- Reservation operational filters were aligned so `reservation` includes confirmed stays that have not checked out yet (`check_out >= today`) and `expected_departures` uses the same confirmed/checked-in departure semantics as dashboard departure counts.
- Reception timeline long-range controls now include 50-day view, explicit visible range text, month labels in date cells, and `±1 ay` month navigation using date-only UTC helpers. Keep future timeline date controls date-only and sitemap-neutral.
- Sitemap review for this QA pass: only protected PMS screens changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reservation in-house filter QA notes (2026-06-21)
- Front-office `in_house` now follows operational status semantics: any `checked_in` reservation is shown as in-house until staff explicitly changes it to `checked_out`, even on the scheduled checkout date. Occupancy/double-booking still uses half-open date occupancy via `isBlockingOn(...)`.
- Reservation Center top KPI cards are now filter buttons: Total → all, Arrivals → arrivals, Departures → departures, In House → in_house, VIP → VIP quick filter. Keep future KPI cards interactive when they imply a filtered list.
- `tests/front-office.test.ts` covers the in-house filter including a checked-in reservation whose checkout date is today.
- Sitemap review for this QA pass: only protected PMS filtering behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reception overlap blocking QA notes (2026-06-21)
- Reception timeline placement conflicts now use active visible reservation statuses (`inquiry`, `confirmed`, `checked_in`) instead of only availability-blocking statuses, so users cannot drag/create a reception bar on top of another active bar in the same room/date range.
- `server/actions/reception.ts` mirrors the UI guard for both quick create and placement updates via `roomHasReceptionConflict(...)`; same-day checkout/check-in remains allowed through half-open overlap (`check_in < newCheckOut` and `check_out > newCheckIn`).
- This stricter active-bar rule is intentionally scoped to reception workspace interactions and does not change the Phase 3 database double-booking definition for general availability.
- Sitemap review for this QA pass: only protected PMS reception behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Phase 4.11 reservation center visibility and reception timeline date-fit notes (2026-06-21)
- Reservation Center table rows must use valid table markup: keep `<tr>` structural/non-focusable and put the interactive open action inside per-cell buttons. This avoids browser-specific blank row rendering when preset filters such as `checked_in` / `in_house` return exactly one matching reservation.
- Reception timeline date headers now use dynamic minimum day widths. 45/50-day views switch to a compact Casablanca-style header (`month` above `day number`) so the visible date range fits more reliably without repeating oversized weekday/month labels in every cell.
- Sitemap review for this pass: only protected PMS front-office screens/components changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reservation Center table header visual-overlap fix (2026-06-21)
- Reservation Center desktop table headers must not use viewport-offset sticky positioning inside the card. A `sticky top-14` table header created an empty/overlapping visual band where filtered reservation rows appeared hidden under the menu/header even though filtering was correct. Keep this table header in normal table flow unless a future pass introduces a dedicated scroll container with `top-0`.
- Sitemap review for this visual fix: only protected PMS Reservation Center component markup changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Reception calendar responsive geometry fix notes (2026-06-21)
- Reception timeline bars now derive their left/width from the active `dates` array and the measured lane width via `ResizeObserver` + window resize listener in `components/front-office/reception-screen.tsx`; keep future PMS bar geometry mapped to timeline date indexes rather than static pixel math.
- Reception standalone chevrons move the start date by exactly one day; `±1 ay` month buttons remain full-month jumps, and duration buttons continue to drive the exact `dates.length` for 5/10/15/30/45/50-day views.
- The app-shell `meinhotel:new-reservation` top-bar event is handled inside Reception to open the inline new-reservation workspace for the current timeline context instead of navigating away.
- Reservation bars can show compact Casablanca smart badges (payment/note/VIP/group) only when their measured width is large enough; keep badges non-wrapping and truncate-safe.
- Sitemap review for this responsive geometry pass: only protected PMS UI changed; `app/sitemap.ts` remains unchanged.

## Reception unified grid follow-up notes (2026-06-21)
- Reception timeline now uses one shared CSS Grid scroll container for the room column, date headers, and room lanes: `var(--room-col-width)` plus `repeat(days, minmax(var(--cell-width), 1fr))`. Do not split header/body into independent flex widths; that reintroduces 45/50-day sub-pixel drift.
- Reservation geometry is recalculated from the measured shared timeline day area and active `dates` array at the Timeline level, then passed to each bar. Short blocks under 75px hide text/icons and show a compact initials badge with full details in the title tooltip.
- The Reception toolbar has start/end date pickers; changing the end date adjusts the visible day count up to 50 days. The old color-code selector was removed from the toolbar, and the Operation side rail can collapse to save grid space.
- Weekend date columns are lightly tinted in the Reception availability timeline. Sitemap review: only protected Reception UI changed; `app/sitemap.ts` remains unchanged.

## Reception hyper-productivity workspace notes (2026-06-22)
- Reception now has a collapsible `Bekleyen Rezervasyonlar` top tray for unassigned/no-room reservations. Dragging a tray card onto a room/date lane calls the existing `updateReceptionReservationPlacement` action through `savePlacement(...)`; no new write layer was added.
- The Reception search box is also a spotlight search for the timeline: matching bars glow and remain full-opacity while non-matches dim/grayscale in-place. Do not reintroduce timeline filtering by search, because agents need spatial context while spotlighting.
- Reservation right-click uses the custom context menu with quick front-office operations (check-in, checkout, folio/billing, guest note, cancel). Hovering a bar for ~600ms shows a quick-peek popover with balance status, phone, source, and notes.
- Timeline cross-browser guardrails: keep the scroll container isolated, box-border/min-width/min-height safe, sticky header/room cells in the same grid, and reservation bars positioned from the measured shared day width. Sitemap review: only protected Reception UI changed; `app/sitemap.ts` remains unchanged.

## Reception reservation detail density notes (2026-06-22)
- Reception reservation bars now show occupancy as `adults+children` when the bar has enough width, while preserving the short-stay initials fallback for tiny bars.
- Reception quick-peek hover delay is intentionally 2 seconds. The popover uses fetched additional guests plus folio/payment balances to show all guest names, adult/child counts, total open balance, phone, source, and warnings/notes without clicking into the drawer.
- `/reception` now fetches `reservation_guests`, `payments`, and `folio_entries` for visible/front-office context and passes `buildReservationFolioBalances(...)` into the client screen; keep this read-only and RLS-aware.

## Mobile horizontal scroll fix notes (2026-06-23)
- Mobile touch scrolling for protected PMS workspaces now relies on the shared `.pms-touch-scroll` utility in `app/globals.css`, which enables momentum scrolling and permits native pan gestures on nested overflow containers.
- App Shell main content, the Reception/Calendar timeline scroll regions, and the Reservation Center grid wrapper use `.pms-touch-scroll`; keep wide operational grids inside explicit `overflow-x-auto` wrappers with a minimum inner width instead of clipping with `overflow-hidden`, otherwise iOS/Android users cannot swipe horizontally.
- Sitemap review for this mobile usability fix: only protected PMS UI changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Mobile accessibility/front-office corrections (2026-06-23)
- `.pms-touch-scroll` in `app/globals.css` must preserve pinch zoom with `touch-action: pan-x pan-y pinch-zoom`; do not regress to `pan-x pan-y` only on App Shell or wide grid wrappers.
- Dashboard operations now separates today's arrivals/departures into pending vs completed counts (`Bekleyen Giriş`, `Giriş Yapan`, `Bekleyen Çıkış`, `Çıkış Yapan`) instead of combining the states into a single ambiguous panel.
- Dashboard 7-day occupancy bars use the real percentage height instead of normalizing every bar against the highest visible day, so a low-occupancy first day no longer appears visually full.
- Reception reservation grid keeps a narrower mobile minimum width before the desktop width so horizontal scrolling remains usable on phones. Sitemap review: only protected PMS UI changed; `app/sitemap.ts` remains unchanged.

## Global Error Tracking & Settings export notes (2026-06-23)
- Global error telemetry is backed by `public.system_error_logs` in `supabase/migrations/202606230001_system_error_logs.sql`; direct app inserts are intentionally blocked by RLS, while `public.log_system_error(...)` is a `SECURITY DEFINER` RPC used by the app logging endpoint without requiring a service-role key in application code.
- Client-side UI/state/API telemetry helpers live in `lib/system-error-logging.ts`. Use `logSystemError(...)`, `withApiErrorLogging(...)`, or `withStateErrorLogging(...)` for new client Supabase calls or stateful client workflows that need silent reporting.
- `components/system/global-error-boundary.tsx` wraps the protected PMS shell and logs `UI_CRASH` events before showing a dark minimalist reload fallback.
- `app/api/system/error-log/route.ts` is the central zero-refresh logging endpoint. It intentionally returns a non-blocking response even if the log write fails so telemetry never interrupts receptionist workflows.
- Settings now includes `?section=system-health`, rendered by `components/system/error-log-export.tsx`, which previews recent logs and exports the latest 1000 rows as CSV. No public/crawlable route was added; `app/sitemap.ts` remains unchanged.

## Error logging hardening notes (2026-06-23)
- `app/(app)/error.tsx` and `app/global-error.tsx` now report Next.js segment/root render errors to the existing `/api/system/error-log` pipeline via `logSystemError(...)`, including production `digest` references when present. Keep this behavior when editing error boundaries so System Health captures the exact reference shown to users.
- `components/system/global-error-boundary.tsx` also subscribes to browser `error` and `unhandledrejection` events, so runtime script failures and uncaught promise failures are captured even when React does not route them through `componentDidCatch`.
- Sitemap review for this pass: only protected/client error logging behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## System health logging/mobile detail pass (2026-06-23)
- The System Health panel in settings now uses a horizontally scrollable/touch-friendly error table (`overflow-x-auto` with momentum scrolling) and includes the stack/details column inline instead of truncating the useful message context.
- Global UI error capture now listens in capture phase so resource load failures (script/image/link failures) are logged as `RESOURCE_LOAD_ERROR` in addition to render/runtime/unhandled-promise failures.
- Reservation creation/update validation and availability failures are logged through `SERVER_ACTION_ERROR` before redirecting back with the user-facing error. This includes blocked reservation attempts such as invalid dates, inactive/out-of-order/not-inspected rooms, overlapping stays, and validation failures, so failed reservation attempts appear in System Health even when no reservation row is created.
- Sitemap review for this pass: only protected settings/system-health and server-action behavior changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## System health navigation-context logging notes (2026-06-23)
- System Health logs now capture navigation context in addition to error details: `page_url`, `route_path`, `menu_context`, and `user_agent` are stored on `public.system_error_logs` via `supabase/migrations/202606230002_system_error_logs_context.sql` and exported from the settings System Health CSV.
- Client telemetry in `lib/system-error-logging.ts` automatically derives the current URL/path and maps protected PMS paths to menu labels with `inferMenuContext(...)`; extend that map whenever a new protected navigation item is added.
- `/api/system/error-log` also falls back to the request `referer` and `user-agent` headers so render/runtime errors still identify the link/menu as far as the browser provides it.
- Sitemap review for this pass: only protected settings/system-health telemetry changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Mobile App Shell header fit notes (2026-06-23)
- `components/app-shell.tsx` keeps the protected PMS header itself `overflow-visible`; only the right-side action cluster is touch-scrollable on narrow screens so dropdowns are not clipped and the hamburger stays accessible.
- Mobile header spacing is intentionally tighter than desktop and hides the long localized date until `sm`; keep hotel name `min-w-0`/truncated and avoid adding always-visible wide controls to the mobile header.
- Sitemap review for this pass: only protected App Shell UI changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.

## Header overflow/accessibility fix notes (2026-06-23)
- `components/app-shell.tsx` keeps the shell `<header>` overflow-visible; only the compact action cluster scrolls horizontally so mobile/tablet header popovers such as `WindowLauncher` are not vertically clipped, and the hamburger/sidebar controls remain outside the scroll area.
- The hotel identity block uses `min-w-0` with bounded max widths so short hotel names do not reserve unnecessary mobile header space while long names still truncate.
- Sitemap review for this pass: only the protected app shell changed; no public/crawlable route was added, so `app/sitemap.ts` remains unchanged.
