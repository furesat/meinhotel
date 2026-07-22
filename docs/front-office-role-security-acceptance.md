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
| Folio charge | folio/POS | postFolioCharge / postFolioChargeFromProduct / POS | create_folio_charge / create_product_folio_charge / post_pos_product_charges / settle_pos_check_room_charge | folio.add_charge (o/m/fo/accounting) | NO (RPC-only; no INSERT policy) | SELECT + append-only only | RPC role + folio-lock + tenant + idempotency in one transaction |
| Folio correction | folio | postFolioCorrection | create_folio_correction | (accounting-grade: o/m/accounting) | NO (RPC-only) | SELECT + append-only only | RPC role + reason + internal sign + append-only compensating entry |
| Payment / refund | folio/payments | recordPayment | create_pms_payment | payment.create (o/m/fo/accounting) / payment.refund (o/m/accounting) | NO (RPC-only; no INSERT policy) | SELECT only | RPC exact role by type + payment trigger + append-only |
| Invoice draft | invoices | createInvoiceFromReservation / updateInvoiceRecipient / deleteInvoiceDraft | (direct draft insert/update/delete) | invoice.create_draft / invoice.edit_draft (o/m/fo/accounting) | draft only (role-gated RLS + trigger) | role-aware INSERT/UPDATE/DELETE (o/m/fo/accounting) | enforce_invoice_authz (clean draft, no fiscal fields) + enforce_invoice_draft_role + immutability |
| Invoice item | invoices | addInvoiceItem / updateInvoiceItem / deleteInvoiceItem | (direct draft insert/update/delete) | invoice.edit_draft (o/m/fo/accounting) | draft only (role-gated RLS + trigger) | role-aware INSERT/UPDATE/DELETE | enforce_invoice_item_role (parent-draft, same-hotel, value validation) + immutability |
| Invoice issue | invoices | issueInvoice | issue_invoice | invoice.issue (o/m/accounting) | NO (RPC-only; marker-gated) | (RPC bypasses RLS) | enforce_invoice_authz requires app.invoice_issue_via_rpc marker + accounting role + gapless number, one transaction |
| Credit note | invoices | createCreditNote | create_credit_note | invoice.credit (o/m/accounting) | NO (RPC-only; marker-gated) | (RPC bypasses RLS) | enforce_invoice_authz requires app.credit_note_via_rpc marker + accounting role + one-per-original |
| Housekeeping single | reception/room-rack | setHousekeepingStatusAction / updateRoomHousekeepingStatusAction | set_room_housekeeping_status | room.update_housekeeping (o/m/fo/housekeeping) | no (RPC) | direct rooms UPDATE denied | RPC role + column-safe |
| Housekeeping batch | reception/housekeeping | setHousekeepingStatusAction, bulkMarkRoomsClean | set_rooms_housekeeping_status | room.update_housekeeping (o/m/fo/housekeeping) | no (RPC) | direct rooms UPDATE denied | atomic all-or-nothing; dedupe; every-room-in-hotel check; deterministic lock |
| Pristine delete | detail (owner/manager) | deleteReservation | delete_pristine_reservation | reservation.hard_delete (o/m) | no (RPC) | no DELETE policy | RPC role + exact confirmation + full dependency scan + audit |
| Member role / remove / transfer | Settings → Team | updateMemberRoleAction, removeMemberAction | set_hotel_member_role / remove_hotel_member / transfer_hotel_ownership | (owner/manager hierarchy) | no (RPC) | no hotel_members UPDATE/DELETE policy | RPC hierarchy + append-only audit |
| Hotel-scope view profile | Reservations | saveViewProfile | (RLS) | view_profile.hotel_manage (o/m) | yes (role-gated RLS) | role-gated RLS owner/manager | single-row upsert |

## Financial transaction boundary

The `20260721170000_front_office_financial_transaction_hardening.sql` migration
makes every financial posting flow through a scoped, atomic, idempotent
SECURITY DEFINER RPC. Direct table writes to `folio_entries` and `payments` are
denied for **every** authenticated role, and invoice fiscal transitions
(issue / credit / cancel) are impossible without a transaction-local marker set
only inside the approved RPC.

