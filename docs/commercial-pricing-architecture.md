# Commercial Pricing Architecture

Status: **living document** — updated per phase. Last: 2026-07-24.

This describes MeinHotel's commercial pricing core: how a reservation price is
_derived from_ the commercial configuration (agency → price code → contract →
rate period → occupancy/child matrix → supplements/discounts → policy → tax/
commission → currency → nightly snapshot), and never the other way round.

## 0. Prime principle

> **Automatic reservation pricing must not originate inside the reservation.**

The reservation is a **consumer** of the commercial configuration. It may
override the derived result manually (audited), but a manual override never
mutates the agency, price code, or contract it was derived from. The nightly
snapshot (`reservation_night_prices`) is the **frozen result ledger**, not the
source of truth.

## 1. The commercial chain

```
Agency (agencies + agency_commercial_profiles)
  → agency defaults (default price code, contract, board, market, currency…)
    → linked Price Code (rate_plans, via rate_plan_agencies)
      → valid Contract (agency_contracts: status + sales/stay validity)
        → Contract period/rate row (contract_rate_periods, date-ranged)
          → occupancy + child matrix (period occupancy cols + contract_child_price_rules)
            → supplements + discounts (pricing_adjustment_rules)  [Phase 4]
              → cancellation/payment policy (pricing_policies)     [Phase 5]
                → taxes + commission (tax_rules + price-code commission)
                  → currency conversion (exchange-rate policy)
                    → nightly reservation snapshot (reservation_night_prices)
```

Each arrow is a **deterministic, server-side** step owned by the resolver
(`lib/commercial-pricing/*`), not by React components or ad-hoc server actions.

## 2. Entity map (see data-map for columns)

Reused (evolved) — ADR-001:

- `rate_plans` = **Price Code / Rate Code**. Gains commercial columns + a group
  (`rate_plan_groups`) and a many-to-many agency link (`rate_plan_agencies`).
- `agencies` = commercial partner. Gains a normalized
  `agency_commercial_profiles` satellite (defaults, accounting, credit, quota).
- `rate_calendar` = hotel daily rates (price source `hotel_daily`).
- `age_bands`, `child_pricing_rules`, `occupancy_pricing_rules`, `tax_rules`,
  `promotion_rules` — existing rate-engine inputs, still valid.

New:

- `rate_plan_groups` — price-code grouping.
- `rate_plan_agencies` — price-code ↔ agency M2M (default/priority/validity).
- `agency_commercial_profiles` — 1:1 agency commercial defaults + accounting.
- `agency_contracts` — first-class contract (status, sales/stay validity,
  commission, currency, priority).
- `agency_contract_scopes` — normalized applicability (market/nationality/room/
  board/rate-type/source restriction rows).
- `contract_rate_periods` — date-ranged occupancy rate rows (single/double/…/
  extra-bed/extra-adult).
- `contract_child_price_rules` — ordinal + age-band child matrix.
- `commercial_pricing_audit` — append-only audit of commercial config +
  reservation-pricing events.
- (Phase 4) `pricing_adjustment_rules` + scope/compatibility.
- (Phase 5) `pricing_policies` (cancellation/option/payment) + `stop_sale_rules`.

## 3. The resolver (`lib/commercial-pricing/`)

Pure, deterministic, DB-agnostic — mirrors `lib/rate-engine/calculateQuote.ts`.
It receives already-loaded commercial data (loaded by a thin trusted server
layer) and returns a **quote + trace**. Files:

- `types.ts` — resolver input/candidate/result/trace types.
- `resolver.ts` — candidate resolution + deterministic ranking + conflict
  detection (`resolveCommercialCandidate`).
- `night-calc.ts` — per-night contract-rate selection, occupancy scenario,
  child classification/ordinal, board supplement, tax, commission, currency
  (`calculateContractNight`, `calculateCommercialQuote`).
- `child-matrix.ts` — age-band + ordinal child classification.
- `currency.ts` — exchange-rate policy resolution + snapshot.
- `errors.ts` — typed `CommercialPricingError` (TR/DE/EN, never raw SQL).
- `trace.ts` — explainable trace assembly.

### 3.1 Candidate resolution order (deterministic)

