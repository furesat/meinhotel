import test from "node:test";
import assert from "node:assert/strict";
import {
  bookingMailLocale,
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

test("the guest is written to in the language they booked in", () => {
  const de = buildGuestConfirmation(base, "de");
  assert.equal(de.subject, "Dorana Art Hotel: Ihre Buchungsanfrage AB12CD34");
  for (const fact of ["Guten Tag Anna Müller", "10.08.2026", "13.08.2026 (3 Nächte)", "2 Erwachsene + 2 Kinder (4, 9 J.)", "669,00"]) assert.ok(de.text.includes(fact), fact);
  assert.doesNotMatch(de.text, /gece|yetişkin|Sayın/);

  const en = buildGuestConfirmation({ ...base, status: "confirmed", nights: 1, childAges: [] }, "en");
  assert.equal(en.subject, "Dorana Art Hotel: booking confirmation AB12CD34");
  for (const fact of ["Dear Anna Müller", "10 Aug 2026", "(1 night)", "Guests: 2 adults\n"]) assert.ok(en.text.includes(fact), fact);

  const tr = buildGuestConfirmation({ ...base, status: "confirmed" }, "tr");
  assert.ok(tr.text.includes("onaylanmıştır") && tr.text.includes("3 gece") && tr.text.includes("2 yetişkin + 2 çocuk (4, 9)"));
  assert.equal(bookingMailLocale("fr"), "de");
});

test("the guest mail links to the booking page and escapes the address", () => {
  const mail = buildGuestConfirmation({ ...base, bookingUrl: "https://hotel.example/de/booking/a?b=1&c=2" }, "de");
  assert.match(mail.html, /href="https:\/\/hotel\.example\/de\/booking\/a\?b=1&amp;c=2"/);
  assert.ok(mail.html.includes("Anna Müller"));
});

test("hotel notification includes guest contact details and note", () => {
  const mail = buildHotelNotification(base, "de");
  assert.ok(mail.subject.includes("Anna Müller, 10.08.2026"));
  assert.ok(mail.text.includes("anna@example.com"));
  assert.ok(mail.text.includes("+49 30 123"));
  assert.ok(mail.text.includes("Geç giriş yapacağız"));
  assert.ok(mail.text.includes("Status: Anfrage"));
});

test("html output escapes markup in guest-controlled fields", () => {
  const mail = buildHotelNotification({ ...base, note: '<img src=x onerror="x">' }, "de");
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
