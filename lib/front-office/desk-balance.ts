// What the front desk owes-figure actually means.
//
// Two different, both-correct numbers exist for one reservation:
//
//   * INVOICED balance — calculate_reservation_balance(): issued invoices minus
//     payments. This is the legal receivable and the only figure checkout is
//     allowed to act on.
//   * CURRENT due — what the guest owes right now, which also includes folio
//     charges that have not been put on any invoice yet (minibar, restaurant,
//     POS room charges posted during the stay).
//
// The desk used to headline the invoiced balance, so an in-house guest with
// € 500 of unbilled consumption and no invoice yet read "0,00 €". That is the
// number a receptionist reads out to the guest, so it has to be the current
// due — with the invoiced balance kept visible beside it.
//
// Deliberately NOT derived from buildFolio: that sums invoices + folio entries
// unconditionally, and because nothing ever links a folio entry to an invoice
// row, the same consumption is counted twice there.
//
// THE ACCOMMODATION TWIN. There is one charge the PMS really does record twice,
// in two unlinked places:
//
//   * post_full_reservation_stay() / post_reservation_accommodation_night()
//     write the room charge onto the folio as entries with source
//     'accommodation' (202607230001_reservation_pricing_snapshot.sql).
//   * createInvoiceFromReservation() rebuilds the room charge from the pricing
//     model — snapshot, rate engine or category fallback — and EVERY branch of
//     it emits accommodation lines. It never reads or links the folio.
//
// So once a reservation invoice is issued, the room charge is inside
// invoicedOpenCents, and its folio twin (which still carries no invoice_id,
// because no code path ever sets one) must not be added on top. A three-night
// 300 € stay that was posted and then invoiced would otherwise headline 600 €.
// Cancelling the invoice — which a credit note does — puts the folio twin back
// into the unbilled figure, matching what calculate_reservation_balance drops.
//
// Non-accommodation folio charges are never pulled onto a reservation invoice
// by any code path, so they always count as unbilled.

/** folio_entries.source value written by the accommodation posting RPCs. */
const ACCOMMODATION_SOURCE = "accommodation";

export type DeskFolioEntry = {
  amount_cents: number;
  invoice_id?: string | null;
  payment_id?: string | null;
  /** folio_entries.source — 'accommodation' rows are the room charge itself. */
  source?: string | null;
};

export type DeskBalanceOptions = {
  /**
   * The caller's folio page size. When it fetched that many rows there may be
   * more, and the unbilled figure is then only a lower bound.
   */
  entryLimit?: number;
  /**
   * True when the reservation has an ISSUED invoice. Every reservation invoice
   * contains the accommodation lines, so the room charge is then already inside
   * invoicedOpenCents and its folio twin must not be counted again.
   */
  accommodationInvoiced?: boolean;
};

export type DeskBalanceView = {
  /** Legal receivable: issued invoices minus payments. Checkout uses this. */
  invoicedOpenCents: number;
  /** Folio charges not yet on any invoice. */
  unbilledCents: number;
  /** What the guest owes right now — the figure the desk headlines. */
  currentDueCents: number;
  /**
   * Accommodation folio charges left out of `unbilledCents` because an issued
   * invoice already bills them. Kept visible so the suppression is auditable.
   */
  accommodationOnInvoiceCents: number;
  /** True when unbilled charges make the two figures disagree. */
  differs: boolean;
  /**
   * The caller fetched a capped page of entries, so `unbilledCents` is a lower
   * bound and must be shown as incomplete rather than as a total.
   */
  truncated: boolean;
};

/**
 * Combine the canonical balance with the unbilled folio charges.
 */
export function deskBalanceView(
  invoicedOpenCents: number,
  entries: readonly DeskFolioEntry[],
  options: DeskBalanceOptions = {},
): DeskBalanceView {
  const { entryLimit, accommodationInvoiced = false } = options;
  let unbilledCents = 0;
  let accommodationOnInvoiceCents = 0;
  for (const entry of entries) {
    // A row already on an invoice, or a payment row, is not an unbilled charge.
    if (entry.invoice_id || entry.payment_id) continue;
    if (accommodationInvoiced && entry.source === ACCOMMODATION_SOURCE) {
      accommodationOnInvoiceCents += entry.amount_cents;
      continue;
    }
    unbilledCents += entry.amount_cents;
  }
  const truncated = typeof entryLimit === "number" && entries.length >= entryLimit;
  return {
    invoicedOpenCents,
    unbilledCents,
    currentDueCents: invoicedOpenCents + unbilledCents,
    accommodationOnInvoiceCents,
    differs: unbilledCents !== 0,
    truncated,
  };
}
