// The one charge this PMS records twice, in two places nothing links.
//
//   * post_full_reservation_stay() / post_reservation_accommodation_night()
//     write the room charge onto the folio, tagged folio_entries.source =
//     'accommodation' (202607230001_reservation_pricing_snapshot.sql).
//   * createInvoiceFromReservation() rebuilds the same room charge from the
//     pricing model — commercial snapshot, rate engine or category fallback —
//     and EVERY branch of it emits accommodation lines. It never reads the folio
//     and never writes folio_entries.invoice_id; no code path anywhere does.
//
// So a stay that was posted and then invoiced exists twice, and any view that
// adds folio charges to invoice charges bills the guest twice for their room.
//
// The reconciliation rule: while an ISSUED invoice exists for the reservation,
// the invoice is the representation and the folio twin is suppressed. Cancelling
// the invoice — which a credit note does — flips it back, matching what
// calculate_reservation_balance() counts. Draft invoices deliberately do NOT
// suppress the folio twin: a draft is not a receivable and is not in the
// canonical balance either, so the folio row is still the only real charge.

export const ACCOMMODATION_FOLIO_SOURCE = "accommodation";

/**
 * True when the reservation's room charge is already represented by an issued
 * invoice, so its folio twin must not be counted on top.
 */
export function accommodationIsInvoiced(
  invoices: readonly { type?: string | null; status?: string | null }[],
): boolean {
  return invoices.some((invoice) => invoice.type === "invoice" && invoice.status === "issued");
}

/** True for a folio row that is the already-invoiced room charge. */
export function isAccommodationTwin(
  entry: { source?: string | null },
  accommodationInvoiced: boolean,
): boolean {
  return accommodationInvoiced && entry.source === ACCOMMODATION_FOLIO_SOURCE;
}
