st: stable
phase: split
last: "Completed reservation nightly pricing phase 1: automatic server quote snapshots, manual blank validation, agreement/posting status separation, exact coverage guards, and atomic full-stay posting RPC."
chg:
- f: supabase/migrations/202607230002_reservation_pricing_completion_phase1.sql
  a: add
  n: "additive migration adds agreement_status/posting_status, backfills legacy pricing_status values, rewrites totals/save RPCs with exact nightly coverage validation, and adds post_full_reservation_stay transaction wrapper"
- f: server/actions/reservation-pricing.ts
  a: fix
  n: "automatic mode loads rate-engine data server-side and rejects unavailable/restricted quotes; manual_nightly/manual_total require explicit decimal inputs and zero manual pricing requires a reason"
- f: server/actions/invoices.ts
  a: fix
  n: "confirmed snapshot fallback now filters agreement_status='confirmed' instead of legacy pricing_status='confirmed'"
- f: tests/reservation-pricing.test.ts
  a: edit
  n: "static regression coverage for phase-1 pricing migration/action behavior"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "SQL integration cases remain skipped because PMS_TEST_DATABASE_URL/psql are not available in this environment"
- c: "npm run build"
  r: pass
- c: "git diff --check"
  r: pass
next:
- "On devam, continue with atomic reservation creation pricing and visible automatic quote preview before adding edit/correction/discount/date/rate-plan phases."
avoid:
- "Do not modify already-merged 202607230001 in place."
- "Do not let posting change agreement_status away from confirmed."
- "Do not claim PostgreSQL integration verification passed without PMS_TEST_DATABASE_URL and psql."
seo: "No public/indexable route changed; protected /reservations remains excluded from sitemap."
pr: "Branch codex/complete-reservation-nightly-pricing contains a deliberately split phase-1 PR; remaining requested completion criteria are documented as next work."
