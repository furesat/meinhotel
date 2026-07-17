// Issued invoices must render from the immutable seller/stay snapshot frozen at
// issuance (migration 202607170007), never from mutable live hotel/guest rows.
// Drafts still preview live data. This module isolates the single cast needed to
// read the snapshot columns until types/database.ts is regenerated.

export type PdfSeller = {
  name: string;
  legal_name: string | null;
  legal_address: string | null;
  address_street: string | null;
  address_zip: string | null;
  address_city: string | null;
  country: string | null;
  tax_id: string | null;
  iban: string | null;
  bic: string | null;
  invoice_footer: string | null;
  contact_email: string | null;
  contact_phone: string | null;
};

export type LiveHotelSeller = PdfSeller;

// Snapshot columns added by 202607170007 (not yet in the generated types).
type InvoiceSnapshotRow = {
  status?: string | null;
  seller_name?: string | null;
  seller_legal_name?: string | null;
  seller_address?: string | null;
  seller_postal_code?: string | null;
  seller_city?: string | null;
  seller_country?: string | null;
  seller_vat_id?: string | null;
  seller_iban?: string | null;
  seller_bic?: string | null;
  seller_email?: string | null;
  seller_phone?: string | null;
  seller_footer?: string | null;
  stay_guest_name?: string | null;
  stay_check_in?: string | null;
  stay_check_out?: string | null;
  stay_room_number?: string | null;
  stay_reservation_ref?: string | null;
};

/** An issued or cancelled invoice is a frozen legal document. */
export function invoiceIsFrozen(status: string | null | undefined): boolean {
  return status === "issued" || status === "cancelled";
}

function snap(invoice: unknown): InvoiceSnapshotRow {
  return (invoice ?? {}) as InvoiceSnapshotRow;
}

/**
 * Seller block for the invoice PDF/detail. Frozen invoices read their own
 * snapshot; drafts fall back to the live hotel record.
 */
export function sellerForInvoice(invoice: { status: string | null }, liveHotel: LiveHotelSeller): PdfSeller {
  if (!invoiceIsFrozen(invoice.status)) return liveHotel;
  const s = snap(invoice);
  return {
    name: s.seller_name ?? liveHotel.name,
    legal_name: s.seller_legal_name ?? null,
    legal_address: s.seller_address ?? null,
    address_street: null,
    address_zip: s.seller_postal_code ?? null,
    address_city: s.seller_city ?? null,
    country: s.seller_country ?? null,
    tax_id: s.seller_vat_id ?? null,
    iban: s.seller_iban ?? null,
    bic: s.seller_bic ?? null,
    invoice_footer: s.seller_footer ?? null,
    contact_email: s.seller_email ?? null,
    contact_phone: s.seller_phone ?? null,
  };
}

export type StaySnapshot = {
  guestName: string | null;
  checkIn: string | null;
  checkOut: string | null;
  roomNumber: string | null;
  reservationRef: string | null;
};

/** Frozen stay details for a rendered document, or null for a draft. */
export function staySnapshotForInvoice(invoice: { status: string | null }): StaySnapshot | null {
  if (!invoiceIsFrozen(invoice.status)) return null;
  const s = snap(invoice);
  return {
    guestName: s.stay_guest_name ?? null,
    checkIn: s.stay_check_in ?? null,
    checkOut: s.stay_check_out ?? null,
    roomNumber: s.stay_room_number ?? null,
    reservationRef: s.stay_reservation_ref ?? null,
  };
}
