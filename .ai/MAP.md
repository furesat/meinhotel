# MAP
entry:    app/layout.tsx; app/page.tsx; middleware.ts
routes:   app/ — Next.js App Router; app/(auth)/ public auth; app/(app)/ protected PMS routes; app/api/ API routes; app/sitemap.ts; app/robots.ts
auth:     app/(app)/layout.tsx; app/(auth)/login/; app/auth/confirm/; middleware.ts; lib/supabase/; server/actions/auth.ts  # FRAGILE — Supabase Auth/session boundary
db:       supabase/migrations/; types/database.ts; types/domain.ts; supabase/config.toml  # FRAGILE — RLS and tenant schema
logic:    server/actions/  # FRAGILE — PMS writes, tenant-scoped mutations, workflow enforcement
logic:    lib/rate-engine/; lib/housekeeping/; lib/invoices/; lib/payments/; lib/pos/; lib/front-office/; lib/room-occupants/; lib/guest-cards/  # FRAGILE — business calculations and operational flows
ui:       components/; components/ui/; components/dashboard/; components/front-office/; components/housekeeping/; components/payments/; components/system/; components/windows/
i18n:     lib/i18n.ts; server/actions/i18n.ts  # FRAGILE — user-facing labels and locale behavior
styles:   app/globals.css; tailwind.config.ts; postcss.config.mjs
config:   package.json; next.config.ts; tsconfig.json; eslint.config.mjs; middleware.ts; README.md
seed:     server/seed-hotel-defaults.ts; lib/defaults/
tests:    tests/
docs:     README.md; docs/; AGENTS.md; .ai/CONTINUATION.md; .ai/MAP.md
assets:   newdesign/  # reference assets excluded from ESLint
