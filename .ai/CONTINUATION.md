st: stable
phase: contextual-reference-actions
prior_merged: "This branch is a fresh cut off main after the merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation' (whose last additive migration was 20260724120000_commercial_pricing_core.sql). The present task adds NO migration and does not revisit that commercial-pricing work."
round6: "Reusable GuestPicker + occupancy-first guest slots in PR #138: components/front-office/guest-picker.tsx = ONE slot-capable guest selector (search/select/create/edit/clear/full-card, similar-guest dup handling, safe errors) with INJECTED adapters (guest-picker-adapters.ts = real actions) so it imports no server action → DOM-testable. reservation-occupants.tsx wires GuestPicker into every accompanying slot (Adult2/Child1) + ISO nationality (getCountryOptions) + child DOB/derived-age, ALWAYS VISIBLE after occupancy (out of 'more'); old plain-input OccupantSlots removed. Structured occupants JSON payload (occupant-payload.ts, strict parse+validate, no 4-cap up to MAX_OCCUPANTS=20) links existing guests by id in the existing atomic RPC (create_pms_reservation already takes arbitrary jsonb array); server collectAdditionalGuests parses it; legacy additional_1..4 still accepted. Reduction = retention + custom naming confirmation (remove-permanently) + restore. SelectedGuest carries nationality (additive; slot prefill, profile not rewritten). DOM harness tests/helpers/{jsdom-env,dom}.ts (jsdom set up BEFORE react-dom + @testing-library/react + global React for classic JSX); 13 DOM tests (guest-picker 6 + reservation-occupants 7). jsdom/@testing-library devDeps added. REMAINING (honest): primary unified onto GuestPicker (still GuestCombobox), primary phone/email collapsible, child DOB prefill from existing guest, existing-reservation edit loading, mobile sheets, per-occupant stay_guests role/age in RPC. typecheck/lint/test(703 unit incl 13 DOM)/build green; RLS RD1-15+idempotency re-verified on real PG16."
round5: "Part 10 occupancy-first reception slots in PR #138: components/front-office/occupant-slots.tsx renders accompanying-guest slots DERIVED from adults/children (reactive), stable slot identity (backbone accompanyingSlots), per-child date-of-birth field, data RETAINED on count reduction (named warning, restorable — no silent loss), capped at 4 (server limit) with note. Wired into reception dialog replacing the static 4-input block. Server server/actions/reception.ts collectAdditionalGuests now reads additional_<i>_dob + _nationality → PmsAdditionalGuest (supports date_of_birth/nationality). i18n occupants group TR/DE/EN. accompanyingSlots added to lib/front-office/occupancy-slots.ts + tested. REMAINING (honest): per-slot searchable guest pickers for accompanying guests, and the pricing full-form occupancy-first rebuild + mobile + browser harness. typecheck/lint/test(682)/build green."
round4: "#16 authoritative availability + occupancy backbone in PR #138: (1) server/room-availability/service.ts + server/actions/room-availability.ts load room_stays(authoritative)+reservations(compat)+room_categories capacity+hotel inspection setting — browser no longer computes inventory. (2) source-aware blocking in reservation-status.ts (reservations confirmed/checked_in, room_stays reserved/in_house, dedupe). (3) dates FAIL CLOSED (dates_required/invalid_date_range). (4) real capacity (max_adults/max_children/max_occupancy/min_occupancy). (5) real sellability (is_active/out_of_order/maintenance/inspection===inspected/wrong_type). (6) REAL race recovery — reception calls loadAvailableRooms on room_unavailable, replaces list. (7) correct reason label per state TR/DE/EN. (8) room-selector wiring inventory + regression test tests/room-selector-wiring.test.ts. (9) group multi-row de-dup helper excludePickedInOtherRows. (10) occupancy-first BACKBONE lib/front-office/occupancy-slots.ts (slot derivation/stable identity/reconcile+removal-confirm/child-age+pricing integrity/validateOccupancy) + tests. RLS PART13 VERIFIED on real PG16: RD1..RD15 PASS + migration applies in sequence + idempotent (ran a disposable postgres under an unprivileged user). Unit tests: room-availability 14, room-selector-wiring 4, occupancy-slots 8. DEFERRED honestly: occupancy-first DOM (Part10 UI), mobile (Part11), browser harness (Part12). typecheck/lint/test(681)/build green."
round3: "#16 room availability in PR #138: ONE canonical pure service lib/front-office/room-availability.ts (buildAvailableRoomOptions -> typed AvailableRoomOption, selectableRoomOptions, [check_in,check_out) overlap, excludeReservationId, sellability out-of-order/inactive/not-inspected/wrong-type/too-small, dedupe reservation+room_stay). Blocking statuses unified in lib/front-office/reservation-status.ts (reused by reservation-draft — no divergent overlap math). Wired: reception quick-reservation dialog (selectable-only dropdown, reactive on date change, empty state, race message roomTaken, alternatives from same set) + reservation-detail assignment cards & edit-form dropdown via page-level filter (fixed dates + exclude self). i18n rooms group TR/DE/EN. 11 unit tests (tests/room-availability.test.ts). DEFERRED: non-reactive server ReservationForm quick-create dropdown (needs reactive form = #15), group assignment de-dup, walk-in, availability-search, room-rack pickers — all consume the same service. typecheck/lint/test(666)/build green."
round2: "Merge-blocking hardening in PR #138: (1) PATCH-safe updates — lib/reference-management/patch.ts + server/reference-management/service.ts write ONLY submitted columns, omitted fields preserved (no data loss). (2) ONE authoritative service — contextual actions AND Settings/master-data adapters both call runDefinitionMutation. (3) same-hotel nested-reference validation via closed REFERENCE_RELATIONSHIPS. (4) NEW additive RLS migration 20260725120000_reference_definitions_admin_rls.sql — owner/manager-write + member-read on all 15 registry tables (NOT applied to prod) + supabase/tests/reference_definitions_rls.sql (RD1..RD15). (5) guest edit PATCH (lib/front-office/guest-edit.ts) + reservation.edit permission + TR/DE/EN. (6) ManagedReferenceField: empty-list create, real server search (debounced/stale-guarded/deduped), selected-option loader (no UUID label), real Refresh, new-tab full-card, prop sync. DEFERRED (documented, not claimed): component/browser DOM tests (#13) and reservation guest+occupancy flow rebuild (#15) — no DOM harness in repo; desktop reception UX must not regress. typecheck/lint/test(661)/build all green."
last: "feat(ux): contextual create/edit actions for reference fields. Built a reusable, closed-registry master-data pattern: any hotel-managed entity referenced by a field can be created/edited in place without leaving the workflow, the parent form stays mounted with every unsaved value, new records are appended to a local option cache and auto-selected, edited labels refresh in place. Applied comprehensively to the reservation form (agency, board type, rate type, market, segment, source) + guest create/edit on the GuestCombobox selected card (edit keeps the same guest bound, refreshes label, + full-card link). No migration (existing entities/actions sufficed). typecheck/lint/test(660)/build all green."
chg:
- f: lib/reference-management/types.ts
  a: add
  n: "ReferenceEntityKey (closed union), ReferenceOption, ReferenceMutationResult, EditorFieldDescriptor, ReferenceEntityDescriptor — pure/server-safe shared surface"
