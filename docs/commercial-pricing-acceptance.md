# Commercial Pricing — Acceptance Matrix

Status: **living document**. Last: 2026-07-24. Each row maps a completion
criterion to its current state and the test(s) that prove it. Honest states:
`done` (implemented + verified), `partial` (foundation shipped, wiring/UI
remains), `todo` (scoped, not started). A skipped DB test is **not** a pass.

## Legend

- ✅ done · 🟡 partial · ⬜ todo

## Phase 1 — foundation corrections

| # | Criterion | State | Proof |
|---|---|---|---|
| 1.1 | Automatic pricing passes real child ages (not `children: []`) | ✅ | `tests/child-ages.test.ts`, wiring in `server/actions/reservation-pricing.ts` + `invoices.ts` |
| 1.1 | Unknown child age blocks auto-confirm with actionable translated error | ✅ | `tests/child-ages.test.ts` (unknown-age case), `lib/commercial-pricing/errors.ts` |
| 1.2 | Data-source query errors become typed app errors, never raw SQL | 🟡 | `lib/commercial-pricing/errors.ts` + reservation-pricing loader validation; full audit of every loader = follow-up |
| 1.3 | Quote coverage (nights/dates/currency/cents/restrictions) verified | 🟡 | existing `202607230002` exact-coverage RPC + `lib/commercial-pricing/validate-nights.ts`; end-to-end DB proof = follow-up |
| 1.4 | `post_full_reservation_stay` operation idempotency/replay | ⬜ | scoped; existing RPC posts atomically but replay-registry binding is a follow-up |
| 1.5 | Confirmed/posted snapshot protection | 🟡 | `202607230002` separates agreement/posting status; contract-switch preview = follow-up |
| 1.6 | Pricing JSON payload hardening | ✅ | `tests/commercial-pricing-validate.test.ts`, `lib/commercial-pricing/validate-nights.ts` |

## Phase 2/3 — commercial data model

| # | Criterion | State | Proof |
|---|---|---|---|
| 2.1 | Price-code groups | ✅ | migration `rate_plan_groups`; `tests/commercial-pricing-migration.test.ts` |
| 2.2 | Rate plans extended as commercial price codes | ✅ | migration `rate_plans` columns; migration test |
| 2.3 | Many-to-many price-code ↔ agency + backfill + no public leak | ✅ | migration `rate_plan_agencies` + backfill; `tests/agency-plans.test.ts` (public/private) + migration test |
| 2.4 | Agency commercial profile | ✅ | migration `agency_commercial_profiles`; migration test |
| 3 | First-class `agency_contracts` (status, sales/stay validity, commission) | ✅ | migration; `tests/commercial-resolver.test.ts` (validity/status ranking) |
| 3.1 | Contract applicability scopes | ✅ (resolver) / ⬜ (UI) | `agency_contract_scopes` validated by a fail-closed trigger AND consumed by the resolver (`contractScopeAllows`, include/exclude, fail-closed on a missing dimension). The management UI for editing scopes is still deferred. |
| 3.2 | Contract rate periods (date-ranged occupancy) | ✅ | migration `contract_rate_periods`; resolver night-calc tests |
| 3.3 | Contract rules (weekdays, min/max, release, prepayment) | ✅ (enforced) | stop-sell, CTA/CTD, arrival/departure/stay weekday masks, min/max persons, min/max stay, min/max advance and release days are all enforced by `evaluateContractRestrictions` as typed explainable restrictions. Prepayment/cancellation *policies* remain Phase 5. |
| 3.4 | Child price matrix (age + ordinal scenarios) | ✅ | migration `contract_child_price_rules`; `tests/commercial-resolver.test.ts` child cases |

## Phase 4/5 — adjustments & policies

| # | Criterion | State | Proof |
|---|---|---|---|
| 4 | Unified adjustment architecture + scopes + compatibility | ⬜ | scoped in data-map §D |
| 5 | Reusable cancellation/option/payment policies + stop-sale | ⬜ | scoped in data-map §D |

## Phase 6 — resolver

| # | Criterion | State | Proof |
|---|---|---|---|
| 6.1 | Deterministic candidate resolution order + ranking | ✅ | `tests/commercial-resolver.test.ts` |
| 6.1 | Equal specificity + priority → `pricing_conflict` (no arbitrary pick) | ✅ | resolver conflict test |
| 6.2 | Night calc: occupancy/child/board/tax/commission + trace | ✅ | resolver night tests |
| 6.3 | Currency: fixed/booking/check-in/business-date + snapshot | ✅ | `tests/commercial-resolver.test.ts` currency cases |
| 6.4 | Trusted server-authoritative write boundary | 🟡 | documented + resolver is pure/server-only; RPC binding of fingerprint/version = follow-up |

