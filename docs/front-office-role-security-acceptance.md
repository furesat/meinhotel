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
