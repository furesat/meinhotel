# MeinHotel PMS MVP · Demo-ready PMS Core

![MeinHotel](public/brand/01-wordmark-primary-navy.svg)

Brand assets and usage: [brand guidelines](docs/brand-identity.md).

MeinHotel is a small multi-tenant hotel PMS MVP for demonstrating a realistic daily front-office workflow. It is built for a controlled demo or product validation environment, not as a finished enterprise PMS.

Stack: Next.js App Router, TypeScript, Tailwind CSS, Supabase Auth/Postgres/RLS, Netlify.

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

4. Run the SQL migrations in Supabase SQL Editor or via Supabase CLI:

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

## Netlify deployment at app.fures.tech

MeinHotel remains a dedicated Next.js app. Keep it separate from the Fures marketing
site, which has its own repository, routes, and Netlify project. Do not point the
marketing site's publish directory at this project, and do not replace it with a
static export: authenticated SSR, Server Actions, middleware, and API routes are
required.

1. Connect `furesat/meinhotel` (`main`) to a **new dedicated Netlify site**.
   `netlify.toml` sets `npm run build`, `.next` and PINS the Next.js runtime
   (`@netlify/plugin-nextjs`). The pin is not optional: a deploy without the
   runtime publishes `.next` as plain static files and every route answers
   "Page not found" (no server, no middleware, no Server Actions).
   Do not add a `/* /index.html 200` SPA redirect.
2. In that dedicated site's environment, set:
   - `NEXT_PUBLIC_SUPABASE_URL` to the URL of the **existing** MeinHotel project.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` to its **publishable / legacy anon** key
     (the code currently expects the legacy `ANON_KEY` variable name).
   - `SUPABASE_SERVICE_ROLE_KEY` to the project's service-role key. This one is
     **server only**: the public hotel websites and the booking engine read
     through it. Without it those routes cannot load a tenant. Never expose it
     as a `NEXT_PUBLIC_` variable and never put it in the repository.
   - `NEXT_PUBLIC_SITE_URL=https://app.fures.tech`
   - `NEXT_PUBLIC_APP_HOST=app.fures.tech`
   - `NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN=fures.tech` once tenant websites should
     answer on `<slug>.fures.tech`. The protected PMS stays protected: `app.`,
     `www.`, `api.`, `admin.` and the other labels in
     `RESERVED_SUBDOMAIN_LABELS` can never resolve as a hotel, so
     `app.fures.tech` is the PMS even when this variable is unset.
   Do not copy any Vercel secret into a public variable.
3. Add `app.fures.tech` in **that MeinHotel Netlify site's** Domain management —
   plus the wildcard `*.fures.tech` when hotel websites should be reachable at
   `<slug>.fures.tech` (one deploy serves all of them; a hotel's own domain is
   added as a domain alias plus a verified `website_domains` row).
   Use the exact CNAME target provided by Netlify for that site in your domain's
   actual DNS provider. Do not repoint the apex `fures.tech` or the Fures
   marketing website. Wait for Netlify's HTTPS certificate to become active.
4. In the **existing** Supabase project's Auth URL configuration, make
   `https://app.fures.tech` the Site URL only after the new site is ready.
   Keep `https://meinhotel.vercel.app/**` as an allowed redirect while the old
   Vercel deployment remains in use; allow the exact
   `https://app.fures.tech/auth/confirm` callback for email sign-ups.
   Ensure the email-confirmation template uses the configured redirect and
   existing `/auth/confirm` route, then test sign-up and existing login.
   A new Supabase project, schema reset, seed data, or changed RLS is **not**
   required to point another host to the same existing database.
5. After DNS and env configuration, deploy and test logged-out redirect,
   email sign-up/confirmation, login, hotel isolation, reception, bookings,
   front-office mutations and PDF download on the new hostname.
   Only then switch portfolio links and decide whether to keep or redirect
   the Vercel hostname.

Local / CI verification: `npm run typecheck && npm run lint && npm test && npm run build`.
A successful Next.js build or passing unit tests are **not** proof of a
successful Netlify deploy, DNS, TLS, Supabase Auth redirect or tenant end-to-end
workflow; each needs a live check.
## Real PMS demonstration account

`/demo` signs visitors in to the **actual** protected MeinHotel application,
not a duplicate mock interface. The dedicated Supabase demo Auth user has one
membership in a **separate fictional hotel**. Visitors enter that user's own
Supabase Auth password on the form. After successful normal authentication,
the server verifies the account identity and sole hotel membership before
redirecting to the existing `/dashboard`.

The dedicated demo account is `demo@fures.tech` and its seeded hotel is
`Alpin Panorama Grand Resort | DEMO`. The sample tenant contains fictional
rooms, prices, guests and reservations. Never use an owner's or a real
customer's account for demonstrations; never import real guest data into
the shared sample hotel.

Required **server-only** Netlify environment variables:

- `DEMO_USER_EMAIL=demo@fures.tech`
- `DEMO_HOTEL_ID`: the UUID of the separate fictional sample hotel.

No `DEMO_USER_PASSWORD` or additional `DEMO_ACCESS_CODE` environment variable
is required. Do **not** put the demo password in source code, public variables
or this README. The owner may share the demo account's own Supabase password
with prospective hotel customers. This password cannot grant access to the
owner's separate hotel, which has separate Supabase Auth credentials and RLS.

A visitor to this shared demo tenant may edit its *fictional* bookings,
room settings and other demo data and other demo visitors may see the changes.
Clean/reset sample data before important demonstrations. This demo is not
read-only. Billing fields and fiscalization must remain explicitly fictional;
the seed intentionally supplies no actual VAT ID, bank account or legal
business identity. No real PMS route or RLS rule is bypassed.
