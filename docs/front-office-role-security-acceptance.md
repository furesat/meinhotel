# Front-Office Role Security — Manual Acceptance

Phase 1 post-merge security audit. Verifies role-based authorization, safe
destructive operations, cancellation/no-show reasons, folio lock/unlock,
checkout override and migration-readiness across the shared reservation-command
surfaces (Reception calendar, Reservations Center, room rack, reservation
detail). The accepted PR #126 architecture is unchanged — commands still resolve
from the one shared registry; this only adds role gating + server enforcement.

## Setup

1. Apply `supabase/migrations/20260720142531_front_office_role_authorization.sql`
   in the Supabase SQL editor (additive, idempotent). Do **not** apply to
   production as part of testing.
2. In **Settings → Team**, create one test member per role: owner, manager,
   front_office, housekeeping, accounting, staff.
3. Log in as each role and confirm the menus/toolbars below. The shared command
   list hides commands the role may not use; the server rejects any bypass.

## Owner

- [ ] Reservation detail of a brand-new, never-consumed reservation shows
      **"Hatalı oluşturulan rezervasyonu kalıcı sil"**; deleting it succeeds and
      an audit row appears in `reservation_delete_audit`.
- [ ] The same command is **rejected** for a reservation that has a folio entry,
      payment, invoice or checkout override — message: "Bu rezervasyonun finansal
      geçmişi var…"; the reservation and its history remain untouched.
- [ ] Checkout with a positive open balance offers override; entering a reason
      completes checkout and writes a `checkout_balance_overrides` row.
- [ ] Hotel-shared view profiles can be created/edited (Save as → Otel).

## Manager

- [ ] Cancellation opens the **reason dialog** (not a bare confirm); a reason +
      optional note is submitted and persisted.
- [ ] Check-in / check-out work; folio **unlock** works and asks for
      confirmation.
- [ ] Eligible erroneous-record hard delete works from reservation detail.

## Front office

- [ ] Create / edit / check-in / check-out a reservation.
- [ ] Take a normal payment; open/build a draft invoice.
- [ ] Cancellation opens the reason dialog.
- [ ] Checkout with a positive balance is **blocked** — message: "Açık bakiyeli
      çıkış için yönetici veya muhasebe yetkisi gerekir." No override offered.
- [ ] Folio **lock/unlock** commands are **absent**.
- [ ] Hard delete is **absent** on every surface (including reservation detail).

## Accounting

- [ ] Folio, payment, refund, invoice draft/issue and credit-note actions are
      available.
- [ ] Folio **lock and unlock** are available.
- [ ] Checkout override (with reason) works for a positive-balance reservation.
- [ ] Room **assign / change / clear** commands are **absent**; check-in /
      check-out are **absent**.

## Housekeeping

- [ ] Room housekeeping state changes (clean/dirty/inspected/out-of-order) work
      from Reception and bulk "Odaları temiz işaretle".
- [ ] Check-in, check-out, cancel, no-show, delete, invoice, payment and folio
      commands are **absent** from every menu.
- [ ] A direct API attempt (e.g. replaying a check-in request) is **rejected**
      by the server ("Bu işlem için rol yetkiniz yeterli değil.").

## Staff

- [ ] Only read/navigation/copy commands appear; no destructive or financial
      commands anywhere.
- [ ] A direct API attempt at any sensitive action is **rejected** server-side.

## No self-escalation

- [ ] A staff or manager member cannot change their **own** `hotel_members.role`
      (RLS blocks the self-update; membership management is owner-only via the
      add-member flow).

## Hardening follow-up — direct bypass attempts (must ALL be rejected)

These verify authorization holds even when the UI **and** the server action are
skipped (direct Supabase RPC / Data API). Apply
`20260721054426_front_office_role_authorization_hardening.sql` first.

- [ ] Housekeeping calls `transition_pms_reservation(..., 'checked_in', ...)`
      directly → **rejected** (`rpc_role_forbidden`); the reservation is unchanged.
