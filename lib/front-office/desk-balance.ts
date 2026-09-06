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
// Deliberately NOT derived from buildFolio: that sums invoices + folio entries,
// and because nothing ever links a folio entry to an invoice row, the same
// consumption can be counted twice. Here an entry counts only while it belongs
// to no invoice and is not itself a payment.

export type DeskFolioEntry = {
  amount_cents: number;
  invoice_id?: string | null;
  payment_id?: string | null;
};

export type DeskBalanceView = {
  /** Legal receivable: issued invoices minus payments. Checkout uses this. */
  invoicedOpenCents: number;
  /** Folio charges not yet on any invoice. */
  unbilledCents: number;
  /** What the guest owes right now — the figure the desk headlines. */
  currentDueCents: number;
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
 *
 * `entryLimit` is the caller's page size: when it fetched that many rows there
 * may be more, and the unbilled figure is then only a lower bound.
 */
export function deskBalanceView(
  invoicedOpenCents: number,
  entries: readonly DeskFolioEntry[],
  entryLimit?: number,
): DeskBalanceView {
  const unbilledCents = entries.reduce(
    (sum, entry) => (!entry.invoice_id && !entry.payment_id ? sum + entry.amount_cents : sum),
    0,
  );
  const truncated = typeof entryLimit === "number" && entries.length >= entryLimit;
  return {
    invoicedOpenCents,
    unbilledCents,
    currentDueCents: invoicedOpenCents + unbilledCents,
    differs: unbilledCents !== 0,
    truncated,
  };
}