- f: lib/reference-management/options.ts
  a: add
  n: "pure option helpers: upsert (append/replace by id), dedupeById, sortForDisplay (active-first), selectableOptions (hide inactive except selected), findOption, isSelectedInactive, filterOptions, composeLabel, createStaleGuard"
- f: lib/reference-management/result.ts
  a: add
  n: "okResult/failResult builders + classifyDriverError (23505->duplicate, 23503->conflict, 42501->permission) — never leaks raw SQL"
- f: lib/reference-management/entity-registry.ts
  a: add
  n: "the closed typed registry: 15 entities -> {table, editor fields, list mode, editor type, full-card route, ManagePolicy}. canManage(policy, role) fail-closed. agency=agency.manage; definitions=owner/manager"
- f: lib/reference-management/i18n.ts
  a: add
  n: "self-contained TR/DE/EN plain-string dictionary (serializable across client boundary), typed against de source of truth"
- f: server/actions/reference-actions.ts
  a: add
  n: "createReferenceEntity/updateReferenceEntity/getReferenceEntity — closed dispatch through registry, reuse the SAME zod schemas as Settings, enforce user+membership+policy+hotel-scoped ownership+cross_hotel detection, structured results"
- f: server/actions/guest-lookup.ts
  a: edit
  n: "add updateReceptionGuest: edit the selected guest without changing selection, hotel-scoped ownership revalidation, keeps hard duplicate blocks (excluding self), returns refreshed row"
