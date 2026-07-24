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
| 3.1 | Contract applicability scopes | 🟡 | `agency_contract_scopes` + contract constraint columns; full scope UI = follow-up |
| 3.2 | Contract rate periods (date-ranged occupancy) | ✅ | migration `contract_rate_periods`; resolver night-calc tests |
| 3.3 | Contract rules (weekdays, min/max, release, prepayment) | 🟡 | columns present; enforcement in resolver = partial (validity + occupancy done; weekday/CTA/CTD = follow-up) |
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
| 11 | Role-aware RLS/permission hardening for commercial tables | 🟡 (member-scoped now; role-aware = follow-up) |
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

## Production safety

- No historical migration modified. One new additive migration.
- No migration applied to production; no deploy. Backfills are idempotent and
  guarded. Booking engine + Google feed keep using generic (b2c-visible) plans.
