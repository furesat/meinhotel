st: stable
phase: split
last: "Reconciliation phase scoped after merged PR #121 and production inspection. No production behavior changed in this phase: 170008 must be implemented as one coherent database, action, UI, type, and real-PostgreSQL test increment."
chg:
- f: .ai/CONTINUATION.md
  a: docs
  n: "records the safe 170008 reconciliation split after inspecting 170007, invoice wrappers, snapshot rendering, checkout caller, role enum, test harness, and type-generation tooling"
vfy:
- c: "supabase --help"
  r: fail
  n: "Supabase CLI is not installed; type generation was not attempted and types/database.ts remains untouched."
- c: "git diff --check"
  r: pass
db:
- "Production confirms 170005, 170006, and 170007 are applied. Do not modify, reapply, or repair migration history for them."
- "170008 phase requirements: transaction-wrapped, additive, repeatable; preflight folio invoice/payment/reservation tenant links and abort PT450 invoice_folio_integrity_repair_required with IDs; composite FKs preserve current delete semantics."
- "Replace only the 170007 invoice/credit/checkout wrappers: mandatory nonblank keys, deterministic token-first concurrency reconciliation, four-argument checkout with database role+reason validation and append-only audit; keep transition_pms_reservation unchanged."
next:
- "Phase 1 implementation: add ONLY 202607170008_invoice_folio_reconciliation.sql plus supabase/tests coverage. It must include the composite folio FKs, checkout override audit/RLS, strict issue/credit idempotency, frozen snapshot preconditions, grants/revokes, and real multi-session SQL tests."
- "Phase 2: update TypeScript wrappers/actions and DE/EN/TR checkout/invoice UI to use the new checkout signature, expose only authorized override controls, map tokens before SQLSTATE, and fail closed for legacy frozen snapshots/PDF."
- "Phase 3: run type generation after inspecting the repository command and CLI availability; remove casts only if actual generated output covers fields/signatures. Run full Node and disposable PostgreSQL suites, then update handoff."
avoid:
- "Do not modify migrations 202607170005, 202607170006, or 202607170007; do not apply any migration to production; do not fabricate/backfill legacy invoice snapshots."
- "Do not leave an unsafe three-argument checkout function, UI-only override authorization, blank idempotency path, or raw expected 23505 response."
- "Do not claim database tests or type generation passed unless a real disposable PostgreSQL database and the Supabase CLI respectively executed them."
