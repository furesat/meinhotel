st: stable
phase: invoice-folio-transaction-layer
last: "Invoice & Folio transaction layer added as migration 202607170007. Issuance now freezes seller+stay snapshots, recomputes server totals, allocates gapless per-hotel numbers and is idempotent (hotel-scoped key + content fingerprint, PT431 on conflict). Credit notes are real reversal documents (one-per-original, same-hotel FK, idempotent). Authoritative balance functions + a balance-gated checkout_reservation wrapper (delegates to the UNCHANGED transition_pms_reservation). Explicit REVOKE from PUBLIC/anon on every SECURITY DEFINER invoice fn + covering FK indexes. All verified on a real PostgreSQL 16 database."
chg:
- f: supabase/migrations/202607170007_invoice_folio_transaction_layer.sql
  a: add
  n: "preflight integrity abort (PT450); seller/stay snapshot + issue-idempotency columns; same-hotel credit-note FK + one-credit-note-per-original unique index; covering indexes payments/invoice_items/invoices/folio_entries composite FKs; calculate_invoice_balance + calculate_reservation_balance; issue_invoice(uuid,text) with snapshots+server-totals+gapless number+idempotency+stable tokens; create_credit_note(uuid,text) idempotent full reversal; checkout_reservation(uuid,uuid,boolean) balance gate delegating to transition_pms_reservation; explicit revoke from PUBLIC/anon + minimal grants on every SECURITY DEFINER fn"
- f: lib/invoices/transactions.ts
  a: add
  n: "typed outcomes; token-first then SQLSTATE mapping; wrappers issue/credit/checkout/readInvoiceBalance; classifyInvoiceError exported for tests"
- f: lib/invoices/snapshot.ts
  a: add
  n: "sellerForInvoice/staySnapshotForInvoice: issued renders frozen snapshot, draft renders live; isolates the single stale-types cast"
- f: server/actions/invoices.ts
  a: edit
  n: "issueInvoice/cancelInvoice route through the transaction wrappers with a stable pre-submit idempotency key; no direct rpc, no app-side numbering"
- f: server/actions/reservations.ts
  a: edit
  n: "changeReservationStatus routes checked_out through checkoutReservationTransaction (balance gate + optional authorized override)"
- f: "app/(app)/invoices/[id]/page.tsx + app/(app)/invoices/[id]/pdf/route.ts"
  a: edit
  n: "issued invoice issuer card + PDF render the frozen seller snapshot; issue/storno forms carry stable per-render idempotency keys"
- f: supabase/tests/invoice_folio.sql
  a: add
  n: "DO-block proofs: server totals ignore client values, snapshots frozen against later hotel/guest edits, issuance idempotency+conflict, per-hotel numbering, charge/refund/unrelated balance, checkout gate+override, full-reversal credit note+replay, cross-hotel item/reservation/payment rejection, issued immutability, anon+service_role denied"
- f: tests/pms-reservation-integration.test.ts
  a: edit
  n: "runs invoice_folio.sql; three real concurrency tests (two-process): distinct gapless numbers, duplicate issuance -> one number, payment+checkout race stays consistent"
- f: tests/invoice-folio.test.ts
  a: add
  n: "token-first mapping + every outcome reachable; snapshot-vs-live rendering; multi-rate + credit reversal money determinism; migration/action static guarantees (revokes, indexes, no max()+1)"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: "pass 288 / skipped 12 (db-backed) / fail 0 of 300"
- c: "npm run build"
  r: pass
- c: "PMS_TEST_DATABASE_URL=... npm test (real PostgreSQL 16)"
  r: "pass 300 / skipped 0 / fail 0; 36/36 migrations apply clean; invoice/folio DO-blocks + 3 concurrency tests pass; invoice privilege matrix verified"
db:
- "Apply ONLY the new file 202607170007_invoice_folio_transaction_layer.sql to production, after 170005+170006 (already applied). It is transaction-wrapped and ABORTS (PT450, listing ids) if it finds cross-hotel credit notes, currency-mismatched credit notes, over-credited invoices, issued totals that don't match items, or cross-hotel payment links — those need manual review before re-run."
- "Do NOT touch already-applied 170005 or 170006. 170007 only drops/recreates the invoice functions from 202606200003 (issue_invoice/cancel_invoice -> create_credit_note) and is additive to columns/indexes/grants."
- "Migration-history drift is UNCHANGED and unaddressed by design: production supabase_migrations.schema_migrations records only the original foundation migration while later migrations were applied manually. Reported to owner; not repaired in this phase."
type_gen:
- "INCOMPLETE: supabase CLI + SUPABASE_PROJECT_ID unavailable in this environment, so types/database.ts was NOT regenerated. New invoice snapshot columns are read via a single isolated cast in lib/invoices/snapshot.ts (and the still-open payment cast in server/actions/payments.ts). Owner must run: SUPABASE_PROJECT_ID=<id> npm run supabase:types, then drop those casts."
next:
- "Owner: apply ONLY 202607170007 to production and confirm; run npm run supabase:types; drop the isolated casts (lib/invoices/snapshot.ts, server/actions/payments.ts)."
- "Follow-ups not in this phase: uninvoiced folio charges are not counted as legal receivables at checkout (issued-invoice model); partial credit notes (only full reversal today); an explicit authorized-override UI control for balance-due checkout (RPC param exists, default policy = block)."
avoid:
- "Do not modify the completed reservation transaction (170002-4) or payment (170005-6) architectures; checkout only WRAPS transition_pms_reservation."
- "Do not trust client totals/numbers/balances; never app-side max(number)+1; never mutate/delete issued invoices; credit notes are documents, not negative payments."
- "Do not fake Austrian RKSV/DEP/QR or legal tax compliance."
