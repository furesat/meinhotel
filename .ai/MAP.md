# MAP
entry:    `app/page.tsx` public Fures Premium marketing/booking landing page; `app/layout.tsx` root metadata/html shell; `middleware.ts` Supabase session middleware
routes:   `/` public marketing page; `app/book/[slug]/` public booking engine; `app/(auth)/` public auth; `app/auth/confirm/` auth callback; `app/(app)/` protected PMS routes — FRAGILE; `app/api/` app API routes; `app/sitemap.ts`; `app/robots.ts`
auth:     `app/(app)/layout.tsx`; `lib/auth.ts`; `lib/supabase/`; `server/actions/auth.ts`; `middleware.ts` — FRAGILE
db:       `supabase/migrations/`; `supabase/config.toml`; `types/database.ts`; `types/domain.ts` — FRAGILE
logic:    `server/actions/` write layer — FRAGILE; `lib/front-office/`; `lib/rate-engine/`; `lib/payments/`; `lib/pos/`; `lib/invoices/`; `lib/housekeeping/`; `lib/room-occupants/`; `lib/reports/` — FRAGILE
config:   `package.json`; `next.config.ts`; `tsconfig.json`; `eslint.config.mjs`; `tailwind.config.ts`; `postcss.config.mjs`
ui:       `components/`; `components/ui/`; `app/globals.css`; `components/windows/`
i18n:     `lib/i18n.ts`; `lib/*-i18n.ts`; domain dictionaries/helpers — FRAGILE
pdf:      `lib/pdf/`; `lib/invoices/pdf.ts`; `lib/payments/folio-pdf.ts`; PDF route handlers under `app/(app)/` — FRAGILE
tests:    `tests/*.test.ts`
docs:     `README.md`; `docs/`; `PMS-MVP-Architektur-Plan.md`; `Allproject.md`; `AGENTS.md`; `.ai/CONTINUATION.md`; `.ai/MAP.md`
assets:   `public/fures/` generated Fures Premium SVG marketing assets; `newdesign/` reference assets excluded from ESLint
