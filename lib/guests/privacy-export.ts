// The file a hotel hands to a guest who asks what is stored about them
// (Art. 15 / 20 GDPR). Pure: rows in, plain object out.

type Row = Record<string, unknown>;

// Ids and tenant keys mean nothing to the guest.
const INTERNAL = /^(id|hotel_id|.*_id|idempotency_key|public_token|quote|missing_required_fields|slot_key|ordinal)$/;
const KEEP = new Set(["tax_id"]);

function readable(row: Row): Row {
  return Object.fromEntries(
    Object.entries(row).filter(([key, value]) => (KEEP.has(key) || !INTERNAL.test(key)) && value !== null && value !== "" && typeof value !== "object"),
  );
}

export function buildGuestExport(input: {
  hotelName: string;
  generatedOn: string;
  guest: Row;
  stays: Row[];
  registrationForms: Row[];
  onlineBookings: Row[];
  invoices: Row[];
}) {
  return {
    hotel: input.hotelName,
    generated_on: input.generatedOn,
    guest: readable(input.guest),
    stays: input.stays.map(readable),
    registration_forms: input.registrationForms.map(readable),
    online_bookings: input.onlineBookings.map(readable),
    invoices: input.invoices.map(readable),
  };
}
