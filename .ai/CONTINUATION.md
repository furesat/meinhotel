st: stable
phase: occupant-integrity-primary-mobile
prior_merged: "Fresh cut off origin/main after merged PR #138 (contextual reference actions + PATCH-safe reference mutations + reusable GuestPicker + occupancy-first slots + DOM harness). The earlier commercial work — merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation', last additive migration 20260724120000_commercial_pricing_core.sql — is untouched by this branch."
last: "fix(reservations): persist occupant context and complete primary guest flow. The merged create path reduced an existing accompanying guest to { guest_id } and wrote every non-primary occupant as an ACCOMPANYING adult with a NULL age — slot/role/kind/order/child-age/stay-nationality all discarded, so a saved reservation could not reload into Adult 1/Adult 2/Adult 3/Child 1/Child 2. This branch persists that context end to end and finishes the primary flow."
work:
- "MIGRATION 20260725130000_reservation_occupant_context.sql (additive, forward-only, NOT applied to prod): new reservation_occupants table (role primary/accompanying, kind adult/child, ordinal, stable slot_key, child age_at_checkin, stay-context nationality/date_of_birth + primary stay phone/email) with DB constraints (allowed roles/kinds, non-neg ordinal, valid age, one-primary-per-reservation partial unique, unique slot, unique guest, slot-format check, same-hotel composite FKs) + RLS (member read/write, mirrors reservation_guests) + guests unique(hotel_id,id). create_pms_reservation KEEPS its 19-arg signature (recreated VERBATIM from 20260721160000 + occupant-context persistence). pms_rebuild_reservation_stay recreated VERBATIM from 202607170004 (registration-lock/DRAFT/archive logic intact) + a final pass mirroring kind/age onto stay_guests (CHILD only with a known age → child-age constraint safe). Deterministic backfill (primary→adult-0, accompanying→ordered adult; child ages NEVER invented). Idempotent."
- "STRICT PAYLOAD lib/front-office/occupant-payload.ts: rejects UNKNOWN keys (exact 8-key contract), leading-zero/negative slot indexes, kind mismatch, duplicate slot/guest, bad uuid/dob/age; validateOccupantSlots enforces the EXACT legal accompanying set for the declared occupancy (adults=3,children=2 → adult-1,adult-2,child-0,child-1); adult-0 (primary) rejected as accompanying. The client now submits EVERY active slot once (unnamed slot = null guest)."
- "TYPED OCCUPANT ERRORS lib/front-office/occupant-errors.ts: occupant_guest_not_found / occupant_cross_hotel / occupant_duplicate / primary_as_additional / occupant_count_mismatch / occupant_slot_invalid / occupant_slot_missing / occupant_unknown_field / occupant_name_required / child_age_missing / occupant_context_invalid → safe TR/DE/EN messages (reference i18n occupantErrors group) naming the human slot (Adult 2 / Child 1); no UUID/SQL/table leak."
- "SERVER server/actions/reception.ts: collectAdditionalGuests now strict-parses, exact-slot-validates, rejects primary-as-additional BEFORE the RPC, verifies each occupant guest exists in THIS hotel via the RLS-scoped client (not picker results), and maps each occupant to slot/kind/ordinal/child-age + stay nationality/dob. Primary nationality + optional contact ride p_guest as STAY context (never overwrites an existing profile). guest-lookup.ts GUEST_COLUMNS + ReceptionGuestRow gain date_of_birth; updateReceptionGuest PATCHes ONLY presented fields (nationality/dob optional). transactions.ts PmsAdditionalGuest gains slot_key/kind/ordinal/age_at_checkin; PmsGuestInput gains stay_phone/stay_email."
- "CLIENT: guest-picker.tsx is CONTEXT-AWARE (GuestPickerContext {kind, showNationality, showDateOfBirth, showContact}) — child editor = name+nationality+DOB, accompanying adult = name+nationality (no phone/email), primary = required-field-aware create; pencil = explicit profile edit PATCHing only presented fields; date_of_birth prefilled from profile; imperative handle (focus/openCreate) + onCommitted + requiredFields. reservation-occupants.tsx = REAL pre-reduction confirmation state machine (committed vs requested occupancy; a lossy reduction keeps the count, keeps slots visible, names affected occupants, reverts the parent inputs; Cancel keeps all, Confirm commits + drops; NO window.confirm) and submits the all-slots strict payload with derived child age. PRIMARY CONVERGENCE: new primary-guest-picker.tsx (thin forwardRef wrapper over the SAME GuestPicker) — canonical primary_guest_id contract, early nationality (primary_nationality), optional collapsed contact (primary_phone/email, prefilled, clearable, preserved) — replaces reception-screen's GuestCombobox (removed) as Adult 1. SelectedGuest gains date_of_birth."
- "RELOAD lib/front-office/occupant-reload.ts (read-only): reconstructOccupants sorts persisted rows into Adult 1 (primary)/Adult 2/Child 1 with role/kind/order/guest/age/nationality/dob — proof a saved reservation reloads from persisted context, not React state."
scope_deferred_ok:
- "editing occupants on an EXISTING reservation (load-into-form) — this PR persists on create; the reload helper + reservation_occupants make the loader a straightforward follow-up."
- "full reservation/pricing-form rebuild + commercial pricing preview/contract integration."
mobile: "Occupant fields/buttons use 44px targets (h-11/min-h-11); slots stack (grid, sm: breakpoints only); the reduction dialog is a custom in-flow alertdialog (no native confirm). GuestPicker editor Escape closes the editor first (stopPropagation) before the reservation dialog. jsdom cannot measure layout; class-level targets asserted, visual sheet polish is incremental."
verify:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "724 pass / 0 fail / 70 skipped (DB suites skip without PMS_TEST_DATABASE_URL)"
- c: "npm run build"
  r: pass
