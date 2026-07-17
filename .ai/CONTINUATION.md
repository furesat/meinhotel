st: stable
phase: split
last: "Phase 4 completed: receipt pages show a DE/EN/TR fiscalization-attention state with an accessible retry action. The source phase is stable; only external verification remains because 202607170005 is not owner-applied, PMS_TEST_DATABASE_URL is absent and psql is unavailable."
chg:
- f: supabase/migrations/202607170005_payment_recording_and_fiscalization_state_machine.sql
  a: add
  n: "idempotent integrity diagnostics/FKs, payment creation idempotency RPC, fiscal claim/finalization RPCs, append-only and RLS/grant hardening"
- f: supabase/tests/payment_recording.sql
  a: add
  n: "clean-database tenant, currency, idempotency, RLS/grant and fiscal retry/terminal-state assertions"
- f: tests/pms-reservation-integration.test.ts
  a: edit
  n: "runs payment database DO-block suite when PMS_TEST_DATABASE_URL and psql are available"
- f: tests/payments.test.ts
  a: edit
  n: "static regression guards for composite links, RPCs, no direct payment mutation and pre-submit form keys"
- f: lib/payments/transactions.ts + server/actions/payments.ts
  a: add
  n: "typed payment-RPC outcome mapping; fail-closed creation and service-role-only fiscal claim/finalize orchestration plus retry action"
- f: components/payments/payment-form.tsx + components/payments/quick-collect.tsx + app/(app)/payments/page.tsx + app/(app)/invoices/[id]/page.tsx + components/front-office/reservation-detail.tsx
  a: edit
  n: "server-rendered stable idempotency keys; no client useEffect key race"
- f: app/(app)/payments/[id]/receipt/page.tsx + lib/payments/i18n.ts
  a: edit
  n: "accessible localized retry control for pending/failed cash fiscalization"
vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: skip
- c: "PMS_TEST_DATABASE_URL='...' npm test"
  r: skip
db:
- "Owner has applied only 202607170001–004. 202607170005 has not been applied to production. It aborts before constraints if invalid financial links exist and lists IDs for intentional repair."
- "Database integration is unverified: PMS_TEST_DATABASE_URL is absent and psql is not installed in this environment. The npm suite reports 243 passes and 6 skipped database tests."
- "Current generated types predate 202607170005; payment fiscal metadata query is isolated behind a temporary server-action cast. Regenerate types after the migration applies, then remove it."
next:
- "Owner: apply 202607170005 only after reviewing/repairing any reported invalid financial links, run supabase type generation, remove the temporary payment metadata cast, and execute PMS_TEST_DATABASE_URL='...' npm test against a disposable PostgreSQL database."
- "Phase 4: run unit suite and database suite only when PMS_TEST_DATABASE_URL is supplied; report exact counts and migration/privilege/concurrency/state-transition results."
avoid:
- "Do not modify Booking Engine or PMS reservation transaction migrations/architecture."
- "Do not fabricate RKSV/DEP/QR/signatures or treat NullProvider as certified."
- "Do not direct-write payments or use application read-then-insert idempotency after the new RPC is introduced."
