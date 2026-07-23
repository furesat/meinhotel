st: stable
phase: split
last: "Added server-authoritative automatic pricing for reservation pricing saves, stronger nightly coverage validation, separated agreement/posting status, transactional multi-night posting RPC entry points, and invoice posted/snapshot reconciliation."
chg:
- f: lib/reservation-pricing/quote.ts
  a: add
  n: "loads automatic reservation quotes from the existing rate engine using hotel-scoped room/category/room_type/rate_plan/calendar/rules and maps quote nights to persisted snapshot inputs"
- f: server/actions/reservation-pricing.ts
  a: edit
  n: "automatic pricing now requires server-loaded quote nights, manual blank/zero pricing is validated, and next/business-date/due/full-stay posting actions call transactional RPCs"
- f: supabase/migrations/202607230001_reservation_pricing_snapshot.sql
  a: fix
  n: "separates pricing_status from posting_status, rejects incomplete/duplicate/malformed night sets, preserves confirmed pricing after posting, and adds transactional multi-night posting RPCs"
- f: server/actions/invoices.ts
  a: edit
  n: "draft invoice creation now reconciles posted accommodation folio entries before confirmed reservation nightly snapshots"
- f: components/front-office/reservation-detail.tsx
  a: edit
  n: "Pricing tab exposes next/business-date/due/full-stay posting controls backed by the new RPCs"
- f: tests/reservation-pricing.test.ts
  a: edit
  n: "adds regression coverage for automatic quote loading, separated statuses, nightly coverage validation, transactional posting entry points, and invoice reconciliation priority"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "577 tests: 514 passed, 63 skipped because SQL integration database/psql are unavailable"
- c: "npm run build"
  r: pass
  n: "Next.js build passes with existing Supabase Edge Runtime warning"
- c: "git diff --check"
  r: pass
next:
- "Implement true atomic reservation-create-with-pricing RPC wiring, automatic preview UI in creation/detail forms, individual night edit/correction RPCs, discount controls, date/rate-plan reconciliation, full DE/EN/TR pricing workspace strings, and executable PostgreSQL integration tests."
avoid:
- "Do not save automatic pricing without loadReservationAutomaticQuote-provided automaticNights."
- "Do not change pricing_status away from draft/confirmed; posting progress belongs to posting_status."
- "Do not claim SQL integration passed unless PMS_TEST_DATABASE_URL and psql are available."
- "Do not push unless a valid origin remote is configured for PR #131."