- [ ] Staff issues a direct Data API `update reservations set status='checked_in'`
      → **rejected** (`direct_update_forbidden`); lifecycle columns are RPC-only.
- [ ] Front office calls `checkout_reservation(..., true, 'x')` (positive-balance
      override) → **rejected** (`checkout_override_forbidden`).
- [ ] Front office calls `issue_invoice(...)` directly → **rejected**; the draft
      stays a draft. Accounting may issue.
- [ ] Housekeeping calls `create_pms_payment(...)` → **rejected**. Front office
      may charge but a `refund` is **rejected** (accounting only).
- [ ] Housekeeping updates a room number via direct `update rooms` → **rejected**
      (RLS); only `set_room_housekeeping_status` (status only) succeeds.
- [ ] Manager calls `set_hotel_member_role(..., 'owner')` or promotes another
      account to manager, or edits/deletes an owner → **all rejected**.
- [ ] A normal user inserts/updates `application_capabilities` → **rejected**.
- [ ] Owner runs the pristine delete with the WRONG confirmation → **rejected**
      (`invalid_delete_confirmation`); the exact `SIL <FIRST8>` must be typed.
- [ ] Owner runs the pristine delete on a POS-linked reservation → **rejected**
      (`reservation_has_pos_history`).

### Allowed flows

- [ ] Front office performs a normal check-in and a zero-balance checkout.
- [ ] Housekeeping changes ONLY the housekeeping status via the narrow RPC.
- [ ] Accounting issues an invoice, credits it, and performs a checkout override
      with a reason.
- [ ] Owner deletes a genuinely pristine reservation with the exact typed
      confirmation; an audit row is written and cannot be edited/deleted.
- [ ] Manager edits a lower-role staff member; owner transfers ownership through
      `transfer_hotel_ownership`, always leaving exactly one owner.

## Hardening corrections — remaining bypasses closed

The follow-up migration
`20260721160000_front_office_authz_hardening_corrections.sql` closes the last
SECURITY-DEFINER-RPC / RLS bypasses found in review. Each is covered by a
database-backed test in `tests/pms-reservation-integration.test.ts` ("corrections: …").

- [ ] **Housekeeping/staff direct reservation creation** — `create_pms_reservation`
      now runs an exact internal role gate (`pms_require_reservation_role`:
      owner/manager/front_office) AND the reservation INSERT trigger enforces the
      role in every path (direct Data API and inside the RPC). Accounting,
      housekeeping, staff, anon and cross-hotel callers are all rejected
      (`reservation_create_forbidden` / `pms_forbidden`).
- [ ] **Direct reservation INSERT** — the authenticated INSERT policy is removed;
      a direct `insert into reservations` changes zero rows for every role.
      Creation flows only through `create_pms_reservation` (staff) or
      `create_public_booking` (public booking, service-role → `auth.uid()` null →
      trusted-backend exempt).
- [ ] **Accounting direct checked-out transition** — checkout is reachable ONLY
      through `checkout_reservation`, which sets a transaction-local marker
      (`app.checkout_via_rpc`, never a caller parameter). A direct
      `transition_pms_reservation(..., 'checked_out', ...)` is rejected for every
      role (`checkout_must_use_checkout_rpc`); the balance gate, override reason,
      role check and `checkout_balance_overrides` audit can no longer be bypassed.
- [ ] **Direct folio-entry insertion** — the membership-wide INSERT policy is
      replaced by a role-aware policy plus `enforce_folio_authz`: normal charges =
      owner/manager/front_office/accounting; corrections (refund/discount/transfer/
      split/…) = owner/manager/accounting. Housekeeping/staff cannot post any
      folio movement (`folio_direct_insert_forbidden`). Append-only is unchanged.
- [ ] **Unauthorized draft-invoice edits** — membership-wide invoice
      INSERT/UPDATE/DELETE is replaced by role-aware policies
      (owner/manager/front_office/accounting for drafts) plus a typed-error
      trigger; issue/credit stay owner/manager/accounting via the existing RPCs +
      immutability triggers.
