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

## Deployment notes
- Vercel build command is `npm run build`.
- Required production environment variables:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Optional SEO canonical base URL:
  - `NEXT_PUBLIC_SITE_URL`

## SEO and discoverability checklist
- Keep `app/sitemap.ts` updated whenever a new route is added.
- Keep `app/robots.ts` pointing to the active sitemap.
- Prefer descriptive `metadata` per public page when pages become content-heavy.
- Protected app pages may remain in the sitemap for now because this MVP deploy target is primarily an application shell; revisit indexing policy when public marketing pages are added.

## Testing checklist
Run before committing:
- `npm run build`
- `npm run lint`
- `npm run typecheck`

## Notes for future AI agents
- The previous deployment failure was caused by TypeScript not having committed CSS side-effect import declarations / Next environment typings for `app/globals.css`.
- `global.d.ts` declares `*.css` modules so TypeScript 6 side-effect import checks accept the global stylesheet.
- `next-env.d.ts` is intentionally committed for Next.js type references.
- `.gitignore` excludes generated artifacts such as `.next/`, `node_modules/`, and `*.tsbuildinfo`.