## Phases 7–14 — integration, UX, i18n

| # | Criterion | State |
|---|---|---|
| 7 | Reservation agency-driven defaults + atomic pricing create + Pricing tab rebuild | ⬜ |
| 8 | Repricing impact detection + date reconciliation | ⬜ |
| 9 | Posted-folio-first invoice reconciliation (deepened) | 🟡 (existing snapshot-first fallback preserved) |
| 10 | Modern pricing administration UX | ⬜ |
| 11 | Role-aware RLS/permission hardening for commercial tables | ✅ for the shipped tables — owner/manager writes on all new commercial tables AND on the pre-existing rate tables (incl. `age_bands`), `seed_rate_demo_data` locked down, `rates.manage` enforced in `rates.ts`. Permissions for phases not yet built remain deferred. |
| 12 | Audit timeline UI | 🟡 (`commercial_pricing_audit` table exists; UI = follow-up) |
| 13 | Migration/compatibility capability gate | 🟡 (additive + backfill done; capability probe = follow-up) |
| 14 | TR/DE/EN across all touched UI + errors | 🟡 (error dictionary TR/DE/EN done; UI phases not built) |

## Phase 15 — tests

- **Pure/unit (this PR):** `tests/child-ages.test.ts`,
  `tests/commercial-pricing-validate.test.ts`,
  `tests/commercial-resolver.test.ts`,
  `tests/commercial-pricing-migration.test.ts`.
- **PostgreSQL integration:** `supabase/tests/commercial_pricing.sql` +
  `tests/commercial-pricing-db.test.ts` — **skipped** unless
  `PMS_TEST_DATABASE_URL` + `psql` are present (documented; a skip is not a
  pass).
- **Browser/component acceptance:** ⬜ — deferred with the UI phases (7, 10).

## Review hardening (PR #137, round 2)

Merge-blocking issues from review, now fixed in this PR:

| # | Item | State | Proof |
|---|---|---|---|
| 1 | Remove duplicate rate_plans columns (reuse is_refundable/board_type_id/rate_type_id) | ✅ | migration; `tests/commercial-canonical-columns.test.ts`; CP1 |
| 2 | Safe multi-plan legacy backfill (≤1 default/agency, conflict recorded, index after backfill) | ✅ | real pre-migration upgrade harness in `commercial-pricing-db.test.ts` |
| 3 | Same-hotel composite FKs on every commercial ref + scope validation trigger | ✅ | CP2/CP10/CP11 |
| 4 | Owner/manager RLS on existing rate tables + `rates.manage` in rates.ts | ✅ | CP9/CP12; `rates.ts` |
| 5 | Trusted append-only audit (definer writer, no forged user_id, no direct write) | ✅ | CP7 |
| 6 | Child-rule contract isolation, hard scope, conflict, missing→typed, applies_per | ✅ | `tests/commercial-resolver.test.ts` |
| 7 | Draft-period exclusion + nullable occupancy (missing≠zero) + occupancy_rate_missing | ✅ | resolver tests; CP8 |
| 8 | Period hard scope + rate-plan/currency consistency | ✅ | resolver tests |
| 9 | Invalid explicit selection STOPS (no fallthrough) | ✅ | resolver tests |
| 10 | No fake zero quote — rate engine integrated or explicit delegation | ✅ | resolver tests |
| 11 | Real exchange policy + exact BigInt conversion | ✅ | resolver tests |
| 12 | Child-age count reconciliation + query-error handling | ✅ | `tests/child-ages.test.ts`, wiring test |
| 13 | Invoice fallback blocks on unknown ages; no empty draft | ✅ | wiring test |
| 14 | Contract restrictions enforced as typed restrictions | ✅ | resolver tests |
| 15 | Real upgrade harness + expanded DB cases (CP1..CP12) | ✅ | `commercial-pricing-db.test.ts` |

Still NOT in this PR (unchanged scope): Phase 4 adjustments, Phase 5 policies,
Phase 6.4 trusted save RPC, Phase 7 reservation integration/UI, Phase 8
repricing, Phase 9 folio deepening, Phase 10 admin UX, Phase 12 audit UI,
Phase 14 full UI i18n.

## Review hardening (PR #137, round 3)

