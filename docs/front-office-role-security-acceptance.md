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

## Write-path security audit

| Operation | UI surface | Server action | RPC / trigger | Required permission | Direct table write? | Enforcement |
|---|---|---|---|---|---|---|
| Reservation create | reception/reservations | createReservation | create_pms_reservation | reservation.create | no (RPC) | RPC membership + reservation trigger (direct-API insert gated) |
| Reservation edit | detail form | updateReservation | update_pms_reservation | reservation.edit | no (RPC) | reservation trigger (role via auth.uid) |
| Status transition (check-in/out, cancel, no-show) | commands | changeReservationStatus | transition_pms_reservation | reservation.* | no | reservation trigger enforces role in every path |
| Checkout (normal / override) | commands / detail | changeReservationStatus | checkout_reservation | reservation.check_out / checkout.override_balance | no | RPC internal role checks (both paths) |
| Folio lock/unlock | commands | lockFolio/unlockFolio | set_reservation_folio_lock | folio.lock / folio.unlock | no (RPC) | RPC role + reservation trigger (direct folio_locked denied) |
| Housekeeping status | reception/room-rack/housekeeping | setHousekeepingStatusAction, bulkMarkRoomsClean | set_room_housekeeping_status | room.update_housekeeping | no (RPC) | RPC role + column-safe; direct rooms UPDATE = owner/manager only |
| Payment / refund | folio/payments | recordPayment | create_pms_payment | payment.create / payment.refund | no (RPC) | payment trigger (role by type) |
| Invoice draft / issue / credit | invoices | invoice actions | direct insert / issue_invoice / create_credit_note | invoice.* | draft insert direct (gated) | invoice trigger (issue/credit both paths; draft direct-API gated) |
| Pristine delete | detail (owner/manager) | deleteReservation | delete_pristine_reservation | reservation.hard_delete | no (RPC) | RPC role + exact confirmation + full dependency scan + audit |
| Member role / remove / transfer | Settings → Team | updateMemberRoleAction, removeMemberAction | set_hotel_member_role / remove_hotel_member / transfer_hotel_ownership | (owner/manager hierarchy) | no (RPC) | RPC hierarchy + audit; no direct hotel_members UPDATE/DELETE policy |
| Hotel-scope view profile | Reservations | saveViewProfile | (RLS) | view_profile.hotel_manage | yes (role-gated RLS) | RLS owner/manager |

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
