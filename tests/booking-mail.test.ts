import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGuestConfirmation,
  buildHotelNotification,
  resolveHotelRecipient,
  escapeHtml,
  type BookingEmailData,
} from "../lib/mail/booking-confirmation";

const base: BookingEmailData = {
  hotelName: "Dorana Art Hotel",
  guestFirstName: "Anna",
  guestLastName: "Müller",
  guestEmail: "anna@example.com",
  guestPhone: "+49 30 123",
  checkIn: "2026-08-10",
  checkOut: "2026-08-13",
  nights: 3,
  adults: 2,
  childAges: [4, 9],
  roomTypeName: "Deluxe Oda",
  planLabel: "Best Available Rate (Yarım Pansiyon)",
  totalCents: 66900,
  currency: "EUR",
  reference: "AB12CD34",
  status: "inquiry",
  note: "Geç giriş yapacağız",
};

test("guest confirmation carries the stay facts and inquiry wording", () => {
  const mail = buildGuestConfirmation(base);
  assert.ok(mail.subject.includes("AB12CD34"));
  assert.ok(mail.subject.includes("Talebiniz"));
  assert.ok(mail.text.includes("2026-08-10"));
  assert.ok(mail.text.includes("3 gece"));
  assert.ok(mail.text.includes("2 yetişkin + 2 çocuk (4, 9)"));
  assert.ok(mail.text.includes("€669.00") || mail.text.includes("669"));
  assert.ok(mail.html.includes("Anna Müller"));
});

test("confirmed status switches the guest wording", () => {
  const mail = buildGuestConfirmation({ ...base, status: "confirmed" });
  assert.ok(mail.subject.includes("Onayı"));
  assert.ok(mail.text.includes("onaylanmıştır"));
});

test("hotel notification includes guest contact details and note", () => {
  const mail = buildHotelNotification(base);
  assert.ok(mail.subject.includes("Anna Müller"));
  assert.ok(mail.text.includes("anna@example.com"));
  assert.ok(mail.text.includes("+49 30 123"));
  assert.ok(mail.text.includes("Geç giriş yapacağız"));
});

test("html output escapes markup in guest-controlled fields", () => {
  const mail = buildHotelNotification({ ...base, note: '<img src=x onerror="x">' });
  assert.ok(!mail.html.includes("<img"));
  assert.ok(mail.html.includes("&lt;img"));
});

test("escapeHtml covers the critical characters", () => {
  assert.equal(escapeHtml(`<a href="x">&'`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
});

test("resolveHotelRecipient prefers the reservationEmail setting", () => {
  const settings = { hotelDefinition: { general: { reservationEmail: "rez@otel.com" } } };
  assert.equal(resolveHotelRecipient(settings, "info@otel.com"), "rez@otel.com");
  assert.equal(resolveHotelRecipient({}, "info@otel.com"), "info@otel.com");
  assert.equal(resolveHotelRecipient({}, "  "), null);
  assert.equal(resolveHotelRecipient(undefined, null), null);
});