| # | Item | State | Proof |
|---|---|---|---|
| 1 | Audit is internal + non-forgeable (no authenticated EXECUTE; entity/reservation validated; owner/manager; trusted `approve_agency_contract` wrapper) | ✅ | CP7 |
| 2 | `agency_commercial_profiles.default_contract_id` FK + agency-match trigger | ✅ | CP14 |
| 3 | Approved/active contracts require a price code (CHECK) | ✅ | CP13 |
| 4 | `age_bands` owner/manager writes; `seed_rate_demo_data` EXECUTE revoked | ✅ | CP16 |
| 5 | Authorized zero-price (reason+approver+approved_at), 0-amount requires approval, stale metadata cleared | ✅ | CP15 |
| 6 | Decimal-exact `convertCents` (string/scaled-BigInt, no float pass-through) | ✅ | `tests/commercial-resolver.test.ts` (boundaries) |
| 7 | Transactional invoice via `create_reservation_invoice_atomic` (all-or-nothing) | ✅ | CP17; `invoices.ts` |
| 8 | Rate-plan candidate trace preserves real tier/reason | ✅ | resolver tests |
| 9 | Typed child age-band error (no raw age leaked) | ✅ | resolver test |
| 10 | Contract scopes consumed by resolver, fail-closed | ✅ | resolver tests |

## Review hardening (PR #137, round 4)

| # | Item | State | Proof |
|---|---|---|---|
| 1 | Bulk invoice path uses the atomic RPC (no orphan draft, retryable) | ✅ | CP20; `tests/invoice-atomic-paths.test.ts` |
| 2 | Atomic invoice RPC validates every item server-side and **recomputes** `line_gross_cents` | ✅ | CP19 (kind, line mismatch, unknown field, quantity, description, currency, type, empty, foreign reservation) |
| 3 | Zero-price approval is server-stamped (`auth.uid()` + `clock_timestamp()`), forged metadata overwritten, cleared on disable | ✅ | CP15 |
| 4 | Canonical audited contract status transitions (trigger validates + audits every change, incl. direct manager updates) | ✅ | CP18 |
| 5 | Audit helper is wrapper-only — the misleading `service_role` grant is removed | ✅ | migration test; CP7 |
| 6 | Structural regression test: every reservation-invoice path uses the RPC | ✅ | `tests/invoice-atomic-paths.test.ts` (discovers paths, not hard-coded) |

Canonical contract state machine: `draft → approved|archived`, `approved →
active|archived`, `active → inactive`, `inactive → active` (only while the stay
window is still valid) `|archived`, `archived` terminal. Every successful
transition writes exactly one audit row; a rejected transition writes none.

## Production safety

- No historical migration modified. One new additive migration.
- No migration applied to production; no deploy. Backfills are idempotent and
  guarded. Booking engine + Google feed keep using generic (b2c-visible) plans.

## Review hardening (PR #137, round 5 / Part A)

| # | Item | State | Proof |
|---|---|---|---|
| A1 | Contract-status constraint matches the state machine (`draft`/`archived` may omit a price code) | ✅ | CP21 |
| A2 | Invoice line overflow: numeric product range-checked BEFORE the `::integer` cast; quantity scale ≤ 3; literal-length guard | ✅ | CP22 (max ±1e9 accepted, both overflows, precision, huge literal, non-integer total, malformed JSON) |
| A3 | Operation-level invoice idempotency on the canonical `pms_txn_idem_claim`/`_complete` registry | ✅ | CP23 + the concurrent-suite (6 parallel same-key calls → 1 invoice, 1 item, 1 completed claim) |
| A4 | Strict header allow-list, bounded text, control-character rejection, hotel-currency policy | ✅ | CP24 |
| A5 | Negative lines confined to `accommodation` (promotion/discount); `city_tax`/`food`/`extra` must be ≥ 0 | ✅ | CP24 |
| A6 | `zero_price_approved_by` FK → `auth.users` (no dangling actor) | ✅ | CP25 |
| A7 | Documentation drift corrected + machine-checked | ✅ | `tests/docs-consistency.test.ts` |

**Currency policy (documented):** a reservation invoice is always issued in the
hotel's own currency, so `create_reservation_invoice_atomic` requires
`header.currency = hotels.currency` rather than any regex-valid ISO code. The
dedicated credit-note flow is untouched (the RPC rejects `type != 'invoice'`).

**Idempotency semantics:** the key is required. A repeat returns the original
invoice id with `replay: true`; the same key with a different reservation or a
materially different payload raises `folio_idempotency_conflict`; a distinct key
legitimately creates a second invoice (no blanket per-reservation unique). A
failed transaction rolls the pending claim back, so a later retry with the same
key still succeeds. Bulk creation derives one batch id for the selection and a
stable `batch:reservation` child key, so retrying a batch replays what already
completed and continues with the rest.