| Operation | Direct table write | Approved RPC | Required role | Idempotent | Folio-lock aware | Atomic |
|---|---:|---|---|---:|---:|---:|
| Manual folio charge | No | `create_folio_charge` | o/m/fo/accounting | Yes | Yes | Yes |
| Product charge | No | `create_product_folio_charge` | o/m/fo/accounting | Yes | Yes | Yes |
| POS product charge (batch) | No | `post_pos_product_charges` | o/m/fo/accounting | Yes | Yes | Yes |
| POS check → room | No | `settle_pos_check_room_charge` | o/m/fo/accounting | Yes | Yes | Yes |
| Folio correction | No | `create_folio_correction` | o/m/accounting | Yes | Yes | Yes |
| Payment | No | `create_pms_payment` | o/m/fo/accounting | Yes | Yes | Yes |
| Refund | No | `create_pms_payment` | o/m/accounting | Yes | Yes | Yes |
| Invoice issue | No | `issue_invoice` | o/m/accounting | Yes | N/A | Yes |
| Credit note | No | `create_credit_note` | o/m/accounting | Yes | N/A | Yes |

### Manual bypass tests (all must be REJECTED despite holding the permission)

- [ ] Accounting directly runs `update invoices set status='issued'` on a draft →
      rejected (`invoice_issue_rpc_required`); the invoice stays a draft.
- [ ] Accounting directly `insert`s a `type='credit_note'` invoice → rejected
      (`credit_note_rpc_required`).
- [ ] Front office directly `insert`s into `payments` → rejected (no INSERT
      policy); zero rows written. Payments flow only through `create_pms_payment`.
- [ ] Owner directly `insert`s into `folio_entries` → rejected (no INSERT
      policy); zero rows. Charges flow only through the folio RPCs.
- [ ] Front office calls `create_folio_correction(...)` → rejected
      (`financial_transaction_forbidden`); corrections are owner/manager/accounting.
- [ ] Front office calls `create_pms_payment(..., 'refund', ...)` → rejected;
      refunds are owner/manager/accounting.
- [ ] A charge on a **locked** folio via `create_folio_charge` → rejected
      (`folio_locked`).
- [ ] `service_role` calls `issue_invoice` / `create_credit_note` /
      `create_pms_payment` → rejected (fiscal RPCs are `authenticated`-only).

### Capability exactness + anti-downgrade

- [ ] `front_office_capabilities()` reports each capability's `available` using
      the **same** exact-object helper functions the migration uses for
      registration (`front_office_has_checkout_v2_objects`,
      `front_office_has_invoice_reconciliation_v2_objects`,
      `front_office_has_role_authorization_v3_objects`,
      `front_office_has_financial_transaction_objects`). Dropping any required
      object flips `available` to false at runtime — no name-only false positives.
- [ ] `application_capabilities` has an anti-downgrade trigger: a direct UPDATE
      lowering `capability_version` is rejected (`capability_version_downgrade`);
      equal/higher is allowed. A re-run of an older migration cannot silently
      downgrade a newer installed version.
- [ ] `front_office_authz_manifest()` reads the migration-owned
      `front_office_permission_roles` table (single SQL source); the DB-backed
      reconciliation test compares it directly to the TypeScript
      `PERMISSION_MATRIX` and runs behavioural per-role checks.

## Financial idempotency & replay integrity

`20260721180000_front_office_financial_idempotency_corrections.sql` makes every
folio RPC **payload-bound idempotent** through a real transaction registry, adds
target-guest/reservation validation, and makes a folio-correction reason
mandatory. Covered by DB-backed tests in `tests/pms-reservation-integration.test.ts`
("idempotency: …") and source invariants in `tests/folio-idempotency.test.ts`.

- **Idempotency registry** — `public.financial_txn_idempotency` with a hard
  uniqueness guarantee `unique (hotel_id, operation_type, idempotency_key)`. RLS
  is ON with **no policies** (authenticated can neither read nor write); a
  `before insert/update/delete` guard rejects the direct authenticated path. The
  only writers are the SECURITY DEFINER folio RPCs.
- **Canonical fingerprint** — built INSIDE PostgreSQL from server-validated,
  normalized values (`jsonb_build_object` → `md5`; jsonb sorts keys, and
  `trim_scale()` normalizes `1`, `1.0`, `1.00`). Never trusts a browser
  fingerprint. POS batches consolidate duplicate product ids, sort by product id,
  and derive price/tax/routing server-side before fingerprinting.
- **Claim/complete flow** — `pms_txn_idem_claim` takes a transaction advisory
  lock on the identity, then: same key + same fingerprint → replay
  (`idempotent_replay=true`); same key + different fingerprint →
  `folio_idempotency_conflict`; first request → reserve a `pending` row (rolled
  back with the transaction on failure, so a retry after a *failed* attempt can
  still succeed) and `pms_txn_idem_complete` finalizes it. The unique index is
  the backstop even if a future code path forgets the lock.
