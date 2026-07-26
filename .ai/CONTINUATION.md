st: stable
phase: split
prior_merged: "Commercial foundation remains in supabase/migrations/20260724120000_commercial_pricing_core.sql under the merged PR title feat(pricing): add agency-contract commercial pricing foundation; occupant hardening does not alter it."
last: "Phase 3 adds PostgreSQL-native modern occupant validation with controlled tokens for exact slots, slot shape, duplicates, primary separation, tenant ownership, and child values while retaining deterministic legacy guest_id-only/name-only behavior."
chg:

- f: supabase/migrations/20260725160000_reservation_occupant_sql_integrity.sql
  a: add
  n: "Internal validator and create-RPC recreation enforce modern context independently of TypeScript; legacy payloads without slot context bypass only the modern exact-slot contract."
- f: lib/reservations/transactions.ts
  a: fix
  n: "Controlled occupant SQL tokens override shared PT400 and map to typed, non-SQL-facing errors."
- f: supabase/tests/reservation_occupant_context.sql + tests/pms-reservation-integration.test.ts + tests/reservation-transactions.test.ts
  a: edit
  n: "PostgreSQL matrix covers kind/prefix/ordinal/leading-zero/primary/count/duplicate/cross-hotel/child validation plus legacy deterministic slots; wrapper token mapping covered."
vfy:

- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "726 pass / 0 fail / 71 skipped without PMS_TEST_DATABASE_URL."
- c: "npm run build"
  r: pass
- c: "PMS_TEST_DATABASE_URL='postgresql:///pms_test?host=/var/run/postgresql' npx tsx --test --test-name-pattern='occupant context: role/kind/order' tests/pms-reservation-integration.test.ts"
  r: pass
- c: "PMS_TEST_DATABASE_URL='postgresql:///pms_test?host=/var/run/postgresql' npx tsx --test --test-name-pattern='migrations apply from a clean' tests/pms-reservation-integration.test.ts"
  r: pass
- c: "git diff --check"
  r: pass
next: ["Phase 4: implement selection-aware primary nationality/contact state, primary_contact_enabled submission gating, server enforcement, and Guest A to Guest B DOM tests; then run the final full verification matrix and report requested SHAs/counts/statuses."]
avoid: ["Do not edit remotely applied-or-uncertain 20260725130000_reservation_occupant_context.sql; continue additively.", "Do not restore authenticated reservation_occupants write policies.", "Do not create guest links for guest_id NULL slots.", "Do not loosen the modern exact-slot contract to accommodate malformed context payloads.", "Do not apply migrations remotely from this environment."]
risk: "Remote status of 20260725120000 and 20260725130000 remains uncertain because this checkout has no configured Git/Supabase remote credentials; 20260725160000 is additive after 140000/150000."
seo: "No public route or metadata changed; protected reservation work has no SEO or sitemap impact."
pr: "Branch codex/harden-reservation-occupants; PR title fix(reservations): harden occupant context integrity."
