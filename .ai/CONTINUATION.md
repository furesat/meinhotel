st: stable
phase: done
last: "Implemented additive 170008 invoice/folio reconciliation migration and aligned checkout RPC caller/test signatures."
chg:
- f: supabase/migrations/202607170008_invoice_folio_reconciliation.sql
  a: add
  n: "folio composite FKs with PT450 preflight, append-only checkout overrides, strict invoice/credit keys, snapshot diagnostic and narrow grants"
- f: lib/invoices/transactions.ts
  a: edit
  n: "passes the required checkout override reason RPC argument"
- f: supabase/tests/invoice_folio.sql
  a: edit
  n: "uses four-argument checkout RPC"
- f: tests/pms-reservation-integration.test.ts
  a: edit
  n: "uses mandatory issuance keys and four-argument checkout RPC"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "300 tests: 288 passed, 12 skipped because psql/PMS_TEST_DATABASE_URL are unavailable"
- c: "npm run build"
  r: pass
- c: "git diff --check"
  r: pass
- c: "PMS_TEST_DATABASE_URL='postgresql://...' npm test"
  r: skip
  n: "no psql client or disposable PostgreSQL URL in this environment"
db:
- "Migration count from clean install: 37. Apply only 202607170008_invoice_folio_reconciliation.sql after review; do not reapply 170005, 170006 or 170007."
next:
- "Run supabase/tests against a disposable PostgreSQL instance before production deployment; expand/fix SQL assertions if real schema execution exposes a compatibility issue."
avoid:
- "Do not edit/reapply 170005, 170006 or 170007; do not backfill frozen historical invoice snapshots."
