# Hotel PMS MVP · Front Office Core

A small multi-tenant hotel PMS focused on the daily front-office workflow.

Stack: Next.js App Router, TypeScript, Tailwind CSS, Supabase Auth/Postgres/RLS, Vercel.

## What is included

- Email/password auth via Supabase, protected app shell, hotel onboarding
- Multi-tenant model with RLS on every tenant table (`is_hotel_member`)
- Room categories, rooms (with housekeeping status), guest registry + search
- Reservations: create/edit, status workflow (inquiry → confirmed → checked-in → checked-out, plus cancel/no-show), additional guests
- Double-booking protection via a Postgres exclusion constraint (`btree_gist`) plus an app-side availability pre-check
- Calendar / room plan (7/14/30-day) with create-from-cell, reservation drawer, and interval lane-packing
- Room Rack and a Housekeeping board (status updates, departures/stayovers)
- Dashboard front-office metrics computed in the hotel timezone
- Error/loading/not-found boundaries; confirm dialogs on destructive deletes
- App language switcher (DE/EN/TR) for navigation chrome; internal enums stay English

## What is intentionally not included (future phases)

Invoices, payments, fiscalization, Meldeschein/guest registration, rates/pricing, channel manager, public booking engine, online check-in, night audit, and a multi-hotel switcher / staff-invite UI.

## Setup

1. Install packages:

```bash
npm install
```

2. Create a Supabase project in the EU region.

3. Copy env example:

```bash
cp .env.local.example .env.local
```

Fill:

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_PROJECT_ID=
```

Use only the anon key in the app. Never use the service-role key in user-facing code paths.

4. Run the SQL migration in Supabase SQL Editor or via Supabase CLI:

```bash
supabase db push
```

5. Start locally:

```bash
npm run dev
```

6. Generate DB types after the migration:

```bash
npm run supabase:types
```

This overwrites `types/database.ts` with generated Supabase types.

## Auth note

Supabase email confirmation can be enabled or disabled in Supabase Auth settings. If confirmation is enabled, configure the email redirect URL to `/auth/confirm`; the included route verifies the OTP token and redirects back into the app.

## Vercel deploy

Add these environment variables in Vercel:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Then deploy normally.
