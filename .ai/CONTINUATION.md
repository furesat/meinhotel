st: stable
phase: active
last: "Hardened reservation-pricing PR foundation after review and added a first functional manual pricing/posting path."
chg:
- f: supabase/migrations/202607230001_reservation_pricing_snapshot.sql
  a: fix
  n: "removes authenticated execute from totals helper, adds prerequisites, composite pricing/night/folio integrity, validation trigger, authorized save RPC, and idempotent free-night-safe posting RPC"
- f: app/(app)/reservations/page.tsx
  a: fix
  n: "rate_plans loader selects only id/code/name and loads reservation_pricing with nights for the workspace"
- f: lib/reservation-pricing/calculate.ts
  a: fix
  n: "rate-engine discount conversion now stores non-negative discount magnitudes and exact final cents; manual-total weighting uses automatic final amount"
- f: server/actions/reservation-pricing.ts
  a: add
  n: "server actions for saving draft/confirmed manual pricing snapshots and posting one/all unposted nights through pricing RPCs"
- f: components/front-office/reservation-detail.tsx
  a: edit
  n: "Pricing tab now displays reservation snapshot summaries/night rows and has save/confirm/post controls"
- f: server/actions/invoices.ts
  a: edit
  n: "draft invoice creation checks confirmed reservation pricing snapshot before rate-engine fallback"
- f: components/front-office/reservation-form.tsx + lib/i18n.ts
  a: fix
  n: "rate-plan label uses DE/EN/TR dictionary text and no longer shows mixed hardcoded label"
- f: tests/reservation-pricing.test.ts
  a: edit
  n: "adds regression coverage for rate-plan column selection, positive discount semantics, tax preservation, secured helper grants and idempotent posting tokens"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "572 tests: 509 passed, 63 skipped because SQL integration database/psql are unavailable"
- c: "npm run build"
  r: pass
  n: "Next.js build passes with existing Supabase Edge Runtime warning"
- c: "git diff --check"
  r: pass
next:
- "Complete automatic quote preview/snapshot creation, individual posted-night adjustment corrections, due/today/next-night posting actions, date reconciliation, rate-plan recalculation preview, and database-backed PostgreSQL tests when a disposable DB is available."
avoid:
- "Do not grant execute on recalculate_reservation_pricing_totals; it is internal-only."
- "Do not query rate_plans.currency; use hotel currency or rate_calendar currency."
- "Do not claim SQL integration passed unless PMS_TEST_DATABASE_URL and psql are available."
