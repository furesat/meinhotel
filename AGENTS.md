# AGENTS.md — MeinHotel Project Guide

## Project overview
MeinHotel is a Phase 1 multi-tenant hotel PMS MVP built with Next.js App Router, TypeScript, Tailwind CSS, and Supabase Auth/Postgres/RLS. It currently provides authentication, a protected app shell, hotel onboarding, tenant membership foundations, and placeholder pages for calendar, reservations, rooms, guests, housekeeping, and settings.

## Important conventions
- Keep TypeScript strict and fix build/type errors before handoff.
- Global styles live in `app/globals.css` and are imported from `app/layout.tsx`.
- Supabase browser/server/middleware clients live under `lib/supabase/`.
- Server actions live under `server/actions/`.
- Shared UI primitives live under `components/ui/`.
- App routes use route groups: `(auth)` for auth pages and `(app)` for protected PMS pages.
- Do not put `try/catch` blocks around imports.


## Security and tenant-creation notes
- Keep RLS enabled on tenant tables. Do not use the Supabase service role key from application code.
- Hotel onboarding must call `public.create_hotel_with_owner(...)` via `server/actions/hotel.ts`; do not split hotel and owner membership creation into separate client/server inserts.
- The RPC is `SECURITY DEFINER`, uses `auth.uid()`, validates database-level invariants, and atomically inserts `hotels` plus the owner `hotel_members` row.
- Application code should still validate form input with `lib/validations/hotel.ts` before calling the RPC.

## Deployment notes
- Vercel build command is `npm run build`.
- Next.js is pinned to `15.5.7` to satisfy the current Vercel CVE-2025-66478 deployment gate.
- Required production environment variables:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Optional SEO canonical base URL:
  - `NEXT_PUBLIC_SITE_URL`

## SEO and discoverability checklist
- Keep `app/sitemap.ts` updated whenever a new public, crawlable route is added.
- Keep `app/robots.ts` pointing to the active sitemap.
- Prefer descriptive `metadata` per public page when pages become content-heavy.
- Do not include protected/authenticated app routes in the public sitemap; crawlers should only see public, crawlable URLs.

## Testing checklist
Run before committing:
- `npm run build`
- `npm run lint`
- `npm run typecheck`

## Notes for future AI agents
- The previous deployment failure was caused by TypeScript not having committed CSS side-effect import declarations / Next environment typings for `app/globals.css`, plus TypeScript config drift around deprecated `baseUrl`.
- `global.d.ts` declares `*.css` modules so TypeScript side-effect import checks accept the global stylesheet.
- `next-env.d.ts` is intentionally committed for Next.js type references.
- `.gitignore` excludes generated artifacts such as `.next/`, `node_modules/`, and `*.tsbuildinfo`.
