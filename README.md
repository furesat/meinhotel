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

## Vercel deploy

Add these environment variables in Vercel:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SITE_URL` (optional but recommended for canonical sitemap URLs)

Then deploy normally.

## Netlify deployment at app.fures.tech

MeinHotel remains a dedicated Next.js app. Keep it separate from the Fures marketing
site, which has its own repository, routes, and Netlify project. Do not point the
marketing site's publish directory at this project, and do not replace it with a
static export: authenticated SSR, Server Actions, middleware, and API routes are
required.

1. Connect `furesat/meinhotel` (`main`) to a **new dedicated Netlify site**.
   `netlify.toml` sets `npm run build` and `.next` for the OpenNext runtime.
   Do not add a `/* /index.html 200` SPA redirect.
2. In that dedicated site's environment, set:
   - `NEXT_PUBLIC_SUPABASE_URL` to the URL of the **existing** MeinHotel project.
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` to its **publishable / legacy anon** key
     (the code currently expects the legacy `ANON_KEY` variable name).
   - `NEXT_PUBLIC_SITE_URL=https://app.fures.tech`
   - `NEXT_PUBLIC_APP_HOST=app.fures.tech`
   - When configuring tenant-specific hotel sites, preserve the existing
     `NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN` rather than replacing it with
     `fures.tech`: the new `app` hostname is the protected PMS, not a hotel.
   Do not copy any Vercel secret or service-role key to a public variable.
3. Add `app.fures.tech` in **that MeinHotel Netlify site's** Domain management.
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

`/demo` is an entry into the **actual** authenticated MeinHotel application:
a visitor enters an access code; a server-side action signs in a dedicated
Supabase Auth user with the **same** PMS application and the usual RLS checks.
After sign-in, the visitor is redirected to `/dashboard` and can navigate
the real reception, reservation, housekeeping, pricing and other modules.

Do not use any owner's or real customer's login for the demo. Provision one
new user through the supported Supabase Auth Users dashboard / Admin API.
Sign in with this account and create a separate sample hotel through the normal
`create_hotel_with_owner` onboarding flow; seed only fictional hotel, room,
guest and booking details. The demo user should belong to exactly **one**
hotel. Do not add real users or import real customer data into that tenant.

Set these **server-only**, non-`NEXT_PUBLIC_` hosting environment variables
for the dedicated MeinHotel site, then redeploy:

- `DEMO_USER_EMAIL`: address of the dedicated Supabase demo Auth user.
- `DEMO_USER_PASSWORD`: the dedicated user's private Auth password.
- `DEMO_HOTEL_ID`: UUID of the *separate sample hotel*, never a real hotel.
- `DEMO_ACCESS_CODE`: code shared with companies to unlock the real demo.

The demo password and access code are never included in repository code or
client-side markup. The server-side action checks the demo user's identity and
exactly-one membership against `DEMO_HOTEL_ID` before redirecting. If the
account is not provisioned or any setting is missing, the demo page fails
closed with a setup notice; it never falls back to a real customer's account.

Visitors share the same demo hotel and may change or delete fictional records;
those changes may be visible to other visitors. Keep the access code private
to intended recipients and plan a demo-data reset before wider public sharing.
This is not a read-only tenant. No real PMS route, permissions, invoice/payment
rules or RLS policy is bypassed; no service-role key is required.