- [ ] **Unauthorized invoice-item edits** — same role-aware model on
      `invoice_items`; issued items remain immutable
      (`invoice_item_forbidden` on the direct path for low-privilege roles).
- [ ] **Partial bulk-housekeeping updates** — `set_rooms_housekeeping_status`
      (owner/manager/front_office/housekeeping) is atomic: it dedupes, validates
      the status once, verifies every room belongs to the hotel, locks
      deterministically and updates all-or-nothing. A single foreign/unknown room
      rolls the whole batch back; staff/accounting change nothing.
- [ ] **Broad reservation UPDATE / matrix mismatch** — the authenticated UPDATE
      policy is removed; edits flow only through `update_pms_reservation`
      (owner/manager/front_office — NOT accounting). Lifecycle columns stay
      RPC-only (status/checked_in_at/checked_out_at/cancelled_at/cancellation_*/
      folio_locked).
- [ ] **Capability downgrade** — every corrective upsert uses
      `greatest(existing, incoming)`; `roleAuthorization` reports **v3** and never
      resets on a corrective re-run.

## Write-path security audit

| Operation | UI surface | Server action | RPC / trigger | Required permission | Direct table write? | RLS | Transaction guarantee |
|---|---|---|---|---|---|---|---|
| Reservation create | reception/reservations | createReservation | create_pms_reservation | reservation.create (o/m/fo) | no (RPC) | no INSERT policy — denied for all | RPC internal role gate + INSERT trigger (every path) + single transaction |
| Reservation edit | detail form | updateReservation | update_pms_reservation | reservation.edit (o/m/fo, NOT accounting) | no (RPC) | no UPDATE policy — denied for all | reservation trigger enforces o/m/fo on the RPC path (auth.uid) |
| Placement / room / dates | commands | moveReservation… | set_pms_reservation_placement | reservation.edit (o/m/fo) | no (RPC) | no UPDATE policy | reservation trigger (o/m/fo) + conflict/sellability in one transaction |
| Status transition (check-in, cancel, no-show) | commands | changeReservationStatus | transition_pms_reservation | reservation.* (o/m/fo) | no (RPC) | no UPDATE policy | reservation trigger every path; checked_out REJECTED here (marker required) |
| Checkout (normal / override) | commands / detail | changeReservationStatus | checkout_reservation | reservation.check_out (o/m/fo) / checkout.override_balance (o/m/accounting) | no (RPC) | no UPDATE policy | ONLY route to checked_out (sets txn-local marker); balance gate + audit in one transaction |
| Folio lock/unlock | commands | lockFolio/unlockFolio | set_reservation_folio_lock | folio.lock / folio.unlock (o/m/accounting) | no (RPC) | no UPDATE policy | RPC role + reservation trigger folio branch (o/m/accounting) |
| Folio charge | folio | postFolioCharge / POS | (direct insert) | folio.add_charge (o/m/fo/accounting) | yes (role-gated RLS + trigger) | role-aware INSERT (o/m/fo/accounting) | enforce_folio_authz (charge class) + append-only |
| Folio correction | folio | postFolioCorrection | (direct insert) | (accounting-grade: o/m/accounting) | yes (role-gated RLS + trigger) | role-aware INSERT | enforce_folio_authz (correction class = o/m/accounting) + append-only |
| Payment / refund | folio/payments | recordPayment | create_pms_payment | payment.create (o/m/fo/accounting) / payment.refund (o/m/accounting) | no (RPC) | SELECT only | payment trigger (role by type) + append-only |
| Invoice draft | invoices | createInvoiceFromReservation / updateInvoiceRecipient / deleteInvoiceDraft | (direct insert/update/delete) | invoice.create_draft / invoice.edit_draft (o/m/fo/accounting) | yes (role-gated RLS + trigger) | role-aware INSERT/UPDATE/DELETE (o/m/fo/accounting) | enforce_invoice_draft_role + immutability (issued frozen) |
| Invoice item | invoices | addInvoiceItem / updateInvoiceItem / deleteInvoiceItem | (direct insert/update/delete) | invoice.edit_draft (o/m/fo/accounting) | yes (role-gated RLS + trigger) | role-aware INSERT/UPDATE/DELETE | enforce_invoice_item_role + immutability (issued frozen) |
| Invoice issue | invoices | issueInvoice | issue_invoice | invoice.issue (o/m/accounting) | no (RPC) | (RPC bypasses RLS) | enforce_invoice_authz (draft→issued, both paths) + gapless number in one transaction |
| Credit note | invoices | createCreditNote | create_credit_note | invoice.credit (o/m/accounting) | no (RPC) | (RPC bypasses RLS) | enforce_invoice_authz (credit, both paths) + one-per-original unique index |
| Housekeeping single | reception/room-rack | setHousekeepingStatusAction / updateRoomHousekeepingStatusAction | set_room_housekeeping_status | room.update_housekeeping (o/m/fo/housekeeping) | no (RPC) | direct rooms UPDATE denied | RPC role + column-safe |
| Housekeeping batch | reception/housekeeping | setHousekeepingStatusAction, bulkMarkRoomsClean | set_rooms_housekeeping_status | room.update_housekeeping (o/m/fo/housekeeping) | no (RPC) | direct rooms UPDATE denied | atomic all-or-nothing; dedupe; every-room-in-hotel check; deterministic lock |
| Pristine delete | detail (owner/manager) | deleteReservation | delete_pristine_reservation | reservation.hard_delete (o/m) | no (RPC) | no DELETE policy | RPC role + exact confirmation + full dependency scan + audit |
| Member role / remove / transfer | Settings → Team | updateMemberRoleAction, removeMemberAction | set_hotel_member_role / remove_hotel_member / transfer_hotel_ownership | (owner/manager hierarchy) | no (RPC) | no hotel_members UPDATE/DELETE policy | RPC hierarchy + append-only audit |
| Hotel-scope view profile | Reservations | saveViewProfile | (RLS) | view_profile.hotel_manage (o/m) | yes (role-gated RLS) | role-gated RLS owner/manager | single-row upsert |

