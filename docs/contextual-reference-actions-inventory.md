# Contextual Reference Actions — System Inventory

Companion to the reusable contextual master-data pattern
(`components/reference/*`, `lib/reference-management/*`,
`server/reference-management/service.ts`, `server/actions/reference-actions.ts`).

## Round 6 — reusable guest picker + occupancy-first guest slots

Completes the live reception quick-create guest workflow (the pricing full-form
rebuild is intentionally NOT started).

- **Reusable `GuestPicker`** (`components/front-office/guest-picker.tsx`) — ONE
  slot-capable guest selector: server search, select, create, edit, clear/
  replace, open-full-card-in-new-tab, loading/empty states, similar-guest
  duplicate handling, safe errors. All server access is **injected via
  `adapters`**, so it imports no server action and is DOM-testable.
- **Occupancy-first accompanying slots** (`reservation-occupants.tsx`), wired
  into the reception dialog **always-visible after occupancy** (out of "more"):
  every Adult 2…/Child 1… slot is a real GuestPicker + ISO nationality picker
  (`getCountryOptions`) + child DOB with age-at-check-in derived against the
  stay. Old plain-input `OccupantSlots` removed.
- **Structured occupant payload** (`occupant-payload.ts`) — strict JSON
  `occupants` (any length up to `MAX_OCCUPANTS`, no 4-cap) replacing
  `additional_1..4`; server parses + validates (typed errors) and links existing
  guests by id inside the existing atomic RPC. Legacy fields still accepted.
- **Reduction confirmation** — reducing occupancy retains the removed occupant's
  data + shows a custom (non-native) naming confirmation with "remove
  permanently"; restoring the count brings the guest back (no silent loss).
- **DOM/component harness** (`tests/helpers/{jsdom-env,dom}.ts`, jsdom +
  @testing-library/react) — 13 DOM tests across GuestPicker + ReservationOccupants.

Status vs the guest-workflow spec:

| Item | Status |
|---|---|
| Every accompanying slot is a searchable picker (create/edit/full-card) | ✅ |
| ISO nationality picker (not free text) | ✅ |
| Child DOB + derived age-at-check-in; targeted age warning | ✅ |
| Structured JSON payload, no 4-cap, strict server validation | ✅ |
| Reduction confirmation (custom, naming) + retention | ✅ |
| SelectedGuest carries nationality (slot prefill; profile not rewritten) | ✅ |
| DOM/component tests with injected adapters | ✅ (13) |
| Primary guest unified onto GuestPicker (remove GuestCombobox) | ◑ primary still uses the battle-tested GuestCombobox (a full picker); converging both is a documented follow-up |
| Primary contact (phone/email) collapsible "+ Add contact information" | ⏸️ primary contact remains on the existing new-guest fields |
| DOB prefill from an EXISTING selected child guest | ⏸️ (needs date_of_birth in the search columns) |
| Existing-reservation → occupant-assignment loading (edit) | ⏸️ (quick-create only this round) |
| Mobile sheet redesign | ⏸️ |
| Atomic stay_guests roles + age persistence in the RPC | ⏸️ (existing RPC links reservation_guests atomically; per-occupant role/age → future pricing/aggregate work) |

---

## Round 4 — authoritative availability + occupancy-first backbone

Elevates the room-availability work to an authoritative server service and fixes
every correctness gap the follow-up flagged, plus lands the tested backbone of
the occupancy-first flow. Honest per-part status:

