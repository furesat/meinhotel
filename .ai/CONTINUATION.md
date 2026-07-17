st: stable
phase: payment-migration-reconciliation
last: "Payment migration reconciled. Repository 170005 rewritten to the canonical, transactional, self-sufficient clean-install definition (drops append-only trigger BEFORE legacy backfill, adds idempotency_key itself, catches concurrent unique_violation). New incremental 170006 converges already-migrated production + clean DBs. TS outcome mapper now keys on the stable message token first, SQLSTATE second. All suites verified against a REAL disposable PostgreSQL 16 database."
chg:
- f: supabase/migrations/202607170005_payment_recording_and_fiscalization_state_machine.sql
  a: edit
  n: "canonical clean-install: begin/commit, add idempotency_key if not exists, drop append-only trigger before legacy backfill then recreate, per-hotel idempotency unique, composite FKs, RPCs, privilege matrix, concurrent unique_violation reconciliation (PT431 payment_idempotency_conflict)"
- f: supabase/migrations/202607170006_payment_state_machine_reconciliation.sql
  a: add
  n: "idempotent reconciliation for already-migrated production; create-or-replace RPCs + append-only guard, guarded indexes/constraints/columns, re-asserted privilege matrix; NO destructive backfill"
- f: lib/payments/transactions.ts
  a: edit
  n: "token-first classification (TOKEN_OUTCOMES) then SQLSTATE fallback then migration-unavailable then generic; classifyPaymentError + shouldResumeFiscalization exported for tests"
- f: server/actions/payments.ts
  a: edit
  n: "single isolated loadFiscalPaymentRow cast; recordPayment resumes fiscalization on idempotent replay of a pending payment via stable provider key (shouldResumeFiscalization)"
- f: supabase/tests/payment_recording.sql
  a: edit
  n: "null/whitespace key -> PT400 payment_idempotency_key_required; cash_disabled; invoice/reservation mismatch; per-hotel key isolation; direct authenticated insert/update/delete denied; authenticated claim/finalize denied; service-role fiscal claim/finalize; signed terminal + idempotent replay + conflicting-result rejection; every rejection asserted on BOTH sqlstate and token"
- f: tests/pms-reservation-integration.test.ts
  a: edit
  n: "two real concurrent psql create_pms_payment processes: same key+payload -> one row/one shared id; same key+different amount -> exactly one PT431, one row"
- f: tests/payment-outcome-mapping.test.ts
  a: add
  n: "proves PT422 cash_disabled != invalid_payment_target and PT409 invoice_reservation_mismatch != invalid_fiscal_transition; reachability of every outcome; fiscal-replay policy"
- f: tests/payments.test.ts
  a: edit
  n: "static guards: 170005 transactional/self-sufficient/trigger-drop-before-backfill/unique_violation; 170006 idempotent recreation + privilege matrix"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: "pass 263 / skipped 8 (db-backed) / fail 0 of 271"
- c: "npm run build"
  r: pass
- c: "PMS_TEST_DATABASE_URL=... npm test (real PostgreSQL 16)"
  r: "pass 271 / skipped 0 / fail 0; 35/35 migrations apply from a clean DB; both concurrent payment tests pass; privilege matrix verified"
db:
- "Owner already applied a MANUALLY corrected 170005 to production. Only 202607170006_payment_state_machine_reconciliation.sql should now be applied to production. Do NOT reapply/replace 170005 in production (it is destructive/divergent to rerun there); the corrected 170005 in the repo is for clean FUTURE installs only."
- "170006 is idempotent and safe after the manual 170005 and after a clean canonical 170005. Not yet applied to production — awaiting owner confirmation."
type_gen:
- "INCOMPLETE: supabase CLI is not installed and SUPABASE_PROJECT_ID is unset in this environment, so types could not be regenerated. The fiscal-metadata read cast is isolated in ONE helper (loadFiscalPaymentRow). Owner must run: SUPABASE_PROJECT_ID=<id> npm run supabase:types  (regenerates types/database.ts to include payments.fiscal_provider_request_key etc.), then delete the `as any` in loadFiscalPaymentRow."
next:
- "Owner: (1) apply ONLY 202607170006 to production and confirm; (2) run npm run supabase:types then drop the isolated cast in server/actions/payments.ts."
avoid:
- "Do not modify Booking Engine or PMS reservation transaction migrations/architecture."
- "Do not fabricate RKSV/DEP/QR/signatures or treat NullProvider as certified."
- "Do not reapply a destructive/divergent 170005 to production; production changes go through 170006."
