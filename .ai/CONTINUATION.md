# AI Continuation State

## Last Completed Phase

Common AI collaboration protocol integration. `AGENTS.md` was rewritten into a structured, project-specific operating guide, and this `.ai/CONTINUATION.md` file was created to preserve handoff state for future agents.

## Current Project Status

The repository is a Next.js App Router + TypeScript + Tailwind CSS + Supabase Auth/Postgres/RLS hotel PMS MVP. It currently includes protected PMS workflows for dashboard, reception, calendar/room plan, reservations, group reservations, room rack, rooms, guests, housekeeping, settings, rates, invoices, payments, front cash, POS, reports, and several app API routes. Most app routes are protected and should remain excluded from the public sitemap.

The current documentation pass changed only handoff/protocol files. No runtime code, database migration, route, or public SEO page was changed.

## Next Phase

Recommended next phase: add a safe `.env.local.example` file because `README.md` instructs developers to copy it, but no such file was found during the 2026-06-27 repo inspection. Use placeholders only; do not include real secrets.

## Remaining Phases

1. Add or verify `.env.local.example` with safe placeholders for `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_PROJECT_ID`, and optional `NEXT_PUBLIC_SITE_URL`.
2. Consider improving public metadata/Open Graph/Twitter/structured-data only if new public marketing pages are introduced.
3. Continue feature work only after reading `AGENTS.md`, this continuation file, latest commit history, and relevant source files.

## Important Files

Read these first for most future tasks:

- `AGENTS.md`
- `.ai/CONTINUATION.md`
- `README.md`
- `package.json`
- `app/layout.tsx`
- `app/(app)/layout.tsx`
- `app/sitemap.ts`
- `app/robots.ts`
- `lib/i18n.ts`
- `lib/supabase/server.ts`
- `server/actions/`
- `supabase/README.md`
- `supabase/migrations/`
- `types/database.ts`
- `types/domain.ts`

## Commands Verified

Verification for the documentation pass:

- `npm run lint` passed (npm emitted an `Unknown env config "http-proxy"` warning).
- `npm run typecheck` passed (npm emitted an `Unknown env config "http-proxy"` warning).
- `npm test` passed with 94 passing tests (npm emitted an `Unknown env config "http-proxy"` warning).
- `npm run build` passed with existing warnings about Supabase Edge Runtime `process.version` usage and webpack cache large-string serialization.

## Known Risks

- `README.md` references `.env.local.example`, but the file was not found during this pass.
- Root metadata is generic and phase-oriented; this is acceptable for a protected PMS app, but it is weak for a public marketing website.
- No Open Graph/Twitter/structured-data system was found.
- Most routes are protected PMS routes and must not be added to the sitemap.
- Historical project notes may describe earlier phases; prefer current source files and the current `AGENTS.md` when conflicts exist.

## Do Not Do

- Do not ignore `AGENTS.md` or this continuation file.
- Do not skip SEO and sitemap checks.
- Do not add protected PMS routes to `app/sitemap.ts`.
- Do not invent translations, business rules, routes, or content.
- Do not create duplicate write systems when Server Actions already fit.
- Do not bypass Supabase Auth/RLS or tenant scoping.
- Do not commit secrets, service-role keys, passwords, API keys, or tokens.
- Do not silently continue to a later phase if a task was explicitly split; wait for `devam`.

## Required First Step For Next Agent

The next agent must first read:

1. `AGENTS.md`
2. `.ai/CONTINUATION.md`
3. latest commit history (`git log --oneline -5` or similar)
4. relevant source files for the next task

Only after reading these should the next agent plan or modify code.