| Part | Item | Status |
|---|---|---|
| 1 | **Authoritative server availability** (`server/room-availability/service.ts` + `server/actions/room-availability.ts`) — loads room_stays (authoritative) + reservations (compat), room_categories capacity, hotel inspection setting; browser no longer computes hotel inventory | ✅ implemented |
| 1 | **Source-aware status normalization** (`reservation-status.ts`: reservations→confirmed/checked_in, room_stays→reserved/in_house; dedupe across sources) | ✅ implemented, unit-tested |
| 2 | **Dates fail closed** (`dates_required` / `invalid_date_range`; no room offered until valid) + TR/DE/EN | ✅ implemented, tested |
| 3 | **Real capacity model** (max_adults / max_children / max_occupancy / min_occupancy; adults+children inputs; missing-metadata fail-safe) | ✅ implemented, tested |
| 4 | **Real sellability** (is_active, out_of_order, maintenance_block, inspection===`inspected` matching `pms_assert_room_sellable`, wrong_type) — inspection policy actually passed by the server service | ✅ implemented, tested |
| 5 | **Real race recovery** — reception calls `loadAvailableRooms` on `room_unavailable`, replaces the list from the server, preserves all other fields | ✅ implemented |
| 6 | **Correct unavailable reason** per state (not always "occupied"), TR/DE/EN for every reason | ✅ implemented |
| 7 | **Room-selector inventory + regression test** (`tests/room-selector-wiring.test.ts`) | ✅ implemented |
| 8 | **Edit/change/assign** use fixed reservation dates + `excludeReservationId`; current room retained; move-dates keeps its room with server re-validation | ✅ implemented (edit/assign); move-dates has no picker |
| 9 | **Group multi-row de-dup** (`excludePickedInOtherRows`) | ✅ helper implemented + tested (no group physical-assignment UI exists yet to wire) |
| 13 | **RLS migration run on real Postgres 16** — RD1–RD15 PASS, migration applies in sequence, idempotent | ✅ verified (not applied to prod) |
| 10 | **Occupancy-first flow** — tested pure backbone (`lib/front-office/occupancy-slots.ts`) **plus** reactive occupancy-derived accompanying-guest slots wired into the reception quick-create (`components/front-office/occupant-slots.tsx`): dynamic slot count from adults/children, stable slot identity, per-child date of birth persisted (server reads `additional_<i>_dob`/`_nationality` → `PmsAdditionalGuest`), data retained on count reduction (named + restorable, no silent loss), TR/DE/EN | ◑ backbone + reception slots wired + tested; per-slot searchable guest pickers and the pricing full-form occupancy-first rebuild remain |
| 11 | **Mobile reservation UX** | ⏸️ not in this round |
| 12 | **Browser/component harness** | ⏸️ not added (no DOM harness in repo; logic covered by unit tests, not claimed as DOM coverage) |

**Room-selector inventory (Part 7):** transactional selectors are
`reception-screen` (service + reactive race reload), `reservations/page`
(computes selectable detailRooms), `reservation-detail` AvailableRooms
(via-parent), `reservation-form` (via-parent; non-reactive create path is the
documented #15 follow-up), `rooms/available` (availability-gated via the legacy
module — offers only `available`; canonical migration is a follow-up). The
wiring test fails if a new `room_id` selector appears unclassified. Filter/report
room dropdowns are excluded by design.

**Honest remaining:** the reactive occupancy-first reservation **DOM** (Part 10
UI), mobile redesign (Part 11), and a browser/component test harness (Part 12).
The availability policy, authoritative server service, and occupancy-slot
integrity backbone they build on are landed and tested.

---

## Round 3 — room availability (#16): never offer an occupied/unavailable room

One canonical, pure availability service now decides which physical rooms a
selector may offer, so overlap and sellability are computed identically
everywhere (the DB exclusion constraint stays the final concurrency guard).

- **Canonical service** — `implemented`. `lib/front-office/room-availability.ts`
  (`buildAvailableRoomOptions` → typed `AvailableRoomOption`, `selectableRoomOptions`,
  `unavailableRoomOptions`, `roomStateAfterChange`, `selectedRoomNeedsRepick`).
  Canonical `[check_in, check_out)` overlap; blocking statuses come from the single
  `lib/front-office/reservation-status.ts` (`BLOCKING_RESERVATION_STATUSES`,
  reused by `reservation-draft` so overlap math never diverges). Handles
  `excludeReservationId` (a reservation never conflicts with itself), sellability
  (out-of-order / inactive / not-inspected / wrong-type / too-small), and dedupes
  the same reservation appearing in both `reservations` and `room_stays`. 11 unit
  tests (`tests/room-availability.test.ts`) incl. checkout-day turnover,
  edit-exclusion, post-date-change re-pick, non-blocking statuses.
