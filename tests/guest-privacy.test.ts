import test from "node:test";
import assert from "node:assert/strict";
import { buildGuestExport } from "../lib/guests/privacy-export";
import { getGuestPrivacyStrings, guestPrivacyNotice } from "../lib/guests/privacy-i18n";
import { hasPermission } from "../lib/auth/permissions";

test("the export contains the guest's data and no internal keys", () => {
  const file = buildGuestExport({
    hotelName: "Almhof",
    generatedOn: "2026-12-24",
    guest: { id: "g", hotel_id: "h", last_name: "Huber", email: "a@b.at", tax_id: "ATU1", notes: null, vip: false, city: "" },
    stays: [{ id: "r", primary_guest_id: "g", check_in: "2026-01-01", notes: "Tee" }],
    registrationForms: [{ legal_last_name: "Huber", missing_required_fields: [], document_number: "P1" }],
    onlineBookings: [{ guest_email: "a@b.at", public_token: "secret", idempotency_key: "k", quote: { a: 1 } }],
    invoices: [{ invoice_number: "2026-0001" }],
  });
  assert.deepEqual(file.guest, { last_name: "Huber", email: "a@b.at", tax_id: "ATU1", vip: false });
  assert.deepEqual(file.stays, [{ check_in: "2026-01-01", notes: "Tee" }]);
  assert.deepEqual(file.registration_forms, [{ legal_last_name: "Huber", document_number: "P1" }]);
  assert.deepEqual(file.online_bookings, [{ guest_email: "a@b.at" }]);
  assert.doesNotMatch(JSON.stringify(file), /secret|hotel_id/);
});

test("only owner and manager answer privacy requests", () => {
  assert.ok(hasPermission("owner", "guest.privacy") && hasPermission("manager", "guest.privacy"));
  for (const role of ["front_office", "housekeeping", "accounting", "staff"] as const) assert.equal(hasPermission(role, "guest.privacy"), false);
});

test("privacy texts exist in every language and the notice is a fixed list", () => {
  const de = getGuestPrivacyStrings("de");
  for (const language of ["en", "tr"]) {
    const other = getGuestPrivacyStrings(language);
    assert.deepEqual(Object.keys(other), Object.keys(de));
    for (const [key, value] of Object.entries(other)) assert.notEqual(value, de[key as keyof typeof de], key);
  }
  assert.equal(guestPrivacyNotice("reduced"), "reduced");
  assert.equal(guestPrivacyNotice("<b>x</b>"), null);
});
