# Reservation occupant persistence — data-flow inventory

Branch `claude/occupant-integrity-primary-mobile`, based on merged `main`
(PR #138, merge commit `4d5ab97`). This file is the authoritative map of how an
occupant's data travels from the reception quick-create dialog to the database,
and — critically — **which occupant values survive the round-trip and which are
silently dropped by the merged code.** It is written from the *actual* merged
implementation, not from the PR #138 report.

## 1. The aggregate tables

| Table | Purpose | Occupant-relevant columns |
|---|---|---|
| `reservations` | one row per stay | `primary_guest_id`, `adults`, `children` |
| `reservation_guests` | link: accompanying guests | `(reservation_id, guest_id)` — **link only, no role/order/age** |
| `stay_guests` | per-room-stay occupants | `role` (`PRIMARY`/`ACCOMPANYING`/`CHILD`/…), `age_at_checkin`, `occupant_status` — **no ordinal, no slot identity** |
| `guests` | permanent guest profile | `first_name`, `last_name`, `nationality`, `date_of_birth`, … |
| `guest_cards` | per-stay registration card | snapshot of profile at check-in |

`stay_guests` already *has* `role` and `age_at_checkin`, but the create path
never populates them for accompanying occupants: everyone non-primary is written
as `role='ACCOMPANYING'`, `age_at_checkin=NULL`.

## 2. The merged data flow (create)

```
reservation-occupants.tsx        (UI: one GuestPicker + nationality + child DOB per slot)
   │  builds OccupantPayloadEntry[] of FILLED slots
   ▼
occupant-payload.ts              buildOccupantsPayload → hidden <input name="occupants">
   │  { slotKey, kind, guestId, firstName, lastName, nationality, dateOfBirth, ageAtCheckin }
   ▼
server/actions/reception.ts      collectAdditionalGuests(formData, adults, children)
   │  parseOccupantsPayload + validateOccupantCounts
   │  ► existing guest  → { guest_id }                    ◀── DISCARDS everything else
   │  ► new guest       → { first_name, last_name, date_of_birth?, nationality? }  (→ PROFILE)
   ▼
lib/reservations/transactions.ts createPmsReservation(p_additional_guests jsonb)
   ▼
create_pms_reservation (RPC)     for each elem: pms_find_or_create_guest → INSERT reservation_guests(guest_id)
   ▼
pms_rebuild_reservation_stay     INSERT stay_guests(role='ACCOMPANYING', age_at_checkin=NULL)
```

## 3. Field-by-field: preserved vs discarded (MERGED main, before this branch)

| UI field | Payload field | Server mapping (existing guest) | RPC / table destination | Classification | Status on merged main |
|---|---|---|---|---|---|
| selected guest | `guestId` | `{ guest_id }` | `reservation_guests.guest_id`, `stay_guests.guest_id` | identity | **preserved** |
| primary guest | (separate `primary_guest_id`) | `p_primary_guest_id` | `reservations.primary_guest_id`, `stay_guests role=PRIMARY` | identity | **preserved** |
| slot (Adult 2 / Child 1) | `slotKey` | — | nowhere | stay context | **discarded** |
| adult/child role | `kind` | — | nowhere (`stay_guests.role` forced to `ACCOMPANYING`) | stay context | **discarded** |
| ordinal / order | (implied by `slotKey`) | — | nowhere | stay context | **discarded** |
| child age at check-in | `ageAtCheckin` | — | nowhere (`stay_guests.age_at_checkin` stays NULL) | stay context | **discarded** |
| child DOB (existing child) | `dateOfBirth` | — | nowhere | stay context | **discarded** |
| nationality (existing guest) | `nationality` | — | nowhere | stay context | **discarded** |
| nationality (new guest) | `nationality` | `{ nationality }` | `guests.nationality` (PROFILE) | **profile** (should also be stay context) | partially preserved |
| DOB (new guest) | `dateOfBirth` | `{ date_of_birth }` | `guests.date_of_birth` (PROFILE) | **profile** (should also be stay context) | partially preserved |

### Consequence

A saved reservation **cannot be reloaded** into `Adult 1 (primary), Adult 2,
Adult 3, Child 1, Child 2` with correct roles/order/ages. All that survives is an
unordered set of accompanying guest ids, every one an `ACCOMPANYING` adult with a
NULL age. Automatic child pricing cannot be reconstructed from persisted state —
it lives only in transient React state and is lost on reload.

## 4. Guest-profile vs stay-context classification (the rule this branch enforces)

- **Permanent guest-profile data** (`guests` table): legal name, nationality of
  record, date of birth, documents. Only changed by an **explicit profile edit**
  (the pencil / GuestPicker edit action), never as a side effect of putting the
  guest into a reservation slot.
- **Reservation/stay occupant context** (new `reservation_occupants` + existing
  `stay_guests`): which slot the guest occupies (role primary/accompanying, kind
  adult/child, ordinal), the child's age at *this* check-in, and the nationality/
  DOB **as declared for this stay** (which may legitimately differ from the
  profile, e.g. a document nationality vs. residence). Editing these never
  rewrites the profile.

## 5. What this branch adds

1. `reservation_occupants` table storing `(role, kind, ordinal, slot_key,
   age_at_checkin, nationality, date_of_birth)` per occupant, hotel-scoped, with
   DB constraints (allowed roles/kinds, non-negative ordinal, valid age range,
   one primary per reservation, unique slot, unique guest, same-hotel composite
   FKs).
2. `create_pms_reservation` **keeps its 19-argument signature** and now
   interprets extra keys on each `p_additional_guests` element (`slot_key`,
   `role`, `kind`, `ordinal`, `age_at_checkin`, and stay-context `nationality`/
   `date_of_birth`) plus a new `p_primary` context element, writing them to
   `reservation_occupants` and mirroring `role`/`age_at_checkin` onto
   `stay_guests` via `pms_rebuild_reservation_stay`.
3. Legacy callers that pass only `{ guest_id }` (or the historical
   `additional_1..4` form) keep working — occupant context is optional and
   backfilled deterministically for existing reservations (accompanying / adult /
   insertion-ordered, **never inventing a child age**).

## 6. Production migration inventory

Local migration files (`supabase/migrations/`, applied MANUALLY by the owner in
the Supabase SQL editor):

- Canonical create/edit RPC lives in `202607170002` → hardened by `202607170003`
  (19-arg, policy-derived) → role gate added by `20260721160000`.
- Occupant aggregate tables: `202606200031_room_occupants_guest_cards.sql`.
- **This branch adds exactly one new migration:**
  `20260725130000_reservation_occupant_context.sql` (additive, forward-only). It
  is NOT applied to production by this branch.

### Existing migration `20260725120000_reference_definitions_admin_rls.sql`

- **Present locally:** yes (merged via PR #138).
- **Applied to production:** *uncertain from this environment.* This branch has
  no privileged connection to the production Supabase project and does not query
  `information_schema`/`pg_policies` there. The owner applies migrations manually,
  so its remote state is whatever the owner has run. This branch does **not**
  apply it (or the new migration) and does not modify it.

## 7. Integrity hardening — `20260725140000_reservation_occupant_context_hardening.sql`

A follow-up, forward-only, additive, idempotent migration applied **after**
`20260725130000`. It is a **separate** migration (not an edit of `130000`)
because `130000` is now merged to `main` and therefore historical; its
production-applied state cannot be verified (the owner applies migrations
manually, which is not tracked by any tooling), so editing it in place could
silently diverge prod from the file. This forward migration applies the same
corrections whether or not `130000` has already been run.

1. **Direct-write lockdown.** The member INSERT/UPDATE/DELETE RLS policies on
   `reservation_occupants` are dropped (SELECT retained) and authenticated/anon
   DML is REVOKEd. Canonical writes flow ONLY through the SECURITY DEFINER
   aggregate RPC (which runs as the table owner and bypasses RLS). Every
   authenticated role — owner, manager, front_office, staff, housekeeping,
   accounting — is denied direct Data-API INSERT (RLS violation) and its
   UPDATE/DELETE is filtered to zero rows.
2. **Unnamed active slots persist.** `guest_id` is now NULLABLE; the
   `unique(reservation_id, guest_id)` becomes a **partial** unique index
   (`where guest_id is not null`); the same-hotel composite guest FK still applies
   when `guest_id` is present. An unnamed active slot persists its
   `slot_key`/`kind`/`ordinal`/`age_at_checkin`/`nationality`/`date_of_birth`
   with a NULL guest and **no** `stay_guest` (there is no guest to place). The
   reload reconstruction (`reconstructOccupantSlots`) derives the exact legal set
   from `reservations.adults/children` and overlays persisted rows, so the slot
   set is always complete (a legacy gap loads as an unnamed slot).
3. **DB-level slot integrity (fail closed).** CHECK constraints enforce
   `slot_key` prefix = `kind`, numeric suffix = `ordinal`, no leading zeros, and
   accompanying ≠ `adult-0`. For **structured** (context-bearing) payloads — every
   element carries a `slot_key` — `create_pms_reservation` validates the exact
   legal slot set for the declared occupancy, rejects unknown keys, duplicate
   slot/guest and primary-as-additional, raising typed controlled errors
   (`PT430 pms_occupant_context_invalid`, `PT409 primary_as_additional`) mapped
   to safe messages. **Legacy `{guest_id}` payloads keep deterministic fallback
   slots.**
4. **Primary context is selection-aware (client).** `PrimaryGuestPicker` tracks
   the guest its stay context was prefilled from; selecting a different guest
   RESETS nationality/contact to the new guest (never carries A→B), clearing the
   primary clears context, and contact is submitted only when the operator
   explicitly enabled the section — a never-opened or removed contact submits
   empty. Stay overrides live in hidden reservation fields and never rewrite
   either guest profile.

### `20260725130000` / `20260725140000` production state (this follow-up)

`20260725130000` was merged to `main` in PR #139 but is **not** applied to
production by this work — the owner applies migrations manually, and a merge does
not run them. Its live production-applied state is not verifiable from this
environment (manual SQL-editor applications are not tracked). `20260725140000` is
likewise NOT applied to production here. Neither historical migration is edited.

## 8. Loading & editing existing occupants — `20260726120000_reservation_occupant_update.sql`

Additive, forward-only migration (applied AFTER `130000`/`140000`; not applied to
production here) plus server/client wiring that uses the occupant architecture to
load and safely edit an existing reservation's occupants.

**Load** — `loadReservationOccupants(reservationId)` reads `reservation_occupants`
as the authoritative slot source (guest id, role, kind, ordinal, slot_key, stay
nationality/DOB, age, primary stay phone/email) and, for older reservations with
no occupant rows, **falls back** to `reservations.adults/children` +
`reservation_guests`, mapping each linked guest onto the derived accompanying slot
skeleton in order — **never inventing a child age** (a guest that lands in a child
slot keeps a null age). `reconstructOccupantSlots` derives the exact ordered set
(Adult 1 primary / Adult 2 / Adult 3 / Child 1 / Child 2), unnamed slots included.

**Populate** — the SAME components render the loaded values: `PrimaryGuestPicker`
takes `initialNationality/Phone/Email/ContactEnabled` (seeded stay context that
wins over the profile prefill, and never carries between guests); `ReservationOccupants`
takes `initialAssignments` keyed by stable `slot_key` so a guest always loads into
Adult 2 / Child 1 and never migrates on re-render. `EditReservationOccupants`
composes them with editable dates/room/occupancy. `buildEditOccupantsInitial`
(pure, unit-tested) reconstructs this whole seed — primary identity + stay contact,
accompanying guests into stable slots, empty slots skipped, plus the concurrency
version — from the loader result.

**Authoritative room refresh** — the room list is loaded from the SERVER
(`loadAvailableRooms`, `excludeReservationId` → the reservation never conflicts with
itself) and refreshed on every date/adults/children change. A monotonic request
guard drops stale responses (a slow earlier reply can never overwrite a newer one)
while the form state is preserved. If the currently assigned room resolves to a
non-`available` state its reason is shown (TR/DE/EN) and saving is blocked until a
valid room (or "no room") is chosen. Server access (availability + the update action
+ guest adapters) is INJECTED into the panel, so it mounts in a DOM harness with
mocks and imports no server action; `edit-reservation-occupants-mount.tsx` supplies
the real wiring.

**Edit atomically** — `update_pms_reservation_occupants` (SECURITY DEFINER, 20-arg,
o/m/fo gate) updates, in ONE transaction: the reservation row (dates/room/counts/
primary), `reservation_guests`, `reservation_occupants`, `room_stays`,
`stay_guests` and DRAFT cards (via `pms_rebuild_reservation_stay`). It inserts new
slots, updates existing ones, removes those no longer present (soft-removing the
`stay_guest` so a DRAFT card is preserved), preserves stable slot identity, and
reuses the create-path validators (exact legal slot set, same-hotel guests,
duplicate/primary-as-additional, malformed-value fail-closed). A failure leaves the
original reservation entirely unchanged.

**Lost-update safety** — the panel edits ONLY dates/room/occupancy/primary; every
other reservation field (notes / reservation type / board / rate / agency / market /
segment / source / rate_plan) is PRESERVED from the locked row inside the RPC, never
taken from the caller, so an occupant edit can never clobber a field another workflow
set. A `p_expected_updated_at` optimistic-concurrency check rejects a stale edit with
a typed `pms_reservation_update_conflict` (`PT427` → "reservation was changed…"
TR/DE/EN) when someone else changed the reservation since it was loaded.

**Legal protection** — an active occupant carrying a COMPLETED/VERIFIED registration
card can neither be REMOVED nor RECLASSIFIED: guest replacement, primary/accompanying
role change, adult↔child change, slot/ordinal move, and age/DOB/stay-nationality
change are all rejected with a typed `pms_occupant_locked` (`PT426`, mapped to the
safe TR/DE/EN "cannot be removed or changed…" message); an identical resubmit is
allowed and nothing changes on rejection. Room/date registration-lock behavior
(`registration_locked`) is inherited from `pms_rebuild_reservation_stay`.

**Live mount** — the reservation detail page (`app/(app)/reservations/page.tsx`)
loads the occupants for the open reservation and renders the panel in the Guest tab
(`EditReservationOccupantsMount`), so the flow is reachable from the real UI.
Commercial pricing recomputation from the (already persisted, reconstructable) child
ages remains a follow-up.
