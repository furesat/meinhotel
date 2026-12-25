# MAP
entry:    `app/page.tsx` redirects to `/dashboard`; `app/layout.tsx` root metadata/html shell; `middleware.ts` Supabase session middleware
routes:   `app/(auth)/` public auth; `app/auth/confirm/` auth callback; `app/(app)/` protected PMS routes — FRAGILE; `app/api/` app API routes; `app/sitemap.ts`; `app/robots.ts`
public-demo: `app/demo/page.tsx` publicly shows an access-code form, `server/actions/demo.ts` authenticates a dedicated, single-tenant demo user with the real Supabase SSR session and redirects to the unchanged protected `/dashboard`. `middleware.ts` permits only the exact `/demo` entry without session; all PMS routes stay authenticated. `app/(auth)/login/page.tsx` links to it. Requires DEMO_USER_EMAIL and DEMO_HOTEL_ID server configuration; the visitor enters the dedicated demo Supabase Auth password. No additional Netlify demo password is needed.
auth:     `app/(app)/layout.tsx`; `lib/auth.ts`; `lib/supabase/`; `server/actions/auth.ts`; `middleware.ts` — FRAGILE
db:       `supabase/migrations/`; `supabase/config.toml`; `types/database.ts`; `types/domain.ts` — FRAGILE
logic:    `server/actions/` write layer — FRAGILE; `lib/front-office/`; `lib/rate-engine/`; `lib/payments/`; `lib/pos/`; `lib/invoices/`; `lib/housekeeping/`; `lib/room-occupants/`; `lib/reports/` — FRAGILE
config:   `package.json`; `next.config.ts`; `tsconfig.json`; `eslint.config.mjs`; `tailwind.config.ts`; `postcss.config.mjs`
ui:       `components/`; `components/ui/`; `app/globals.css`; `components/windows/`
i18n:     `lib/i18n.ts`; `lib/*-i18n.ts`; domain dictionaries/helpers — FRAGILE
pdf:      `lib/pdf/`; `lib/invoices/pdf.ts`; `lib/payments/folio-pdf.ts`; PDF route handlers under `app/(app)/` — FRAGILE
tests:    `tests/*.test.ts`
docs:     `README.md`; `docs/`; `PMS-MVP-Architektur-Plan.md`; `Allproject.md`; `AGENTS.md`; `.ai/CONTINUATION.md`; `.ai/MAP.md`
assets:   `newdesign/` reference assets excluded from ESLint

frontdesk: `app/(app)/reception/page.tsx` composes `reception-desk.tsx` (daily queue / planner), `desk-account.tsx` (session-scoped authoritative account), `desk-dialog.tsx` (native modal); `lib/front-office/desk.ts` / `desk-i18n.ts`; `components/payments/quick-collect-form.tsx` production action adapter in `quick-collect.tsx`. Audit: `docs/front-office-ux-audit.md`.

- Reception product posting: `components/front-office/desk-product-charge.tsx` (server-action adapter), `desk-product-charge-form.tsx` (confirmed/retry intent UI); shared transaction implementation in `server/actions/folio.ts`.

- Reception completion: `server/actions/desk-search.ts` + `lib/front-office/use-desk-search.ts`; read models in `202609070001_reception_read_models.sql`; `lib/front-office/account-snapshot.ts`; `components/front-office/desk-invoice-review.tsx` and `invoice-review-guard.tsx` reuse invoice actions.

- Demo hotel photographs: `public/images/alpin-panorama/`; data seed `scripts/sql/alpin-panorama-generated-images.sql`; prompts and slot mapping `docs/alpin-panorama-image-prompts.json`. Uses existing website_media and website_stories; no new routes or schema.

- Account and first setup: `app/(auth)/register`, `app/(auth)/login/forgot`, `app/(auth)/account/password`, `app/(app)/account`; `lib/account/`, `server/account/links.ts`; `lib/onboarding/`, `components/onboarding/setup-checklist.tsx`, `lib/defaults/`.

- Legal and privacy: `app/datenschutz/page.tsx`, `app/site/[tenant]/[locale]/legal/page.tsx`, `app/(app)/guests/[id]/export/route.ts`, `lib/guests/privacy-*.ts`, `docs/legal/`, `docs/go-live.md`.

- Shared output helpers: `lib/dates/format.ts`, `components/i18n/hotel-date.tsx`, `lib/messages/action-messages.ts`, `lib/supabase/fetch-all.ts`, `lib/geo/countries.ts` + `components/geo/country-select.tsx`.

- Reservation price on save: `server/reservation-pricing/price-stay.ts`, `commercial-data.ts`; online bookings: `supabase/migrations/20261224150000_website_booking_price.sql`.
