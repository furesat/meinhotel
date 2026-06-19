# Hotel PMS MVP · Phase 1 Foundation

Clean starter foundation for a small multi-tenant hotel PMS.

Stack: Next.js App Router, TypeScript, Tailwind CSS, Supabase Auth/Postgres/RLS, Vercel.

## What is included

- Email/password auth via Supabase
- Protected app shell
- Hotel setup flow
- Multi-tenant base tables: `hotels`, `hotel_members`
- RLS pattern for tenant isolation
- Billing master data fields on `hotels`
- Placeholder pages for later phases

## What is intentionally not included

Rooms, guests, reservations, calendar logic, housekeeping workflow, invoices, payments, Meldeschein, channel manager, online check-in.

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