1. Explicitly selected **valid** contract (override).
2. Agency **default** valid contract.
3. Agency-linked valid contracts.
4. Agency-linked price codes **without** a specific contract.
5. Generic/public rate plans — only when the request permits (no agency, or
   agency allows public fallback).
6. `no_price` result.

### 3.2 Ranking (within a tier)

Ordered lexicographic key, most-specific first:
exact agency → exact contract → exact room type → exact board → exact rate type
→ exact market → exact nationality → explicit channel/source → sales validity →
stay validity → priority (desc) → approved/active. **Equal specificity + equal
priority → `pricing_conflict`** (both candidates surfaced to management; the
resolver never arbitrarily picks one).

### 3.3 Night calculation

For each stay date `[check_in, check_out)`: pick the contract-rate period row
covering the date, resolve the occupancy scenario (single/double/triple/quad,
extra adult, extra bed), classify each child (age band + ordinal → child rule),
add board supplement, apply automatic + selected manual adjustments, tax,
commission, and convert currency. Emits a night trace listing selected agency/
contract/price-code/period/occupancy, child classifications, applied + rejected
rules with reasons, discounts, supplements, taxes, commission, exchange source/
date, restrictions, and the final foreign + local amount.

## 4. Trusted write boundary (Phase 6.4)

The browser sends **intent only** (reservation/agency/contract/price-code IDs,
room/board/occupancy, selected promotion IDs, manual-override intent). It never
sends money that the server trusts. The server:

1. reloads **all** commercial data from the DB,
2. runs the resolver,
3. persists a snapshot bound to source config IDs + config versions +
   calculation fingerprint + quote timestamp + resolver version.

A malicious direct RPC caller therefore cannot claim an arbitrary automatic
price as a "contract price" — the server recomputes and the snapshot records the
fingerprint of the recomputation. Manual overrides are a separate, permissioned,
audited path that preserve the original automatic amount alongside the override.

## 5. Currency (Phase 6.3)

Money is **integer cents**; percentages/exchange rates are bounded numerics.
Exchange-rate policy per price code/contract: `booking_date`, `check_in_date`,
`business_date`, or `fixed`. The snapshot freezes foreign currency + amounts +
rate value + rate type + rate date + local currency + local amounts. A later
exchange-rate change never mutates a confirmed reservation.

## 6. Permissions (Phase 11)

New permission keys extend `lib/auth/permissions.ts` and are mirrored in RLS/
RPC role checks: `rates.*`, `contract.*`, `agency.*`,
`reservation.pricing_*`, `reservation.reprice`, `pricing.audit_read`. Writes to
commercial tables are role-aware and fail-closed; SECURITY DEFINER functions fix
`search_path`, check role + tenant, revoke from public/anon, and grant narrowly.

## 7. Implementation status

See `.ai/CONTINUATION.md` for the live per-phase status and
`docs/commercial-pricing-acceptance.md` for the acceptance matrix. Earlier PRs
delivered: ADR + docs, Phase 1.1 child-pricing correctness, Phase 1.2/1.6
validation hardening, the Phase 2/3 additive data model, and the Phase 6 pure
resolver with unit tests.

**Reservation integration (this PR).** The trusted server layer that connects the
resolver to reservations now exists:

- `lib/reservation-pricing/pricing-input.ts` — the ONE canonical reservation →
  resolver input builder. Child ages come from persisted occupant context in
  stable slot order; a missing child age blocks with a slot-named typed error.
- `server/reservation-pricing/commercial-data.ts` — trusted loader mapping every
  commercial table into the resolver's data shape (degrades to empty on an
  un-migrated hotel).
- `server/actions/reservation-pricing-preview.ts` — authoritative preview used by
  the reservation edit panel: resolves room type, builds the input, loads config,
  runs `calculateCommercialQuote`, returns a safe typed preview. Never trusts a
  browser total.
- `server/reservation-pricing/commit.ts` — THE canonical commit command. It
  **reloads** the reservation, room type, occupants + child ages, agency /
  contract / rate plan / board and the commercial configuration from the database,
  runs the quote on the server, builds the payload on the server, and persists it.
  The browser submits **intent only** (reservation id, an explicitly chosen
  contract, confirm flag, free-stay approval reason) — never nights, a snapshot or
  any amount.