- f: components/reference/managed-reference-field.tsx
  a: add
  n: "ManagedReferenceField client shell: small-list + searchable picker modes, hidden <input name> for native form submit, permission-gated +/pencil/overflow, portal editor, local cache update + auto-select + aria-live toast"
- f: components/reference/simple-definition-editor.tsx
  a: add
  n: "reusable editor: renders entity-specific fields from registry, edit-prefill via getReferenceEntity, single-flight, structured error mapping, never closes on validation failure"
- f: components/reference/entity-editor-host.tsx
  a: add
  n: "portal dialog: focus-in/restore, Tab trap, Escape closes child first (stopPropagation), theme-token styled"
- f: components/i18n/language-context.tsx
  a: add
  n: "LanguageProvider + useAppLanguage (mirrors CurrentRoleProvider) — wired in app/(app)/layout.tsx"
- f: components/ui/icons.tsx
  a: edit
  n: "add Plus, Pencil, MoreHorizontal, ExternalLink, RefreshCw, Check"
- f: components/front-office/reservation-form.tsx
  a: edit
  n: "board/rate/agency/market/segment/source selects -> ManagedReferenceField (same field names, hidden inputs); rate_plan/room/status unchanged"
- f: components/front-office/guest-combobox.tsx
  a: edit
  n: "selected card: add edit-this-guest (pencil) + open-full-card (external link) distinct from Değiştir; inline prefilled edit panel, keeps selection, refreshes label"
- f: docs/contextual-reference-actions-inventory.md
  a: add
  n: "full A/B/C inventory of every selectable field with tables/permissions/editor/status + Company schema-gap decision"
- f: tests/reference-{registry,options,result,i18n}.test.ts
  a: add
  n: "22 unit tests: classification, fail-closed policy, option append/select/inactive/dedupe/stale-guard, safe error mapping, TR/DE/EN completeness"
verify:
- c: "npm install (fresh container had incomplete node_modules; @types/react/next were missing)"
  r: required-first
- c: "npm run typecheck"
  r: pass
  n: "0 errors after npm install"
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "638 pass / 0 fail / 67 skipped (DB suites skip without PMS_TEST_DATABASE_URL); +22 new reference tests"
- c: "npm run build"
  r: pass
  n: "Compiled successfully; reservations 33.7kB, reception 20.6kB"
- c: "git diff --check"
  r: pass
next:
- "follow-up (registry-ready, mount ManagedReferenceField): payment method + revenue code + department + tax rate on payment/invoice/POS draft-entry fields; hotel-defaults selects"
- "commercial follow-up (needs bespoke actions, NOT generic): price code / rate plan + agency contract — public/private visibility + mark-quote-stale-not-silent-reprice"
- "medium editors: currency, product, POS outlet/table, room/room-category/room-type"
- "group reservation references; reservation Pricing tab contextual actions"
avoid:
- "Do NOT put +/edit on fixed enums (reservation/invoice/payment/folio/housekeeping status, gender, language, ISO country/nationality). They stay plain selects."
- "Do NOT send a table name or action name from the browser — only a ReferenceEntityKey through the closed registry."
- "Do NOT introduce a first-class company/business-account table in this UX PR (schema gap documented; needs a separate ADR + additive migration)."
- "Do NOT router.refresh() while the parent form is dirty — update the local option cache instead."
- "Do NOT expose master-data mutation inside fiscalized/issued payment or invoice records."
migrations: "NONE added (Phase 20: existing entities + Settings actions already supported the behavior)."
db_target:
- "project ref kfyollhoxqgdbseptnjg (name: meinhotel, eu-west-1, ACTIVE_HEALTHY) — the ONLY project; backs the deployed app. This task did NOT touch the DB."
pr: "Branch claude/contextual-reference-actions-s3wbb9; PR pending owner request ('PR aç'). Not merged, not deployed, no migrations applied."
