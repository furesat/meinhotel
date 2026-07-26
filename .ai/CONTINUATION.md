st: stable
phase: split
prior_merged: "Commercial foundation remains in supabase/migrations/20260724120000_commercial_pricing_core.sql under the merged PR title feat(pricing): add agency-contract commercial pricing foundation; this occupant work does not alter it."
last: "Phase 2 persists unnamed accompanying Adult/Child slots with nullable guest_id, preserves slot stay context, and reconstructs nullable guest IDs on reload without creating reservation_guests/stay_guests links."
chg:

- f: supabase/migrations/20260725150000_reservation_occupant_unnamed_slots.sql
  a: add
  n: "Additive nullable guest_id, partial non-null guest uniqueness, slot-key upsert, primary guest guard, and create RPC support for unnamed context rows."
- f: server/actions/reception.ts + lib/front-office/occupant-reload.ts
  a: fix
  n: "Quick-create forwards every active unnamed slot and reload exposes guestId as string|null."
- f: supabase/tests/reservation_occupant_context.sql + tests/occupant-reload.test.ts + tests/reservation-stay-sync.test.ts + tests/pms-reservation-integration.test.ts
  a: edit
  n: "Unnamed Adult 2/Child 1 persistence, context reload, no guest-link creation, and server-forwarding coverage."
vfy:

- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "725 pass / 0 fail / 71 skipped without PMS_TEST_DATABASE_URL."
- c: "npm run build"
  r: pass
- c: "PMS_TEST_DATABASE_URL='postgresql:///pms_test?host=/var/run/postgresql' npx tsx --test --test-name-pattern='occupant context: role/kind/order' tests/pms-reservation-integration.test.ts"
  r: pass
- c: "git diff --check"
  r: pass
next: ["Phase 3: enforce the complete modern SQL occupant payload contract with controlled typed errors while preserving deterministic legacy guest_id-only payloads.", "Phase 4: implement selection-aware primary nationality/contact state and DOM switching tests, then run the full verification matrix."]
avoid: ["Do not edit remotely applied-or-uncertain 20260725130000_reservation_occupant_context.sql; continue in additive migrations.", "Do not restore authenticated reservation_occupants write policies.", "Do not create reservation_guests or stay_guests rows for guest_id NULL slots.", "Do not apply migrations to the remote project from this environment."]
risk: "Remote status of 20260725120000 and 20260725130000 remains uncertain because this checkout has no configured Git/Supabase remote credentials; 20260725150000 is additive after 20260725140000."
seo: "No public route or metadata changed; protected reservation work has no SEO or sitemap impact."
pr: "Branch codex/harden-reservation-occupants; PR title fix(reservations): harden occupant context integrity."
