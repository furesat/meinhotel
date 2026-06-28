# AGENTS.md — MeinHotel AI Operating Guide

This file is the main operating guide for AI agents and developers working in this repository. Every AI agent must read it before making changes.

The goal is not only to complete tasks, but to leave the project cleaner, safer, more scalable, more SEO-ready, better documented, and easier for the next AI agent or developer to continue.

---

## 1. Project Identity

### Project Name
MeinHotel / Hotel PMS MVP.

### Business Purpose
MeinHotel is a multi-tenant hotel property-management-system MVP for daily hotel operations. It centralizes front-office workflows, reservations, room inventory, housekeeping, guests, payments, invoices, POS-related charges, reports, and hotel settings while preserving tenant isolation through Supabase Auth/Postgres/RLS.

### Target Users
Hotel owners, managers, reception/front-office staff, housekeeping staff, and back-office users working inside a protected PMS application.

### Main Value Proposition
MeinHotel gives small and mid-sized hotel teams a browser-based operational workspace for managing rooms, guests, reservations, room status, invoices, payments, POS charges, and daily reception tasks from one protected multi-tenant system.

### Product Vision
The long-term direction is a professional hotel PMS that approaches legacy PMS/front-office parity while remaining modular, secure, tenant-isolated, and easy to evolve. Future additions must reuse the existing Supabase/RLS and Next.js App Router architecture rather than introducing duplicate systems.

---

## 2. Current Technical Stack

Update this section whenever the stack changes.

| Area | Current project state |
| --- | --- |
| Framework | Next.js App Router (`next` 15.5.7) |
| UI runtime | React 19.1.1 / React DOM 19.1.1 |
| Language | TypeScript with strict mode |
| Package manager | npm (`package-lock.json` is committed) |
| Styling system | Tailwind CSS 3.4 with CSS variables in `app/globals.css`; shared UI primitives under `components/ui/` |
| Backend / Database | Supabase Postgres with SQL migrations in `supabase/migrations/` |
| Auth system | Supabase Auth via `@supabase/ssr`; protected routes live in `app/(app)/` |
| Data/write layer | Server Actions in `server/actions/` for app writes; selected app API routes for integrations/quotes/logging/POS |
| CMS / Content source | No CMS found in current project; content is app code/database-driven |
| Deployment platform | Vercel per README/deployment notes; no `vercel.json` found in current project |
| Testing | Node test runner via `tsx --test tests/*.test.ts`; ESLint; TypeScript typecheck; Next build |
| Important third-party services | Supabase, Vercel, `pdf-lib`; no analytics/payment gateway secrets documented in repo |

---

## 3. Core Operating Principle

The AI agent must work like a:

- senior product engineer
- SEO architect
- QA reviewer
- documentation owner
- handoff manager

The agent must not behave like a blind code generator. Every change should improve stability, clarity, maintainability, scalability, SEO quality when relevant, developer experience, and future AI continuation quality.

---

## 4. Before Every Task

Before editing code, inspect and understand the project.

Always check:

1. `AGENTS.md`
2. `.ai/CONTINUATION.md`, `AI_STATE.md`, or any similar continuation file if it exists
3. `README.md` and project documentation
4. package files and available scripts
5. framework configuration
6. routing structure
7. sitemap and robots files
8. SEO and metadata setup
9. environment example files
10. database, schema, migration, or seed files when relevant
11. deployment configuration
12. latest commit history
13. relevant source files for the requested task

Before coding, identify the framework, language, package manager, routing system, styling system, content/data source, build/test/lint/typecheck commands, deployment target, SEO setup, sitemap setup, unfinished phase, and business logic that must not be broken.

Make a short implementation plan before editing.

---

## 5. Core Engineering Rules

- Reuse existing architecture, naming patterns, components, routing conventions, styling rules, database patterns, and deployment logic.
- Do not create duplicate systems.
- Do not replace working architecture without strong reason.
- Prefer small, safe, production-ready changes.
- Keep code readable and modular.
- Keep the project stable after every completed phase.
- Never leave the project in a broken intermediate state.
- Do not invent data, translations, routes, business rules, or content without a clear source.
- Do not hardcode fragile values unless the project already uses that pattern.
- Add types, validation, error handling, loading states, empty states, and fallback states where useful.
- Keep user experience simple and clear.
- Never put `try/catch` blocks around imports.

