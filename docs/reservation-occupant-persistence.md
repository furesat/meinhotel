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
