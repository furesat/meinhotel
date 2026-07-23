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
| R3 | `quickAddPosItemManual` **trusts client `unit_price` + `tax_rate_percent`** on a financial line | `pos.ts` | 3/9 | **Resolved on the atomic path**: `save_pos_basket` manual lines are owner/manager only and derive tax/department from a chosen revenue code (no client %); `catalog_override` keeps product routing and overrides only the price. The legacy `quickAddPosItemManual` still trusts the client but is used only for settle-time service/discount and the pre-capability path — removed when its writes move to RPCs (see R6 plan) |
| R4 | Multi-call item persistence is **non-atomic** (each add/update/remove is its own call) — a batch can partially save | `pos.ts` | 3 | **Deferred** — needs an atomic order RPC authored *and verified* against a DB |
| R5 | `quickOpenPosCheck` has **no idempotency key** and **no one-active-check-per-table** guard → duplicate checks on double-open | `pos.ts` | 4 | Deferred (needs DB: partial unique index / locked txn + integration test) |
| R6 | `pos_checks`/`pos_check_items` RLS is `is_hotel_member` for **all members incl. housekeeping** → the `save_pos_basket` owner/manager gate is **not an absolute DB boundary** (direct-write bypass) | migrations | 12 | Documented in detail below with the full direct-write enumeration + a staged RPC-then-RLS plan; **not** tightened this phase (would break active open/add/update/void/settle flows without a DB to verify the replacement RPCs first) |
| R7 | Floor-plan save is **last-write-wins** (no version/updated-at conflict detection) | `quickUpdatePosTableLayout` | 8 | Documented |
| R8 | Split/merge check operations — verify existence & atomicity | `tables-screen` | 7 | To inspect |
| R9 | "Stock" screen truthfulness (real tables vs placeholder) | `stock-screen` | 10 | To inspect |
| R10 | Void/discount lack mandatory reason + audit trail | `pos.ts` | 6/13 | Documented |

## Manual-line authority vs. the direct-write bypass (R6, detail)

The complete-basket RPC `save_pos_basket` enforces **owner/manager-only** for
price-override (`catalog_override`) and arbitrary `manual` lines, and derives all
tax/department routing server-side. **This is an application-level gate on the RPC
path — it is NOT yet an absolute database boundary.**

Both operational tables still carry the original broad policy
(`202606210003_pos.sql`):

```sql
create policy "hotel members manage pos checks"      on public.pos_checks      for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "hotel members manage pos check items" on public.pos_check_items for all
  using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
```

So **any** hotel member — including `staff`, `front_office`, `accounting`,
`housekeeping` — can INSERT/UPDATE/DELETE these rows directly (via PostgREST with
the anon/authenticated key, or via the legacy direct-write server actions below),
setting an arbitrary `unit_price_gross_cents` / `tax_rate_percent` and bypassing
the RPC's owner/manager gate and its server-derived accounting entirely. The gate
is real for the atomic path; it is defeatable off that path until RLS is hardened.

### Every current direct write to `pos_checks` / `pos_check_items`

Enumerated so the follow-up can migrate each to a trusted `SECURITY DEFINER` RPC
before RLS is tightened (all in `server/actions/pos.ts`, all via the user's
authenticated client, all relying on the broad RLS above):

| Action (JSON + form variants) | Table | Op | Notes |
|---|---|---|---|
| `quickOpenPosCheck` / `openPosCheckAction` | `pos_checks` | INSERT | no idempotency, no one-check-per-table (R5) |
| `quickAddPosItemFromProduct` / `addPosItemFromProductAction` | `pos_check_items` | INSERT | legacy per-line; server reloads product |
| `quickAddPosItemManual` / `addPosItemManualAction` | `pos_check_items` | INSERT | **trusts client price + tax %** (R3) |
| `quickUpdatePosItemQuantity` / `updatePosItemQuantityAction` | `pos_check_items` | UPDATE | recomputes `line_gross` from stored unit price |
| `quickRemovePosItem` / `removePosItemAction` | `pos_check_items` | DELETE | — |
| `quickMovePosCheck` | `pos_checks` | UPDATE | `table_label` |
| `quickVoidPosCheck` / `voidPosCheckAction` | `pos_checks` | UPDATE | `status='void'` (no reason/audit — R10) |
| `settlePosCheckCore` (cash/card) | `pos_checks` | UPDATE | `status='settled'` (room path is the RPC) |
| `settlePosCheckCore` (service/discount) | `pos_check_items` | INSERT | via `quickAddPosItemManual` at settle time |

Atomic/trusted paths already off direct writes: `add_pos_product_items`,
`save_pos_basket` (item inserts), `settle_pos_check_room_charge` (room folio).

### Planned migration/refactor to remove the bypass (next phase — NOT this one)

1. Author `SECURITY DEFINER` RPCs for the remaining mutations (open check with
   idempotency + one-active-check-per-table, add/override/manual item — folded
   into `save_pos_basket` — update qty, remove, move, void-with-reason, cash/card
   settle-with-ledger), each with `has_hotel_role` gates matching the intended
   permission model (manual/override/void/settle = owner/manager; catalog
   add/update/remove = operational roles).
2. Rewire every server action + the terminal onto those RPCs (delete the direct
   `.insert/.update/.delete` calls).
3. **Only then** replace the `for all` member policies with SELECT-only for
   members + no direct write (writes go exclusively through the definer RPCs),
   verified on a throwaway Postgres so no operational flow regresses.

RLS is intentionally **not** tightened in this phase: doing so before step 2
would break the active open/add/update/remove/void/settle flows (they write
directly today), and there is no disposable database here to prove the
replacement RPCs preserve behaviour first.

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