---

## 6. Security Rules

Never expose secrets, commit API keys, commit passwords, commit tokens, commit private credentials, weaken authentication, bypass authorization, bypass validation, log sensitive user data, store sensitive personal data in documentation, or include real secrets in examples.

If environment variables are needed:

1. Add safe placeholder names to env example files.
2. Document them in this file.
3. Never include real values.

Project-specific security requirements:

- Keep RLS enabled on tenant tables.
- Never use the Supabase service role key from application code.
- Do not allow direct client inserts for tenant bootstrap.
- Hotel onboarding must call `public.create_hotel_with_owner(...)` through `server/actions/hotel.ts`; do not split hotel and owner membership creation into separate client/server inserts.
- The `public.create_hotel_with_owner(...)` RPC must remain `SECURITY DEFINER`, must set `search_path` explicitly, must use `auth.uid()` inside the function, and must return the created hotel UUID.
- Read/write access to tenant data should go through RLS-aware authenticated Supabase clients using the anon key and user session.

---

## 7. Accessibility Rules

For UI changes, check semantic HTML, heading structure, form labels, meaningful image alt text, keyboard usability, focus states, readable contrast, useful ARIA only, mobile usability, and clear empty/error states.

---

## 8. Performance Rules

Avoid unnecessary dependencies, oversized assets, blocking scripts, duplicate data fetching, heavy client-side rendering where not needed, huge bundles without reason, unoptimized images, unnecessary re-renders, and loading all large datasets upfront when lazy loading is possible.

If build tools warn about large bundles, report it and suggest safe next steps.

---

## 9. Task Splitting Rule

If a requested task is too large, risky, broad, or complex to complete safely in one pass, split it into phases.

When splitting:

1. Analyze the full scope.
2. Define clear phases.
3. Complete only the first safe and meaningful phase.
4. Keep the completed phase stable, understandable, documented, and tested where possible.
5. Stop after that phase.
6. Wait for the user to write `devam` before continuing.

Do not silently continue into the next phase. If the task is split and the next phase requires user approval, final chat output must be only `devam`; put phase details in `.ai/CONTINUATION.md`.

---

## 10. SEO Perfect Principle

Every public website or public page must be treated as SEO-important from day one.

For every new or changed public page, check and improve where relevant: unique title, meta description, canonical URL, index/noindex decision, Open Graph metadata, Twitter/X card metadata if supported, H1/H2/H3 structure, readable URL slug, internal links, breadcrumbs where useful, image alt text/performance, structured data where useful, hreflang for multilingual sites, robots compatibility, sitemap inclusion, duplicate metadata, broken links, orphan pages, mobile-first layout, and Core Web Vitals mindset.

If no public route or indexable page changed, do not mention SEO in the final chat report unless the user asked about it or it is important.

---

## 11. Sitemap Rule

At the end of every task, inspect sitemap and robots setup.

- If a new public route should be indexed, add it to `app/sitemap.ts` or the active sitemap generator.
- If a page should not be indexed, exclude it and document why.
- If `robots.txt` references sitemap incorrectly, fix it.
- If no public/indexable route changed and sitemap files were not touched, do not mention sitemap in the final chat report unless the user asked about it or it is important.
- Protected app routes under `app/(app)/` must not be added to the public sitemap.

---

## 12. AI Continuity Rule

At the beginning of every task, read the continuation file if it exists:

- `.ai/CONTINUATION.md`
- `AI_STATE.md`
- or any similar status/handoff file

At the end of every task, create or update `.ai/CONTINUATION.md`. Keep it compact, structured, AI-readable, and auditable by developers. Put details, risks, backlog, and handoff notes there instead of repeating them in chat.

Continuation files should prefer short key/value and list format, omit empty or unchanged sections, and avoid long prose. Compact is good; opaque is bad. Do not use undocumented symbols, secret language, sensitive data, or chat noise.

Allowed compact keys:

```md
st      = state
phase   = current phase state
last    = last completed work
chg     = changes
f       = file
a       = action
n       = note
vfy     = verification
c       = command
r       = result
risk    = known risk
next    = required next action
avoid   = do-not-do rule
seo     = SEO note only if touched/relevant
map     = sitemap note only if touched/relevant
route   = route note only if touched/relevant
env     = env variable note only if touched/relevant
db      = database note only if touched/relevant
auth    = auth/security note only if touched/relevant
```

