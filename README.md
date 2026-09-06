# MeinHotel PMS MVP · Demo-ready PMS Core

MeinHotel is a small multi-tenant hotel PMS MVP for demonstrating a realistic daily front-office workflow. It is built for a controlled demo or product validation environment, not as a finished enterprise PMS.

Stack: Next.js App Router, TypeScript, Tailwind CSS, Supabase Auth/Postgres/RLS, Vercel.

## Current product state

Included today:

- Supabase email/password auth, protected app shell, hotel onboarding, and tenant isolation with RLS (`is_hotel_member`).
- Room categories, rooms, room availability, room-type availability, Room Rack, and housekeeping status updates.
- Guest registry, guest search, primary/additional room occupants, and guest-card / registration-card flows.
- Reservations with create/edit, optional room assignment, availability checks, status workflow, groups, name lists, folio links, and room-stay / stay-guest synchronization.
- Dashboard, reception view, calendar / room plan, arrivals/departures, and front-office operational metrics.
- Folio charges, invoices, bulk invoice creation, credit-control view, payments, receipts, front-cash, POS checks, and revenue / folio-operation reports.
- Rate-management screens for rate plans, rate calendar, child pricing, and age policy.
- Error/loading/not-found boundaries, confirmation patterns for destructive actions, and a DE/EN/TR language switcher for the app shell and selected domain UI.

## Important limitations

This repository is still an MVP. Keep demos honest:

- Fiscalization is represented by a null provider unless a certified provider is configured outside this MVP.
- No public booking engine, channel manager, online check-in, night audit, advanced staff invitation UI, or enterprise multi-property operations are included.
- Some screens are intentionally compact demo workflows and are not a replacement for a full production hotel operating procedure.
- Supabase policies and migrations are part of the product safety model; do not bypass Auth/RLS or introduce service-role keys in app code.

## Demo workflow

Use `docs/DEMO_SETUP.md` to prepare a clean demo environment, then `docs/DEMO_FLOW.md` for the recommended operational demo path: create hotel → configure room categories/rooms → create reservation → assign room → check in → complete guest card → post folio charge → record payment → check out → verify dashboard, room rack, and housekeeping state.

## Setup

1. Install packages:

```bash
npm install
```

2. Create a Supabase project in the EU region.

3. Create `.env.local` with safe project values:

```bash
NEXT_PUBLIC_SUPABASE_URL="https://your-project.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="your-anon-key"
SUPABASE_PROJECT_ID="your-supabase-project-ref"
NEXT_PUBLIC_SITE_URL="https://your-production-domain.example"
```

Use only the anon key in the app. Never use the service-role key in user-facing code paths.

4. For a new development database, link the Supabase CLI and apply migrations:

```bash
supabase db push
```

5. Start locally:

```bash
npm run dev
```

6. Generate DB types after migrations when Supabase CLI/project access is available:

```bash
npm run supabase:types
```

This overwrites `types/database.ts` with generated Supabase types.

## Available scripts

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run typecheck
npm test
npm run supabase:types
```

## Auth note

Supabase email confirmation can be enabled or disabled in Supabase Auth settings. If confirmation is enabled, configure the email redirect URL to `/auth/confirm`; the included route verifies the OTP token and redirects back into the app.

## SEO and sitemap note

MeinHotel is currently a protected PMS application, not a public marketing site. `app/sitemap.ts` includes only `/login`; protected PMS routes must not be added to the sitemap.

## Vercel deploy

Add these environment variables in Vercel:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SITE_URL` (optional but recommended for canonical sitemap URLs)

Production releases run automatically from `main` through GitHub Actions:
PostgreSQL regression tests → production build → pending SQL migrations → Vercel deployment.
The release stops on any failure. Direct Vercel Git deployments from `main` are disabled
to prevent the application going live before its database changes.

Complete the one-time [production release setup](docs/automatic-production-release.md)
before merging the automation change. PR previews continue normally and never migrate production.
