# AGENTS.md — MeinHotel Project Guide

## Project overview
MeinHotel is a Phase 1 multi-tenant hotel PMS MVP built with Next.js App Router, TypeScript, Tailwind CSS, and Supabase Auth/Postgres/RLS. The product currently contains authentication, a protected PMS app shell, hotel onboarding, tenant membership foundations, and placeholder pages for dashboard, calendar, reservations, rooms, guests, housekeeping, and settings.

## Current architecture map
- `app/` contains the Next.js App Router entry points.
  - `app/page.tsx` is the public landing redirect/entry page.
  - `app/(auth)/` contains public authentication UI.
  - `app/(app)/` contains protected PMS routes and must stay behind auth checks in its layout.
  - `app/auth/confirm/route.ts` handles Supabase auth confirmation callbacks.
  - `app/sitemap.ts` and `app/robots.ts` define public crawl/discovery metadata.
- `components/` contains shared React UI and app-level composition.
  - `components/ui/` is for reusable primitives.
  - `components/create-hotel-form.tsx` submits to the server action for tenant bootstrap.
- `lib/` contains framework-agnostic helpers, auth helpers, validation, dates, and Supabase clients.
  - Supabase browser/server/middleware clients live under `lib/supabase/`.
  - Validation for hotel onboarding lives in `lib/validations/hotel.ts`.
- `server/actions/` contains server actions only. Keep tenant bootstrap in `server/actions/hotel.ts`.
- `supabase/migrations/` contains database schema, RLS policies, and RPC definitions.
- `types/database.ts` is the committed Supabase database type map used by typed clients.
- `types/domain.ts` contains shared domain-facing TypeScript types.

## Important conventions
- Keep TypeScript strict and fix build/type errors before handoff.
- Global styles live in `app/globals.css` and are imported from `app/layout.tsx`.
- Shared UI primitives live under `components/ui/`.
- App routes use route groups: `(auth)` for auth pages and `(app)` for protected PMS pages.
- Do not put `try/catch` blocks around imports.
- Do not add product features unless explicitly requested; this repository is still Phase 1 foundation work.
- Prefer small, focused changes that preserve the current MVP scope.

## Security and tenant-creation rules
- Keep RLS enabled on tenant tables.
- Never use the Supabase service role key from application code.
- Do not allow direct client inserts for tenant bootstrap.
- Hotel onboarding must call `public.create_hotel_with_owner(...)` via `server/actions/hotel.ts`; do not split hotel and owner membership creation into separate client/server inserts.
- The `public.create_hotel_with_owner(...)` RPC must remain `SECURITY DEFINER`, must set `search_path` explicitly, must use `auth.uid()` inside the function, and must return the created hotel UUID.
- The RPC validates database-level invariants and atomically inserts `hotels` plus the owner `hotel_members` row.
- Application code must validate form input with `lib/validations/hotel.ts` before calling the RPC.
- `types/database.ts` intentionally marks direct `Insert` types for `hotels` and `hotel_members` as `never` to discourage application-level direct bootstrap inserts.
- Read access to tenant data should go through RLS-aware authenticated Supabase clients using the anon key and user session.

## Database/RLS notes
- `public.hotels` stores hotel tenant records.
- `public.hotel_members` links Supabase auth users to hotels and currently supports `owner` and `staff` roles.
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
- The previous deployment failure was caused by TypeScript not having committed CSS side-effect import declarations / Next environment typings for `app/globals.css`, plus TypeScript config drift around deprecated `baseUrl`.
- `global.d.ts` declares `*.css` modules so TypeScript side-effect import checks accept the global stylesheet.
- `next-env.d.ts` is intentionally committed for Next.js type references.
- `.gitignore` excludes generated artifacts such as `.next/`, `node_modules/`, and `*.tsbuildinfo`.