---

## 13. Token Discipline Rule

AI agents must treat tokens as project resources. Think deeply, write shortly, document only useful deltas, and report only changed, touched, failed, or required items.

Avoid:

- long final reports
- repeated unchanged status
- verbose plans
- full command logs
- duplicated rules
- historical changelog bloat
- repeating `AGENTS.md` content in chat
- repeating `.ai/CONTINUATION.md` content in chat

Use snapshot-style continuation files. Keep only the latest useful state. Archive or delete stale handoff notes when they no longer help.

For AI-to-AI Markdown reports or handoffs (for example Codex ↔ Claude), use the shortest shared compact dialect that still preserves meaning. Prefer the documented `AI_STATE` key/value style for the whole report when it is enough. New shorthand is allowed only when it is defined in-place or in this file, auditable by a developer, and not encrypted, private, or opaque.

---

## 14. Project Structure

```text
/
├── app/                         Next.js App Router routes, layouts, metadata, sitemap, robots
│   ├── (auth)/                  Public auth route group
│   ├── (app)/                   Protected PMS application route group
│   ├── api/                     API routes for currencies, geo, POS charge, rate quote, system error logging
│   ├── auth/confirm/            Supabase auth callback route
│   ├── layout.tsx               Root layout and default metadata
│   ├── sitemap.ts               Dynamic Next metadata sitemap
│   └── robots.ts                Dynamic Next metadata robots config
├── components/                  Shared React components and app composition
│   ├── ui/                      Reusable UI primitives
│   ├── front-office/            Calendar/reservation/reception components
│   ├── housekeeping/            Housekeeping board components
│   ├── payments/                Payment/folio UI
│   ├── system/                  Error boundary/logging UI
│   └── windows/                 Window manager UI
├── lib/                         Shared helpers, i18n, dates, Supabase clients, domain utilities
├── server/actions/              Server Actions for PMS writes and operational workflows
├── supabase/                    Supabase config and SQL migrations
├── tests/                       Node/tsx test files
├── types/                       Supabase database and domain TypeScript types
├── docs/                        Architecture, audit, parity, and blueprint docs
├── newdesign/                   Reference design assets; excluded from ESLint
├── AGENTS.md                    AI/developer project guide
└── .ai/CONTINUATION.md          AI continuation state
```

---

## 15. Core Routes / Pages

| Route | Purpose | SEO Notes |
| --- | --- | --- |
| `/` | Root route redirects to `/dashboard` | Public entry exists but immediately redirects to protected PMS; not currently listed in sitemap |
| `/login` | Supabase email/password auth UI | Public route and currently the only route in `app/sitemap.ts` |
| `/auth/confirm` | Supabase auth confirmation callback | Auth utility route; do not add to sitemap |
| `/dashboard` | Protected PMS dashboard | Protected; exclude from sitemap |
| `/reception` | Protected reception workspace | Protected; exclude from sitemap |
| `/calendar` | Protected room plan/calendar | Protected; exclude from sitemap |
| `/reservations` | Protected reservation center | Protected; exclude from sitemap |
| `/reservations/groups` | Protected group reservations | Protected; exclude from sitemap |
| `/room-rack` | Protected room rack | Protected; exclude from sitemap |
| `/rooms`, `/rooms/[id]`, `/rooms/categories`, `/rooms/available`, `/rooms/type-availability` | Protected room inventory and availability workflows | Protected; exclude from sitemap |
| `/guests` | Protected guest registry | Protected; exclude from sitemap |
| `/housekeeping` | Protected housekeeping board | Protected; exclude from sitemap |
| `/settings` | Protected settings hub | Protected; exclude from sitemap |
| `/dashboard/rates`, `/dashboard/rates/calendar`, `/dashboard/rates/rate-plans`, `/dashboard/rates/child-pricing`, `/dashboard/rates/age-policy` | Protected rates/pricing configuration | Protected; exclude from sitemap |
| `/invoices`, `/invoices/bulk-create`, `/invoices/credit-control`, `/invoices/[id]`, `/invoices/[id]/pdf` | Protected invoicing/PDF workflows | Protected; exclude from sitemap |
| `/payments`, `/payments/[id]/receipt`, `/front-cash` | Protected payment/cash workflows | Protected; exclude from sitemap |
| `/pos`, `/pos/checks/[id]` | Protected POS workflows | Protected; exclude from sitemap |
| `/reports/revenue`, `/reports/folio-operations` | Protected reports | Protected; exclude from sitemap |
| `/api/currencies/sync`, `/api/geo`, `/api/pos/charge`, `/api/rates/quote`, `/api/system/error-log` | App API routes | Not public SEO pages; do not add to sitemap |

