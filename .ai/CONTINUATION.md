st: stable
phase: split
prior_merged: "Commercial foundation remains in supabase/migrations/20260724120000_commercial_pricing_core.sql under the merged PR title feat(pricing): add agency-contract commercial pricing foundation; this security phase does not alter it."
last: "Phase 1 hardened reservation_occupants RLS so hotel members retain hotel-scoped SELECT access while direct authenticated INSERT/UPDATE/DELETE cannot mutate rows; authorized reservation SECURITY DEFINER RPCs remain functional."
chg:

- f: supabase/migrations/20260725140000_reservation_occupant_write_hardening.sql
  a: add
  n: "Additive follow-up removes every authenticated write policy and preserves only hotel-member SELECT; prerequisite fails fast when occupant context is absent."
- f: tests/pms-reservation-integration.test.ts
  a: edit
  n: "PostgreSQL 16 role matrix proves owner/manager/front_office RPC writes, all-role hotel-scoped reads, and no direct DML mutation."
vfy:

- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "PMS_TEST_DATABASE_URL='postgresql:///pms_test?host=/var/run/postgresql' npx tsx --test --test-name-pattern='occupant context: members can read' tests/pms-reservation-integration.test.ts"
  r: pass
- c: "git diff --check"
  r: pass
- c: "npm run build"
  r: pass
- c: "npm test"
  r: pass
  n: "724 pass / 0 fail / 71 skipped when PMS_TEST_DATABASE_URL is absent."
next: ["Phase 2: add nullable unnamed slots and partial guest uniqueness in a new additive migration, then update RPC persistence/reload and PostgreSQL tests.", "Phase 3: enforce the complete modern SQL occupant payload contract with controlled typed errors while preserving legacy guest_id-only payloads.", "Phase 4: implement selection-aware primary context/contact state and DOM switching tests, then run the full verification matrix."]
avoid: ["Do not edit remotely applied-or-uncertain 20260725130000_reservation_occupant_context.sql; continue in additive migrations.", "Do not restore authenticated reservation_occupants write policies.", "Do not apply migrations to the remote project from this environment."]
risk: "Remote status of 20260725120000 and 20260725130000 is uncertain because this checkout has no configured Git/Supabase remote credentials; 20260725140000 is therefore additive."
seo: "No public route or metadata changed; protected reservation work has no SEO or sitemap impact."
pr: "Branch codex/harden-reservation-occupants; phase-1 PR title fix(reservations): harden occupant context integrity."