- `components/front-office/pricing-preview.tsx` — the live preview in the Guest
  tab (stale-response guarded, per-child lines, old→new total, warnings) plus the
  explicit **confirm-the-new-price** commit control.

### 7.1 Trust boundary (migration `20260731120000`)

The pricing commit is reachable **only** from the trusted server path:
`pms_commit_reservation_pricing_internal` is revoked from `public`, `anon` and
`authenticated` and granted to `service_role` alone; the actor is passed
explicitly and its hotel role re-checked inside the function. The earlier
browser-callable `save_reservation_commercial_pricing` has been **dropped**.
(Consequence: pricing commit requires `SUPABASE_SERVICE_ROLE_KEY`; without it the
UI reports `pricing_commit_unavailable` instead of silently trusting the client.)

The database re-validates every persisted fact rather than believing the caller:
night dates must cover the stay **exactly** (no missing/duplicate/extra),
per-night `final = original + tax − discount`, same-hotel agency/contract/rate
plan, currency + positive exchange rate, the snapshot total against the nights,
and **child ages re-derived from `reservation_occupants`**. The calculation
fingerprint is computed in the database, never accepted. Posted nights **block**
repricing (`PT432`) so a header/snapshot is never swapped underneath folio
history.

### 7.2 Snapshot semantics (corrected)

`reservation_pricing_snapshots` is **append-only and versioned**: every commit
inserts one immutable row. `reservation_pricing` is the *current header* pointing
at `current_snapshot_id` / `snapshot_version`; concurrency is checked on that
version. The earlier wording — an "immutable snapshot" that was in fact updated
in place with history only in the audit table — was wrong and has been replaced
by this real append-only model.

Append-only is enforced by a **row-level trigger** (migration `20260801120000`),
not by RLS: `service_role` bypasses RLS, so policies alone could not stop the
trusted path itself from rewriting history. The trigger binds every caller —
including `service_role` and the table owner:

- `UPDATE` → always rejected (`PT433`).
- `DELETE` → rejected, except the `ON DELETE CASCADE` cleanup that runs when the
  owning reservation is deleted (a snapshot dies with its reservation, never
  alone).
- `INSERT` → only from inside the internal commit, which raises a
  transaction-local guard flag around its single insert.

Browser roles additionally hold no `INSERT/UPDATE/DELETE` privilege at all.

### 7.2.1 Stay nationality

Contract scoping uses the **stay** nationality of the primary occupant
(`reservation_occupants` adult-0 / role `primary`), not the guest profile. A guest
whose passport says TR can stay on a DE-scoped contract, and the reservation is
priced by the stay. The profile is consulted only as a legacy fallback for
reservations created before occupant context existed.

### 7.3 Atomic create (wired)

`pms_create_reservation_with_pricing_internal` performs reservation creation,
occupant context and the pricing commit **in one transaction** (a function body is
atomic), so a pricing rejection rolls the reservation back.

The reception quick-create screen now uses it: `createReceptionReservation`
resolves the quote server-side from the same occupant slots the call persists —
which is what makes the commit's "child ages must come from
`reservation_occupants`" check a closed loop — and then commits everything
atomically. The plain create path remains for reservations with no commercial
price configured (no room type, or `no_price`).

Two guards sit on that path:

- **Preview↔commit agreement.** The form echoes the total the operator was shown;
  the server compares it with its own recomputation and rejects a divergence with
  `pricing_changed`. The echo is an assertion, never a source of truth — the money
  is always recomputed.
- **Manual price is policy-gated.** A manual price is honoured only when the hotel
  enables it (`resManualPriceActive` and not `resDisableManualPrice`, read by
  `readPricingPolicy`, which fails closed). Otherwise it is refused with
  `manual_price_not_allowed` — a manual price is a deliberate override, never a
  silent fallback when automatic pricing declines.

**Remaining (follow-up):** a coherent adjustment flow for repricing *after* nights
are posted (today it is correctly blocked), surfacing the manual-price override in
the UI when policy allows it, and Phases 4/5/7–15. These are scoped in the
acceptance doc and are **not** claimed complete.