- c: "git diff --check"
  r: pass
- c: "PMS_TEST_DATABASE_URL=… npm test (disposable PostgreSQL 16, run as unprivileged pguser)"
  r: pass
  n: "reservation_occupant_context.sql O1–O7 + every existing PMS/authz SQL suite green after the RPC recreations; pms_rebuild_reservation_stay rebased on 202607170004 (NOT 202607170003) so registration-lock/DRAFT tests stay green"
migrations: "ADD 20260725130000_reservation_occupant_context.sql. Owner applies it MANUALLY in the Supabase SQL editor AFTER 202607170002/03/04 and 20260721160000. Idempotent, PG16/17-safe. NOT applied to production by this branch."
existing_migration_state:
- "20260725120000_reference_definitions_admin_rls.sql (from merged PR #138): present locally; remote-applied state UNCERTAIN from this environment (no privileged prod connection; owner applies manually). This branch does not apply or modify it."
db_target:
- "project ref kfyollhoxqgdbseptnjg (meinhotel, eu-west-1) — the ONLY project; backs the deployed app. This task did NOT touch prod; all DB proof ran on a disposable local PostgreSQL 16."
next:
- "load an EXISTING reservation's occupants into the quick form (read reservation_occupants via a server reader + reconstructOccupants; edit/persist through the same strict payload)."
- "commercial pricing preview from persisted child ages (childPricingAges already reconstructable from reservation_occupants)."
- "mobile bottom-sheet polish for the guest search/editor when the keyboard is up (browser-verified)."
avoid:
- "Do NOT rebase pms_rebuild_reservation_stay or create_pms_reservation on an OLDER migration — the authoritative bodies are 202607170004 (rebuild) and 20260721160000 (create). Recreate from those + additions only."
- "Do NOT change create_pms_reservation's 19-arg signature — extend the p_additional_guests / p_guest JSON interpretation instead."
- "Do NOT write occupant stay-context nationality/dob/contact onto an EXISTING guest profile — they belong on reservation_occupants."
- "Do NOT invent a child's age; an unknown age stays NULL and the occupant stays ACCOMPANYING in stay_guests."
pr: "Branch claude/occupant-integrity-primary-mobile off origin/main; PR title 'fix(reservations): persist occupant context and complete primary guest flow'. Not merged, not deployed, no migrations applied to prod."
