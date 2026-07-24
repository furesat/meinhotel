# ADR-001 — Price Code / Rate Code is the evolved `rate_plans` entity

- Status: **Accepted**
- Date: 2026-07-24
- Scope: commercial pricing core (agency contracts, rate codes, resolver)
- Supersedes: nothing — this is the first commercial-pricing ADR

## Context

The MeinHotel PMS already ships a working `rate_plans` entity. Repository
analysis (see `docs/commercial-pricing-data-map.md`) shows `rate_plans` is
wired into **six** load-bearing subsystems today:

1. `rate_calendar` — every daily rate row references `rate_plan_id`.
2. Booking engine — `lib/booking/search.ts` resolves public plans and
   `planAvailableForAgency(...)` enforces public/private separation.
3. Google Hotels ARI feed — `lib/google-hotels/ari.ts` snapshots per plan.
4. Reservations — `reservations.rate_plan_id` composite same-hotel FK.
5. Invoice rate-engine fallback — `resolveStayAccommodation(...)` prices from a
   plan + calendar.
6. Reservation pricing snapshots — `reservation_pricing.rate_plan_id`.

The Elektra parity target calls this concept a **"Price Code" / "Rate Code"**
(Fiyat Kodu). The task asked whether to (a) evolve `rate_plans` into that
commercial entity or (b) introduce a competing top-level `rate_codes` table.

## Decision

**Evolve `rate_plans` into the commercial Price Code / Rate Code entity.**
Do **not** introduce a second competing top-level rate-code table.

Concretely:

- `rate_plans` gains commercial columns (group, commercial name, currency,
  price source, commission, tax behaviour, child age boundaries, exchange-rate
  policy, visibility flags, markup) — additive, all nullable/defaulted so every
  existing row stays valid.
- A new `rate_plan_groups` table groups price codes.
- A new `rate_plan_agencies` link table replaces the single
  `rate_plans.agency_id` with a proper many-to-many assignment. The legacy
  `agency_id` column is **kept and backfilled** into the link table, marked
  deprecated, and is no longer the primary resolver input.
- Contracts (`agency_contracts`) reference a price code via
  `contract_rate_plan_id → rate_plans.id`; they do not invent a parallel code.
- Reservations keep using `rate_plan_id`. No `rate_code_id` column is added, so
  there is never ambiguity about which column a reservation consults.

## Why not a separate `rate_codes` table

Introducing `rate_codes` would create an **architectural contradiction**: two
top-level concepts (`rate_plans` vs `rate_codes`) both claiming to be "the rate
a reservation is sold on". Every one of the six integrations above would have to
choose, migrate, or dual-write. `reservations` would carry both `rate_plan_id`
and `rate_code_id` with no deterministic rule for which wins — exactly the
"two ambiguous concepts" the task forbids. The analysis found **no** capability
`rate_plans` structurally cannot absorb; the missing pieces are all additive
attributes, not a different identity. The bar set by the task ("a separate
`rate_codes` table may only be introduced if repository analysis proves reuse
would create an architectural contradiction") is therefore **not** met — reuse
is the contradiction-free path.

## Consequences

- **Positive:** one rate-code identity; existing calendar/booking/Google/
  reservation/invoice wiring keeps working unchanged; backfill is additive; the
  resolver has a single `rate_plans` row to rank.
- **Negative / managed:** `rate_plans` grows wide. Mitigated by moving the
  richest commercial state (agency defaults, contract terms, child matrix) into
  dedicated satellite tables (`agency_commercial_profiles`, `agency_contracts`,
  `contract_rate_periods`, `contract_child_price_rules`) rather than piling
  every column onto `rate_plans`.
- **Migration safety:** `agency_id` stays for one release as a compatibility
  shadow; resolver reads `rate_plan_agencies`. A later cleanup migration can
  drop `agency_id` once nothing reads it.

## Naming

Internal identifier stays `rate_plan` / `rate_plan_id` (no rename — a rename
would touch all six integrations for zero functional gain). The **UI label** is
localised as "Price Code / Fiyat Kodu / Preiscode" via i18n. Enum/column names
remain English per project convention.
