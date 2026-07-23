st: stable
phase: split
last: "Completed phase 1 reservation-pricing foundation: pricing snapshot tables, audit table, idempotent night-posting RPC, pure cents distribution helpers, rate-plan field plumbing, and regression tests."
chg:
- f: supabase/migrations/202607230001_reservation_pricing_snapshot.sql
  a: add
  n: "adds reservation_pricing, reservation_night_prices, pricing audit, tenant-safe RLS/read policies, totals recalculation, and idempotent accommodation-night posting RPC"
- f: lib/reservation-pricing/calculate.ts
  a: add
  n: "pure integer-cents nightly snapshot builders, manual-total proportional/equal distribution with exact rounding, percentage/fixed/free-night discount helpers"
- f: lib/auth/permissions.ts
  a: edit
  n: "adds reservation pricing/override/discount permission keys aligned to existing owner/manager/front-office model"
- f: lib/validations/reservations.ts
  a: edit
  n: "accepts rate_plan_id on reservation create/update validation"
- f: server/actions/reservations.ts
  a: fix
  n: "passes submitted rate_plan_id into PMS reservation RPC instead of null"
- f: components/front-office/reservation-form.tsx
  a: edit
  n: "adds rate-plan selection to reservation create/edit form"
- f: components/front-office/reservation-detail.tsx
  a: edit
  n: "threads rate-plan options into embedded reservation editor"
- f: app/(app)/reservations/page.tsx
  a: edit
  n: "loads active rate plans and includes rate_plan_id in reservation rows"
- f: tests/reservation-pricing.test.ts
  a: add
  n: "covers automatic/manual snapshot modes, rounding, night override representation and core discount helpers plus migration guard"
vfy:
- c: "npx tsx --test tests/reservation-pricing.test.ts"
  r: pass
next:
- "Phase 2: add server actions/RPCs for saving complete pricing snapshots from the reservation Pricing tab, including automatic quote loading and posted-night correction handling."
- "Phase 3: replace the Pricing tab UI with the full editable nightly grid, discount controls, posting controls and DE/EN/TR copy."
- "Phase 4: change invoice creation to prefer posted accommodation entries then reservation_pricing snapshots before rate-engine fallback."
- "Phase 5: add date-change reconciliation and night-audit orchestration tests/RPCs."
avoid:
- "Do not claim the full requested end-to-end feature is complete; this pass intentionally stopped at a stable database/domain foundation because the scope is broad and financial-risky."
- "Do not mutate posted folio entries; corrections must be append-only in later phases."