- **Reception quick-reservation dialog** — `implemented`. The room dropdown now
  offers ONLY selectable rooms, recomputes on every date change, keeps a chosen
  room visible+flagged if it becomes unavailable, shows the TR/DE/EN empty state,
  and on the save-time race (`room_unavailable`) shows the safe translated
  message + alternatives drawn from the same selectable set.
- **Reservation detail (assignment cards + edit form room select)** —
  `implemented` via a page-level filter: the drawer receives only rooms
  selectable for the reservation's fixed dates (excluding itself), so occupied
  rooms are never offered for assignment and the current room stays visible.
- **i18n** — TR/DE/EN room states + empty-state + race message added to
  `lib/reference-management/i18n.ts` (`rooms` group).
- **Server authority** — unchanged and intact: the exclusion constraint (23P01)
  is already mapped to the typed `room_unavailable` code (no raw SQL leak); the
  reception dialog surfaces the friendly translated message and a refreshed list.

Deferred (documented, consume the SAME service, no new overlap math): the
**non-reactive server ReservationForm quick-create dropdown** (a native server
form cannot re-filter on client-side date edits without becoming reactive — part
of the #15 reservation-flow rebuild), group room assignment de-dup across unsaved
rows, walk-in, availability-search, and room-rack contextual pickers.

---

## Round 2 — merge-blocking hardening (status)

Security / correctness fixes applied on top of the foundation:

- **PATCH-safe updates** — `implemented`. `lib/reference-management/patch.ts`
  (`planUpdate`) + the service write ONLY the columns an editor submitted; every
  omitted column keeps its stored value. Unit-tested for agency / department /
  revenue-code / cancellation-rule (`tests/reference-patch.test.ts`).
- **One authoritative mutation service** — `implemented`.
  `server/reference-management/service.ts` owns actor+hotel resolution,
  permission, same-hotel validation, PATCH semantics, duplicate/error mapping,
  the DB write and cache invalidation. The contextual actions AND the Settings /
  master-data redirect adapters both call it (`runDefinitionMutation`);
  structurally tested (`tests/reference-service-shared.test.ts`).
- **Same-hotel nested-reference validation** — `implemented`. Closed
  `REFERENCE_RELATIONSHIPS` map; every submitted FK is verified to exist and
  belong to the current hotel before write.
- **Database RLS hardening** — `implemented` (migration written, NOT applied to
  production). `supabase/migrations/20260725120000_reference_definitions_admin_rls.sql`
  makes all 15 registry tables owner/manager-write, member-read; proven by
  `supabase/tests/reference_definitions_rls.sql` +
  `tests/reference-rls-db.test.ts` (RD1–RD15; skips without a throwaway PG).
- **Guest edit PATCH + permission + i18n** — `implemented`. Loads the freshest
  row, writes only the compact columns (`lib/front-office/guest-edit.ts`),
  requires `reservation.edit`, TR/DE/EN. Preservation unit-tested
  (`tests/guest-edit-preservation.test.ts`).
- **Empty-list create, real server search, selected-option loader (no UUID
  label), real Refresh, new-tab full-card, prop-sync** — `implemented` in
  `ManagedReferenceField` (see §Round-2 field behaviour below).
- **Component/browser DOM tests (#13) and the reservation guest+occupancy flow
  rebuild (#15)** — `deferred`. The repo has no DOM/browser test harness and
  the reservation-creation screen is a ~2600-line client surface whose desktop
  UX must not regress; both are large, self-contained follow-ups. The core UX
  logic (option append/select/inactive, PATCH preservation, permission gating,
  stale-response guard, i18n completeness) is covered by unit tests. These are
  NOT claimed as DOM-level coverage.

### Round-2 field behaviour (`ManagedReferenceField`)

- Eligible fields render even with **zero options** so the first record can be
  created inline (empty ≠ schema-missing: these tables are migrated, so empty
  means zero rows).
- Search mode does **real hotel-scoped server search** (`searchReferenceEntity`,
  debounced 250 ms, monotonic stale-guard, deduped, capped) merged with local
  matches — no per-option request, no unbounded browser-side filter.
- A selected id outside the preload is resolved to its **real record**
  (`loadReferenceOption`) and shown with its code/name (never a raw UUID); a
  deleted/cross-hotel id shows a safe "record no longer exists" state while the
  id is preserved.
- **Refresh** reloads the selected option in place (label/subtitle/active),
  keeping the selection and the parent form untouched — it no longer opens the
  editor.
- **Open full card** uses `target="_blank" rel="noopener noreferrer"` so a dirty
  reservation form is never unmounted; the agency route points at the honoured
  `?section=agencies` (no ignored query param).
- Props sync: a new `defaultValue` (switched reservation) rebinds the selection;
  a refreshed option list merges in while preserving locally-created options.

Known remaining (documented): the reservation form passes segment-group options
via `referenceOptions` but the page loader does not yet fetch `segment_groups`
(needs a `name`-ordered loader — the current `loadDefinitionOptions` orders by
`code`, which `segment_groups` lacks). Editing a segment's group from the
reservation form is therefore the one reference-select that can render blank
until that loader lands; all writes remain same-hotel validated.

---


This inventory classifies every selectable field in the application into one of
three groups and records, for each, whether it may receive contextual
create/edit actions.

- **A. Managed reference entities** — hotel-scoped master data. Eligible for
  contextual `+` (create) and pencil/overflow (edit).
- **B. Fixed system enums / canonical lists** — NOT eligible. A user must not
  invent a new value from a transactional form.
- **C. Filter-only references** — dropdowns that only filter reports/tables/
  search. Contextual management does not belong here (documented exceptions
  aside).

Legend for **Status**:

- `implemented` — wired to `ManagedReferenceField` / contextual editor in this PR.
- `registry` — entity is in the closed registry (`entity-registry.ts`) with a
  structured create/update/get action; ready to drop into any surface via
  `ManagedReferenceField`, integrated on the reservation form, remaining
  surfaces are a mechanical follow-up.
- `guest-editor` — served by the bespoke `GuestCombobox` create/edit flow.
- `excluded` — see the reason column.
- `follow-up` — eligible, registry-ready, not yet mounted on that specific
  surface (no new architecture required).

The registry’s management policy: **agencies** use the canonical `agency.manage`
permission; **all other definitions** are owner/manager only (mirrors the
existing `requireTableManager` gate on POS tables). Selection stays open to any
member with read access; the server re-checks every mutation.

---

## A. Managed reference entities

### Reservation & reception (`components/front-office/reservation-form.tsx`, `reception-screen.tsx`, `reservation-detail.tsx`)

| Field name | Label | Entity | Table | Input | Context | Add | Edit | Permission | Editor | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| `primary_guest_id` | Misafir / Adı Soyadı | Guest | `guests` | GuestCombobox (search) | transactional | yes | yes | reservation.create + guest write | full card + inline | **guest-editor** (create+edit, full-card link) |
| additional guest 1–4 | Ek misafirler | Guest | `guests` | free text (reception) | transactional | (via primary flow) | — | reservation.create | inline | follow-up |
| `agency_id` | Agency / Acente | Agency | `agencies` | ManagedReferenceField (search) | transactional | yes | yes | `agency.manage` | sheet + full card | **implemented** |
| `board_type_id` | Board / Pansiyon | Board type | `board_types` | ManagedReferenceField (small) | transactional | yes | yes | owner/manager | simple | **implemented** |
| `rate_type_id` | Rate / Fiyat | Rate type | `rate_types` | ManagedReferenceField (small) | transactional | yes | yes | owner/manager | simple | **implemented** |
| `market_id` | Market / Pazar | Market | `markets` | ManagedReferenceField (small) | transactional | yes | yes | owner/manager | simple | **implemented** |
| `segment_id` | Segment | Segment | `segments` | ManagedReferenceField (small) | transactional | yes | yes | owner/manager | simple (keeps group) | **implemented** |
| `source_id` | Source / Kaynak | Source code | `source_codes` | ManagedReferenceField (small) | transactional | yes | yes | owner/manager | simple (keeps category) | **implemented** |
| `rate_plan_id` | Fiyat planı / Price code | Rate plan | `rate_plans` | native select | transactional | yes | yes | `rates.manage` | sheet + full card | **follow-up** (see note 1) |
| `room_id` | Oda | Room | `rooms` | native select | transactional | owner/manager | owner/manager | `room.*` | medium | follow-up |
| `channel_id` | Kanal | Channel | `channels` | (settings only today) | transactional | yes | yes | owner/manager | simple | registry |
| `cancel_reason_id` | İptal sebebi | Reason | `reasons` | status dialog select | transactional | yes | yes | owner/manager | simple | registry |
| payment type (res.) | Ödeme Tipi | Payment method | `payment_methods` | native select | transactional | yes | yes | owner/manager | simple | registry |
| contract | Kontrat | Agency contract | `agency_contracts` | native select | transactional | yes | yes | `contract.manage` | sheet + full card | **follow-up** (see note 1) |

Note 1 — **Price code / rate plan** and **agency contract** are commercial
entities with agency-visibility rules and repricing side effects. They are
listed as `follow-up`: the reusable field + editor host apply directly, but they
need commercial-specific create/edit actions (public/private plan visibility,
“mark quote stale / preview” instead of silent reprice) rather than the generic
simple-definition path, so they are intentionally deferred to a commercial
follow-up rather than bolted onto this UX PR. Editing a price code/contract must
never silently reprice the current reservation — a stale/recalculate warning is
the correct behavior.

### Pricing administration (`app/(app)/dashboard/rates/*`)

| Field | Entity | Table | Group | Add | Edit | Permission | Status |
|---|---|---|---|---|---|---|---|
| price-code group | Rate plan group | `rate_plan_groups` | A | yes | yes | `rates.manage` | follow-up |
| price code | Rate plan | `rate_plans` | A | yes | yes | `rates.manage` | follow-up (note 1) |
| agency | Agency | `agencies` | A | yes | yes | `agency.manage` | registry (implemented on reservation form) |
| contract | Agency contract | `agency_contracts` | A | yes | yes | `contract.manage` | follow-up (note 1) |
| contract rate type | Rate type | `rate_types` | A | yes | yes | owner/manager | registry |
| room type | Room type | `room_types` | A | yes | yes | owner/manager | follow-up |
| board | Board type | `board_types` | A | yes | yes | owner/manager | registry |
| market | Market | `markets` | A | yes | yes | owner/manager | registry |
| child age band | Age band | `age_bands` | A | yes | yes | owner/manager | follow-up |
| tax rule ref | Tax rate | `tax_rates` | A | yes | yes | owner/manager | registry |
| segment | Segment | `segments` | A | yes | yes | owner/manager | registry |
| source/channel | Source / Channel | `source_codes` / `channels` | A | yes | yes | owner/manager | registry |
| nationality | ISO nationality | — | **B** | no | no | — | excluded (ISO list) |
| promotion ref | Promotion | (no first-class table) | — | — | — | — | excluded (schema gap) |

### Guest management (`app/(app)/guests/page.tsx`)

| Field | Entity | Table | Group | Add | Edit | Status |
|---|---|---|---|---|---|---|
| guest | Guest | `guests` | A | yes | yes | guest-editor (list + `?selected=` full card) |
| company name / account | free text `guests.company_name` | `guests` | — | n/a | n/a | **excluded — schema gap** (see Company decision) |
| nationality | ISO nationality | — | **B** | no | no | excluded (ISO list) |
| country | ISO country | — | **B** | no | no | excluded (ISO list) |
| gender | canonical enum | — | **B** | no | no | excluded (fixed enum) |
| document type | canonical enum | — | **B** | no | no | excluded (fixed enum) |

### Rooms & housekeeping

| Field | Entity | Table | Group | Add | Edit | Permission | Status |
|---|---|---|---|---|---|---|---|
| room | Room | `rooms` | A | owner/manager | owner/manager | `room.*` | follow-up |
| `category_id` / room category | Room category | `room_categories` | A | yes | yes | owner/manager | follow-up |
| `room_type_id` | Room type | `room_types` | A | yes | yes | owner/manager | follow-up |
| floor / building / wing | — | (not first-class) | — | — | — | — | excluded (no entity) |
| housekeeping status | canonical status | — | **B** | no | no | — | excluded (fixed status) |
| out-of-order reason | Reason | `reasons` | A | yes | yes | owner/manager | registry |

### Payments, invoices & folio (`components/payments/*`, `app/(app)/invoices/*`)

| Field | Entity | Table | Group | Add | Edit | Permission | Status |
|---|---|---|---|---|---|---|---|
| payment method | Payment method | `payment_methods` | A | yes | yes | owner/manager | registry (note 2) |
| currency | Currency | `currencies` | A | yes | yes | owner/manager | follow-up (medium editor) |
| guest/customer | Guest | `guests` | A | yes | yes | guest write | guest-editor |
| agency/company payer | Agency | `agencies` | A | yes | yes | `agency.manage` | registry |
| revenue code | Revenue code | `revenue_codes` | A | yes | yes | owner/manager | registry |
| department | Department | `departments` | A | yes | yes | owner/manager | registry |
| `tax_rate_id` | Tax rate | `tax_rates` | A | yes | yes | owner/manager | registry |
| product/service | Product | `products` | A | yes | yes | owner/manager | follow-up (medium editor) |
| correction/void reason | Reason | `reasons` | A | yes | yes | owner/manager | registry |
| invoice status | canonical status | — | **B** | no | no | — | excluded (fixed status) |
| payment status | canonical status | — | **B** | no | no | — | excluded (fixed status) |
| folio status | canonical status | — | **B** | no | no | — | excluded (fixed status) |

Note 2 — Master-data editing must **not** be exposed inside a completed,
fiscalized/issued payment or invoice record. Contextual actions belong on
draft-entry fields only.

### POS (`components/pos/*`, `components/pos/bar/*`)

| Field | Entity | Table | Group | Add | Edit | Permission | Status |
|---|---|---|---|---|---|---|---|
| product | Product | `products` | A | yes | yes | POS admin | follow-up (search, in-popover) |
| product category | Product category | `products.category` (text) | — | n/a | n/a | — | excluded (free text, not entity) |
| department | Department | `departments` | A | yes | yes | owner/manager | registry |
| revenue code | Revenue code | `revenue_codes` | A | yes | yes | owner/manager | registry |
| `outlet_id` | POS outlet | `pos_outlets` | A | yes | yes | POS admin | follow-up |
| table | POS table | `pos_tables` | A | yes | yes | owner/manager | follow-up (has master-data action already) |
| payment method | Payment method | `payment_methods` | A | yes | yes | owner/manager | registry |
| room/reservation charge target | Reservation | `reservations` | — | no | no | — | excluded (transactional target, not master data) |

POS constraint: keep the terminal fast. Contextual actions must live **inside
the product search popover or an overflow menu**, never as extra adjacent
buttons that harm touch usability.

### Hotel defaults & booking engine (`components/settings/hotel-defaults-2.tsx`, `hotel-definition.tsx`)

| Default field | Entity | Table | Add | Edit | Permission | Status |
|---|---|---|---|---|---|---|
| default room type | Room type | `room_types` | yes | yes | owner/manager | follow-up |
| default agency | Agency | `agencies` | yes | yes | `agency.manage` | registry |
| default department | Department | `departments` | yes | yes | owner/manager | registry |
| default revenue code | Revenue code | `revenue_codes` | yes | yes | owner/manager | registry |
| default payment method | Payment method | `payment_methods` | yes | yes | owner/manager | registry |
| default currency | Currency | `currencies` | yes | yes | owner/manager | follow-up |
| default board | Board type | `board_types` | yes | yes | owner/manager | registry |
| default rate type | Rate type | `rate_types` | yes | yes | owner/manager | registry |

Hotel-defaults constraint: creating a small definition must **not** reload the
whole Settings page — the local option cache updates and the new record is
selected in place (the `ManagedReferenceField` contract).

---

## B. Fixed system enums / canonical lists (excluded)

These are **never** given `+`/edit from a transactional form. Doing so would let
a user invent an application-canonical value that the code, RLS and reports
depend on.

| Field | Where | Why excluded |
|---|---|---|
| Reservation status (`status`) | reservation form (screenshot “Rezervasyon Durumu”) | canonical enum `reservationStatuses`; state machine + RLS depend on it. Rendered as a plain select with **no action buttons**. |
| Invoice status | invoices | canonical status enum |
| Payment status | payments | canonical status enum |
| Folio status | folio | canonical status enum |
| Housekeeping status | housekeeping / room rack | canonical status enum |
| Gender | guest form | canonical enum (`female/male/diverse/not_specified`) |
| Application language | settings, language switcher | canonical enum (`de/tr/en`) |
| Country / nationality (ISO) | guest, property, pricing | ISO reference list, not hotel-managed |
| Boolean choices (VIP, blacklist, active…) | everywhere | booleans |
| Static operation/system types | reports, system | fixed |
| Reservation-classification **types** that are enums (source category, reason type, penalty type, department type, revenue kind, tax kind, payment kind, agency type) | contextual editors | these are the **fields inside** a managed entity, rendered as fixed `select`s within the editor — the entity is managed, the enum inside it is not. |

Deliberate exception — a status/type that the application already models as an
editable table (markets, segments, sources, reasons, cancellation rules) is
group **A**, not B, because the app treats it as hotel master data.

---

## C. Filter-only references (excluded by default)

Report/table/search filter dropdowns do not receive contextual create/edit —
contextual management belongs in data-entry and entity-editing workflows.

| Filter | Where |
|---|---|
| guest list filter (VIP/returning/…) | `app/(app)/guests` |
| reservation list filters (status, dates, market/segment/source **as filters**) | `reservations-center`, `reservation-filters` |
| revenue report filters (department, revenue code, date) | `reports/revenue` |
| folio-operations filters | `reports/folio-operations` |
| available-rooms / type-availability filters | `rooms/available`, `rooms/type-availability` |
| credit-control / bulk-invoice filters | `invoices/*` |

Documented exception: none in this PR. If a filter dropdown is ever the *only*
place a user reaches a definition, add the action there explicitly and record it
here.

---

## Company field decision (ADR-style note)

The reservation/guest “Company / Şirket” field is currently **free text**
(`guests.company_name`) — there is **no** first-class `companies` /
`business_accounts` table and no `company_id` relation in the schema.

Decision for this PR: **do not fabricate a first-class company entity.** The task
is explicit that a company subsystem may only be introduced through a separate,
documented architecture decision plus an additive migration, and only when
repository analysis proves it necessary. Contextual company management is
therefore delivered through the guest/company editor (the `companyName` field in
the guest create/edit flow) where safe, and the schema gap is recorded here.
Agencies (`agencies`, with `type` including `company`) remain the first-class
commercial-account entity and DO get full contextual create/edit + full card.

---

## Architecture summary

- **Registry** (`lib/reference-management/entity-registry.ts`): the single closed,
  typed map of `ReferenceEntityKey → { table, editor fields, list mode, editor
  type, full-card route, management policy }`. The browser only ever sends a
  key; the server maps it here. No generic “update any table from the client.”
- **Field** (`components/reference/managed-reference-field.tsx`): one field shell
  with small-list and searchable picker modes, a hidden `<input name>` so native
  server forms submit unchanged, permission-gated `+` / pencil / overflow, and a
  portal editor host that keeps the parent form mounted.
- **Editor** (`simple-definition-editor.tsx` + `entity-editor-host.tsx`): renders
  entity-specific fields from the registry and drives the SAME structured server
  actions the Settings forms use — one validation + mutation path per entity.
- **Result contract** (`lib/reference-management/result.ts`,
  `types.ts`): `ReferenceMutationResult` — structured, safe error codes, never
  raw SQL/PostgREST text.
- **i18n** (`lib/reference-management/i18n.ts`): TR/DE/EN, typed against the
  German source of truth, completeness enforced by test.