---

## 16. SEO System

- Root metadata is defined in `app/layout.tsx` with `title: "Hotel PMS MVP"` and a generic description.
- `app/layout.tsx` sets `<html lang>` from `getAppLanguage()` in `lib/i18n.ts`.
- Public sitemap is generated by `app/sitemap.ts` using `NEXT_PUBLIC_SITE_URL` or a `https://meinhotel.vercel.app` fallback.
- Robots config is generated by `app/robots.ts` and references `${baseUrl}/sitemap.xml`.
- No Open Graph/Twitter metadata system was found beyond the default Next metadata in `app/layout.tsx`.
- No structured data system was found in current project.
- The app has multilingual UI dictionaries (DE/EN/TR) for protected app UX, but no public hreflang system was found.
- Most product routes are protected PMS routes and should not be treated as public indexable pages.

Technical debt: if MeinHotel becomes a public marketing website, add page-specific metadata, Open Graph/Twitter metadata, stronger public content, structured data where useful, and sitemap entries for public crawlable routes only.

---

## 17. Sitemap System

- Dynamic sitemap generator: `app/sitemap.ts`.
- Current included route list: `['/login']`.
- Base URL source: `NEXT_PUBLIC_SITE_URL`, fallback `https://meinhotel.vercel.app`.
- Robots generator: `app/robots.ts`.
- Robots sitemap reference: `${baseUrl}/sitemap.xml`.
- Protected routes under `app/(app)/` are intentionally excluded.
- When adding a public, crawlable route, update `app/sitemap.ts` unless a future automatic route discovery system replaces it.

---

## 18. Build, Test, and Dev Commands

