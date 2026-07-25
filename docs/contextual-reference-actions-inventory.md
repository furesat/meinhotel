# Contextual Reference Actions — System Inventory

Companion to the reusable contextual master-data pattern
(`components/reference/*`, `lib/reference-management/*`,
`server/actions/reference-actions.ts`).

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
