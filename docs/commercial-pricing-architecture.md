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
- `lib/reservation-pricing/commercial-save.ts` + `server/reservation-pricing/save.ts`
  + migration `20260730120000` — the immutable snapshot columns on
  `reservation_pricing` and the SECURITY DEFINER RPC
  `save_reservation_commercial_pricing`, which RECOMPUTES the authoritative total
  from the server-built nights (a caller-claimed total is ignored), enforces every
  night's `final = original + tax − discount`, requires an approval reason for a
  zero total, guards repricing with `expected_updated_at` optimistic concurrency,
  and freezes the snapshot — atomically.
- `components/front-office/pricing-preview.tsx` — the live preview in the Guest
  tab (stale-response guarded, per-child lines, old→new total, warnings).

**Remaining (follow-up):** wiring the explicit repricing-commit control + reception
quick-create preview to this layer, fusing the pricing save into
`create_pms_reservation`'s single transaction, and Phases 4/5/7–15. These are
scoped in the acceptance doc and are **not** claimed complete.