Verified from `package.json`:

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run typecheck
npm test
npm run supabase:types
```

Notes:

- `npm test` runs `tsx --test tests/*.test.ts`.
- `npm run supabase:types` requires `SUPABASE_PROJECT_ID` and Supabase CLI access.
- README also documents `npm install`, `supabase db push`, and `npm run supabase:types` for setup.

---

## 19. Environment Variables

Required production/runtime variables:

```env
NEXT_PUBLIC_SUPABASE_URL="https://your-project.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="your-anon-key"
```

Optional SEO/deployment variable:

```env
NEXT_PUBLIC_SITE_URL="https://your-production-domain.example"
```

Development/tooling variable documented in README:

```env
SUPABASE_PROJECT_ID="your-supabase-project-ref"
```

Notes:

- Do not commit real secrets.
- README references `.env.local.example`, but no `.env.local.example` file was found in the current project during the 2026-06-27 documentation pass. This is technical debt unless added later.
- Never use or document a Supabase service-role key in user-facing app code.

---

## 20. Data / Database Notes

- Database provider: Supabase Postgres.
- Migrations: `supabase/migrations/`.
- Supabase config: `supabase/config.toml`.
- Type map: `types/database.ts`.
- Domain types: `types/domain.ts`.
- Seed/default data: `server/seed-hotel-defaults.ts` seeds default master data for new hotels in app code.
- Tenant isolation: tenant tables use `hotel_id` and RLS through `public.is_hotel_member(hotel_id)`.
- Important tables/functions include hotels, hotel_members, room_categories, rooms, guests, reservations, reservation_guests, folio/payment/invoice/rate/POS/master-data tables, and helper RPCs/functions in migrations.
- Migration files are intended to be idempotent and ordered per `supabase/README.md`.

Critical data rules:

- Keep RLS policies tenant-scoped.
- Keep helper functions `SECURITY DEFINER` with explicit `search_path` where needed to avoid recursive RLS problems.
- Do not permit direct authenticated tenant bootstrap inserts into `hotels` or `hotel_members`.
- `types/database.ts` intentionally discourages direct bootstrap inserts where modeled as `never`.

---

## 21. Design System / UI Rules

- Styling uses Tailwind utility classes and CSS variables from `app/globals.css`.
- Tailwind theme extends semantic CSS-variable colors: `border`, `background`, `foreground`, `muted`, `card`, `primary`, `destructive`, etc.
- Shared reusable primitives live in `components/ui/`.
- App shell lives in `components/app-shell.tsx`; protected routes use full-width operational layouts where appropriate.
- Front-office badges/helpers live in `components/front-office-utils.tsx` and `components/front-office/badges.tsx`.
- Keep client components serializable: pass plain string slices from dictionaries, not functions.
- Do not introduce a new visual design language without explicit request.
- New UI must preserve mobile usability and keyboard accessibility.

---

## 22. Coding Conventions

- TypeScript strict mode is enabled; fix type errors before handoff.
- App routes use route groups: `(auth)` for auth pages and `(app)` for protected PMS pages.
- Protected PMS routes must remain behind auth checks in `app/(app)/layout.tsx`.
- Global styles live in `app/globals.css` and are imported from `app/layout.tsx`.
- Supabase browser/server/middleware clients live under `lib/supabase/`.
- Server Actions are the preferred write layer for PMS data. Do not add new API routes for normal PMS CRUD writes when a Server Action fits the architecture.
- Validation should use existing validation patterns and `zod` where appropriate.
- Query/load errors should be surfaced in UI rather than silently rendering empty data.
- Destructive deletes should use confirmation patterns such as `components/ui/confirm-submit.tsx`.
- Keep internal enum values in English; localize display labels through i18n helpers/dictionaries.
- Do not invent translations. German is the source-of-truth language for many UI strings; DE/EN/TR dictionaries live in `lib/i18n.ts` and related i18n files.

---

## 23. Business Logic That Must Not Be Broken

Reservation and room rules:

- Reservation stay intervals are half-open: `[check_in, check_out)`. Same-day checkout/check-in is allowed.
- Blocking reservations are `confirmed` and `checked_in` unless a newer documented rule supersedes this.
- Non-blocking statuses include `inquiry`, `cancelled`, `no_show`, and `checked_out`.
- Status workflow is server-enforced; do not bypass it in UI or client code.
- Check-out sets related room housekeeping status to `dirty`.
- PostgreSQL exclusion constraints and app-side availability checks are both important double-booking protections.
- Rooms marked `out_of_order` must be excluded from availability where current workflows require it.

Tenant/security rules:

- Every tenant-scoped read/write must be scoped to the active hotel and RLS-aware session.
- Do not trust client-submitted `hotel_id` for sensitive writes when the server can derive the hotel from the session.

Product-scope rules:

- Do not add public booking engine, channel manager, online check-in, night audit, or broad new modules unless explicitly requested.
- Protected operational routes must not be added to `app/sitemap.ts`.
- Do not add direct client writes that bypass Server Actions/RLS patterns.

---

## 24. AI Working Protocol

Every AI agent must follow this protocol:

1. Read `AGENTS.md`.
2. Read `.ai/CONTINUATION.md` or `AI_STATE.md` if it exists.
3. Inspect the project before editing.
4. Understand existing architecture.
5. Make a short plan.
6. Split large tasks into phases when needed.
7. Complete only the first safe phase when splitting.
8. Wait for `devam` before continuing to the next phase.
9. Keep the repo stable.
10. Update `AGENTS.md` when important project guidance changes.
11. Update `.ai/CONTINUATION.md` at the end of every task.
12. Check SEO impact.
13. Check sitemap impact.
14. Run relevant tests/build/lint/typecheck if available.
15. Keep final chat silent by default; detailed handoff belongs in `.ai/CONTINUATION.md`, commits, PRs, diffs, or logs as appropriate.

### Silent Chat Output Rule

Default final chat output is a completion signal only. For normal successful tasks, output only:

```txt
done
```

If the task was split and the next phase requires user approval, output only:

```txt
devam
```

If there is an open unfinished phase and the user writes `devam`, continue the currently documented unfinished task from `.ai/CONTINUATION.md`. Do not print normal reports in chat by default: no Changed, Files, Checks, SEO/sitemap status, AGENTS/continuation status, tests/build status, phase notes, important notes, Commit/PR, command logs, or diff summaries.

Put details in `.ai/CONTINUATION.md`, commit messages, PR descriptions when allowed, changed files, diffs, and test output/logs. Write more than `done` or `devam` only when the user explicitly asks for a report, a command fails, the repo is unstable, a security/auth/database/deployment risk must be seen immediately, or user action is required and cannot be inferred from `.ai/CONTINUATION.md`.

If something fails, use only this compact format:

```txt
blocked: [short reason]
cmd: [failed command if any]
need: [user action or next safe step]
```

Do not mention existing warnings not caused by the task. Do not mention SEO/sitemap/routes when unchanged. Do not mention AGENTS, continuation, commits, or PRs unless the user asked.

---

## 25. Do Not Do

Do not:

- make blind edits
- create duplicate systems
- ignore existing architecture
- ignore `AGENTS.md`
- ignore `.ai/CONTINUATION.md`
- skip SEO checks on public pages
- skip sitemap checks
- invent translations, content, business rules, routes, or data
- auto-split prose into vocabulary without review
- bypass auth/RLS/validation
- weaken validation
- expose secrets or store sensitive data
- leave the project broken
- silently continue after a split phase
- hide failed commands
- pretend tests passed if they did not run
- make broad rewrites without need
- introduce unnecessary dependencies
- remove useful documentation
- overwrite unrelated user work

---

## 26. Git, Commit, and PR Rules

Before making changes:

- Check current branch.
- Inspect latest commits.
- Check for existing uncommitted changes.
- Do not overwrite unrelated user changes.

For this environment, changes should be committed on the current branch and a PR record should be created when code/docs changes are made and committed.

Use clear commit messages, summarize changed files, mention tests run, and mention known risks.

### Minimal PR Output Rule

For normal successful tasks, keep PR/MR descriptions almost empty: the title is enough, and the body should be empty if allowed. If a body is required, write only `done`. Do not include motivation, descriptions, testing, files changed, SEO/sitemap status, detailed summaries, checklists, repeated commit details, or file-by-file explanations by default. Use a detailed PR body only when the user explicitly asks, security/auth/database/deployment changed, tests failed, the repo is unstable, or manual user action is required.

---

## 27. Testing and Verification

Run relevant commands when available:

- install when dependencies are missing
- build
- lint
- test
- typecheck
- format check if configured
- unit/integration/e2e tests if configured
- sitemap/link/content audits when relevant

Only claim a command passed if it actually ran and passed. If a command cannot run or fails, report command, failure summary, likely cause, relation to the current task, and safe next step.

---

## 28. Known Issues / Technical Debt

- README references `.env.local.example`, but no `.env.local.example` file was found in the current project as of 2026-06-27.
- Root metadata is generic (`Hotel PMS MVP` / phase-oriented description) and should be improved if public marketing pages are added.
- No Open Graph/Twitter/structured-data system was found; this is acceptable for the current protected PMS focus but should be addressed for public marketing pages.
- Most routes are protected operational PMS routes; the sitemap currently only includes `/login`.
- Some historical phase notes in older docs may describe earlier MVP states. Prefer current source files and this updated guide when conflicts exist.

---

## 29. Recent Changes

Keep entries short. Preferred format:

```md
### YYYY-MM-DD: Short title

chg:
- f: path
  a: edit
  n: short note

vfy:
- c: command
  r: pass|fail|skip
```

Only include `seo`, `map`, `route`, `env`, `db`, `auth`, `risk`, or `next` when actually relevant. Do not add long human-style reports for small fixes.

### 2026-06-28: Silent chat and minimal PR output

chg:
- f: AGENTS.md
  a: docs
  n: final chat defaults to `done`/`devam`; PR bodies default to empty or `done`; continuation remains compact snapshot
- f: .ai/CONTINUATION.md
  a: docs
  n: latest snapshot records silent chat and minimal PR defaults

vfy:
- c: npm run lint
  r: pass

### 2026-06-27: Common AI collaboration protocol added

chg:
- f: AGENTS.md
  a: docs
  n: added structured project operating guide
- f: .ai/CONTINUATION.md
  a: docs
  n: added first handoff state

vfy:
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm test
  r: pass
- c: npm run build
  r: pass

next:
- Add `.env.local.example` with safe placeholders if desired.
