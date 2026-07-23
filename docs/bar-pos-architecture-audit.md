# Bar POS (`/bar-pos`) architecture & risk audit

Produced for PR #129, Phase 2. This is a truthful map of the **operational** POS
terminal as it exists today, plus a prioritized risk register that drives the
remaining phases. It deliberately keeps `/bar-pos` (operational) and `/pos`
(Quick Posting) as two separate products.

> Scope reality: this sandbox has **no throwaway PostgreSQL / Supabase**, so
> transactional financial RPCs and their DB integration tests can be *authored*
> (additive, unapplied) but cannot be *executed/verified* here. To avoid
> regressing a working, in-use terminal, this PR does not rewire the live order/
> settlement flow onto unverified RPCs. Findings that require that rewrite are
> recorded here and deferred with the blocker stated, per the task's
> "record the blocker and continue" rule.

## Routes & entry points

| Path | Kind | File |
|---|---|---|
| `/bar-pos` | server component (bootstrap loader) | `app/(pos)/bar-pos/page.tsx` |
| `/api/pos/charge` | external POS charge route (Bearer) | `app/api/pos/charge/route.ts` |
| `/pos` | Quick Posting (separate product) | `app/(app)/pos/page.tsx` |
| `/pos/checks/[id]` | legacy check detail (orphaned from nav) | `app/(app)/pos/checks/[id]/page.tsx` |

## Client components (`components/pos/bar/*`)

`bar-pos-app.tsx` (728 LOC) is the shell holding terminal state; screens:
`order-screen`, `active-order-panel`, `tables-screen` (1768 LOC — floor plan +
live table view), `payments-screen` (517), `room-charge-screen` (398),
`settings-screen` (419), `reports-screen` (231), `product-detail-screen`,
`stock-screen` (121), `reservations-screen`, `receipt-preview`, `primitives`,
`icons`.

## Server actions (`server/actions/pos.ts`) — persistence vs local state

| Action | Persists to DB? | Mechanism | Atomic? | Idempotent? |
|---|---|---|---|---|
| `quickOpenPosCheck` | yes → `pos_checks` INSERT | direct insert | single row | **no key** |
| `quickAddPosItemFromProduct` | yes → `pos_check_items` INSERT | direct insert; product reloaded server-side | per-line | no |
| `quickAddPosItemManual` | yes → `pos_check_items` INSERT | direct insert; **client-supplied unit_price + tax** | per-line | no |
| `quickUpdatePosItemQuantity` | yes → UPDATE | direct update | per-line | no |
| `quickRemovePosItem` | yes → DELETE | direct delete | per-line | no |
| `quickSettlePosCheck` (room) | yes → folio | `settle_pos_check_room_charge` RPC | **atomic (RPC)** | status-guarded |
| `quickSettlePosCheck` (cash/card) | yes → `pos_checks` UPDATE | direct update `.eq(status,'open')` | single row | status-guarded, **no payment row** |
| `quickMovePosCheck` | yes → `pos_checks.table_label` UPDATE | direct update | single row | no |
| `quickVoidPosCheck` | yes → `pos_checks.status='void'` | direct update | single row | no |
| `quickUpdatePosTheme` / `quickUpdatePosTableLayout` | yes → `hotels.settings` JSONB | direct update; role-gated owner/manager | single row | last-write-wins |
| `quickSyncBarMenu` | yes → seed defaults | `seedHotelDefaults` | best-effort | idempotent seed |

Floor-plan drag/resize/rotate mutate **React state**; persistence happens only
on an explicit layout save (`quickUpdatePosTableLayout`), which is last-write-
wins (no version/updated-at conflict check).

## Supabase tables & RPCs in play

- Tables: `pos_outlets`, `pos_tables`, `pos_checks`, `pos_check_items`,
  `folio_entries`, `payments`, `reservations`, `products`, `revenue_codes`,
  `departments`, `tax_rates`, `hotels.settings` (theme + floor layout JSON).
- RPCs: `settle_pos_check_room_charge` (atomic room settlement),
  `create_product_folio_charge` / `create_folio_charge` (Quick Posting +
  external route), registry idempotency helpers (`pms_txn_idem_*`).
- There is **no** `pos_check_items`-level transactional add/settle RPC — item
  writes are direct table calls.

## Check & settlement state

- Check status values in use: `open`, `settled`, `void` (no explicit
  `settling`). Settlement method: `room` | `cash` | `card`.
- Room settlement is atomic via RPC (claims the check + posts frozen folio lines
  or rolls back entirely). Cash/card settlement is a single guarded UPDATE.

## Risk register (severity ordered)

| # | Finding | Where | Phase | Status in this PR |
|---|---|---|---|---|
| R1 | **Raw DB error text leaked to the terminal UI** (`return { error: error.message }` in 7 spots) | `pos.ts` | 14/18 | **FIXED** (routed through `toSafeErrorMessage`) |
| R2 | Cash/card settlement writes **no `payments` ledger row** — reports reconcile only against settled checks, not payments | `settlePosCheckCore` | 5/11 | Documented; reconciliation module added (Phase 11); ledger write **deferred** (needs DB verification) |
| R3 | `quickAddPosItemManual` **trusts client `unit_price` + `tax_rate_percent`** on a financial line | `pos.ts` | 3/9 | Documented; not changed (legitimate operator "custom amount" on the operational terminal) — flagged for a role gate + server clamp in a follow-up |
| R4 | Multi-call item persistence is **non-atomic** (each add/update/remove is its own call) — a batch can partially save | `pos.ts` | 3 | **Deferred** — needs an atomic order RPC authored *and verified* against a DB |
| R5 | `quickOpenPosCheck` has **no idempotency key** and **no one-active-check-per-table** guard → duplicate checks on double-open | `pos.ts` | 4 | Deferred (needs DB: partial unique index / locked txn + integration test) |
| R6 | `pos_checks`/`pos_check_items` RLS is `is_hotel_member` for **all members incl. housekeeping** | migrations | 12 | Deferred (changing operational-table RLS without a DB to verify staff writes still pass is a regression risk) |
| R7 | Floor-plan save is **last-write-wins** (no version/updated-at conflict detection) | `quickUpdatePosTableLayout` | 8 | Documented |
| R8 | Split/merge check operations — verify existence & atomicity | `tables-screen` | 7 | To inspect |
| R9 | "Stock" screen truthfulness (real tables vs placeholder) | `stock-screen` | 10 | To inspect |
| R10 | Void/discount lack mandatory reason + audit trail | `pos.ts` | 6/13 | Documented |

## What is safe to land in THIS session (verifiable via typecheck/lint/build/unit)

- R1 raw-error leakage fix (pure server-action change).
- Phase 11 canonical reconciliation as a pure, unit-tested module.
- Phase 2 map (this document).

## What is deferred and why (honest blockers)

R2, R4, R5, R6, R8 (atomic RPCs, RLS on live operational tables, settlement
ledger, one-check-per-table) require authoring transactional SQL and driving it
against a **real database** to prove rollback / concurrency / no-regression
before it can be trusted on financial data. That database is not available in
this environment, and rewiring the working terminal onto unverified RPCs would
risk breaking an in-use system. These are specified here so a follow-up with a
throwaway Postgres (or `npx supabase db reset`) can implement + verify them,
migration-by-migration, without re-discovery.