## Deployment order (production)

The corrective migration is **additive and transactional** but depends on the
earlier migrations. Apply them **in this order** in the Supabase SQL editor (a
capability may need more than one migration — the app now lists the full ordered
set, not just the newest):

1. `202607170008_invoice_folio_reconciliation.sql`
2. `20260719133927_invoice_folio_reconciliation_corrections.sql`
3. `20260720102851_user_view_profiles.sql`
4. `20260720142531_front_office_role_authorization.sql`
5. `20260721054426_front_office_role_authorization_hardening.sql`
6. `20260721160000_front_office_authz_hardening_corrections.sql` ← this PR's follow-up

The corrective migration performs an **object preflight** at the top: if a
prerequisite object is missing it raises `migration_prerequisite_missing` naming
the required migration and aborts **before any change** (nothing is partially
applied). Do **not** trust migration history alone — the preflight checks the
actual objects (`has_hotel_role`, `enforce_reservation_authz`,
`checkout_reservation(4-arg)`, `create_pms_reservation`, `update_pms_reservation`,
`application_capabilities`, `folio_entries`, `invoices`/`invoice_items`). The
migration is idempotent: re-running it creates no duplicate policies/triggers/
capability rows and never downgrades a version.

## Missing-migration behaviour (fail closed)

Test on a database where the new migration is **not** applied:

- [ ] Saving a view profile shows the owner/manager warning and does **not**
      claim the profile was saved.
- [ ] Checkout override is disabled / reports "Bu özellik için veritabanı
      güncellemesi henüz uygulanmamış." — no silent unsafe write.
- [ ] Invoice issue / credit-note operations fail closed with the same class of
      message; there is no direct-table fallback.
- [ ] `front_office_capabilities()` (or its fallback) reports the missing
      capabilities and the required migration filenames to owner/manager only.