- **Operations covered** — `create_folio_charge` (`folio_charge`),
  `create_product_folio_charge` (`product_folio_charge`, replay ALWAYS by the
  operation key — a null `external_ref` is fully retry-safe),
  `create_folio_correction` (`folio_correction`), `post_pos_product_charges`
  (`pos_product_charge`, keyed on the external transaction ref),
  `settle_pos_check_room_charge` (`pos_room_settlement`, keyed on the immutable
  check id; a replay can never be redirected to a different reservation).
- **Stable app tokens** — server actions no longer mint a fresh UUID per
  execution. Folio forms hold a client-only token in a ref (never rendered into
  SSR HTML) and reuse it for every retry; POS settlement uses the check id; the
  external POS route uses the terminal's external transaction ref. A lost-response
  retry is de-duplicated.
- **Target guest** — `pms_guest_in_reservation` requires the target guest to be
  the reservation's primary, an additional `reservation_guests` guest, or a
  `stay_guests` occupant. A same-hotel guest of another reservation is rejected
  (`folio_target_guest_invalid`); cross-hotel is rejected; null is allowed.
- **Mandatory correction reason** — the form schema and the RPC both require a
  trimmed, non-blank, length-checked reason
  (`folio_correction_reason_required`); the exact user text is persisted in the
  append-only audit note. The one-tap storno/refund posts an entry-specific
  reason, never a generic synthesized default.
- **Capability v2** — `financialTransactions` is v2, `available` only when the
  registry, its unique constraint, `pms_txn_idem_claim`, `pms_guest_in_reservation`
  and the corrected RPCs all exist; the app requires v2 (fails closed below it).
  The `application_capabilities` anti-downgrade trigger blocks v2 → v1.

## POS and correction integrity boundary

`20260721190000_front_office_pos_and_correction_integrity.sql` closes the
remaining POS / folio-correction integrity gaps. Covered by DB-backed tests in
`tests/pms-reservation-integration.test.ts` ("pos integrity: …", "transfer: …",
"correction: …", "guest helper: …", "pos/correction integrity: …") and source
invariants in `tests/folio-idempotency.test.ts`.

- **Mandatory external POS idempotency** — `POST /api/pos/charge` no longer
  invents a UUID when the caller omits a key. The stable identity comes from the
  JSON `externalRef` **or** the `Idempotency-Key` header; when both are supplied
  they must be **identical** (else `pos_idempotency_key_mismatch`). The key is
  validated 8–200 chars against the DB alphabet; missing/malformed →
  `pos_idempotency_key_required` (HTTP 400). It is never derived from the mutable
  lines/timestamp/guest, so a lost-response retry always de-duplicates.
- **POS quantity validation in PostgreSQL** — `post_pos_product_charges` now
  validates **every raw JSON line before any casting/aggregation**: the item is
  an object naming a valid-UUID, active product in the hotel, and the quantity is
  a finite decimal `> 0` within a reasonable bound (default `1` only when absent).
  `0`, `-1`, `"-1"`, `"abc"`, an excessive quantity, a missing/malformed/unknown/
  inactive/cross-hotel product each raise `pos_quantity_invalid` /
  `pos_item_invalid`. A single bad line **rolls back the whole batch** (no
  registry row, no folio entry) — the front office can never mint a credit through
  a negative quantity.
- **Net-zero transfers (separate from corrections)** — a new atomic
  `public.transfer_folio_amount(...)` (owner/manager/accounting) posts **two
  linked, append-only** entries that share one `transfer_group_id`: a source leg
  (`-amount`, at the source window/guest) and a destination leg (`+amount`, at the
  destination). The net balance change is **exactly zero**; both commit or
  neither. It validates a positive amount, source ≠ destination, the source
  belongs to the reservation/hotel, both guests belong to the reservation, the
  transfer stays within the source's remaining transferable amount
  (`folio_transfer_exceeds_remaining`), the folio lock, a real reason and a stable
  key. `create_folio_correction` is now restricted to **crediting ops only**
  (`refund`/`discount`); `transfer`/`split` are removed from it and from the UI
  correction select.
- **Over-refund / over-discount protection** — when a correction names a source
  entry, `create_folio_correction` locks it `FOR UPDATE`, verifies it is a
  positive charge of the same hotel/reservation, and caps the credit at the
  **remaining correctable amount** (original − already-linked refund/discount).
  A request over the remaining amount is rejected with
  `folio_correction_exceeds_remaining`; the row lock serializes two concurrent
  corrections against the same source so they cannot jointly over-refund.
- **Internal-only guest helper** — `pms_guest_in_reservation` is a relationship
  helper: `EXECUTE` is revoked from `public`/`anon`/`authenticated` (only
  `service_role` is kept). A direct authenticated/anon probe is denied at the
  function-privilege layer (surfaced as `guest_relation_probe_forbidden`); the
  trusted SECURITY DEFINER folio RPCs still reach it via ownership.
- **Capability v3** — `financialTransactions` is v3, `available` only when the
  paired transfer RPC, the hardened POS/correction bodies, the `transfer_group_id`
  column and the internal-only guest helper all exist (in addition to the v2
  registry objects); the app requires v3 (fails closed below it). The
  anti-downgrade trigger blocks v3 → v2 and v3 → v1.

## Shared folio source-allocation boundary

`20260721200000_front_office_folio_source_allocation_integrity.sql` closes the
shared-source-allocation gap left by v3: corrections and transfers had SEPARATE
remaining-amount pools, so a 100 € charge could be over-allocated (e.g. 80 €
refund AND 80 € transfer = 160 €). Covered by DB-backed tests in
`tests/pms-reservation-integration.test.ts` ("source allocation: …").

- **One shared allocation pool** — a single canonical helper
  `public.pms_folio_source_consumed_cents(hotel, source)` returns everything
  already allocated against a charge: refund + discount (storno is posted as a
  discount) + transfer-out (negative) legs, all linked by `source_entry_id`. BOTH
  `create_folio_correction` and `transfer_folio_amount` compute
  `remaining = charge − consumed` from it, so 80 € refunded leaves only 20 €
  transferable and vice-versa (`folio_correction_exceeds_remaining` /
  `folio_transfer_exceeds_remaining`).
- **Same source row lock** — both operations `SELECT … FOR UPDATE` the *original*
  source row (and the reservation via `pms_folio_txn_guard`) before reading the
  shared consumed amount, so a concurrent correction and transfer against one
  charge are serialized and can never jointly over-allocate.
- **Charge-only eligible sources** — a correction/transfer source must be a
  genuine charge (`entry_type = 'charge'`, positive amount). A positive
  transfer-in leg, a refund/discount entry, a payment, or any non-charge is
  rejected with a **distinguishable** typed error `folio_source_not_allocatable`
  (kept separate from the generic `folio_source_invalid`/`folio_transfer_invalid`).
- **Source-anchored transfers** — the transfer source window and source guest are
  derived from the original charge, not caller-controlled. A conflicting
  caller-supplied `from_window`/`from_guest` is rejected with a **distinguishable**
  typed error `folio_transfer_source_mismatch`, never silently overridden.
- **Internal-only helper** — `pms_folio_source_consumed_cents` `EXECUTE` is
  revoked from `public`/`anon`/`authenticated` (only `service_role` kept); the
  SECURITY DEFINER RPCs reach it via ownership.
- **Capability v4** — `financialTransactions` is v4, `available` only when the
  shared helper exists, is internal-only, and BOTH the correction and transfer
  bodies consult it (in addition to the v3 objects); the app requires v4 (fails
  closed below it). The anti-downgrade trigger blocks v4 → v3/v2/v1.

### Operation matrix

| Operation | Stable key required | Direct write | RPC | Net balance effect | Reason |
| --- | --- | --- | --- | --- | --- |
| POS product charge | Yes | No | `post_pos_product_charges` | Positive | N/A |
| Refund / discount | Yes | No | `create_folio_correction` | Negative | Operator required |
| Transfer / split | Yes | No | `transfer_folio_amount` | Zero | Operator required |
| POS room settlement | Check id | No | `settle_pos_check_room_charge` | Positive | N/A |

External POS requests without a stable key are rejected; negative POS quantities
are rejected in PostgreSQL; transfer/split are paired net-zero transactions;
source corrections **and** transfers cannot exceed the shared remaining amount of
the source charge; row corrections require operator-entered reasons; the
guest-link and source-allocation helpers are internal-only.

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
6. `20260721160000_front_office_authz_hardening_corrections.sql`
7. `20260721170000_front_office_financial_transaction_hardening.sql`
8. `20260721180000_front_office_financial_idempotency_corrections.sql`
9. `20260721190000_front_office_pos_and_correction_integrity.sql`
10. `20260721200000_front_office_folio_source_allocation_integrity.sql` ← this PR's sixth-round follow-up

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
