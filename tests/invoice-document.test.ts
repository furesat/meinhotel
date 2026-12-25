import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { formatHotelDate, formatHotelDateRange, formatHotelDateTime, hotelDateOf } from "../lib/dates/format";
import { missingInvoiceDetails, resolveDocumentLanguage } from "../lib/invoices/document";
import { renderInvoicePdf, type InvoiceLabels } from "../lib/invoices/pdf";
import { sanitizeWinAnsi } from "../lib/pdf/core";

test("dates are written the way the guest reads them and never shift by a day", () => {
  assert.equal(formatHotelDate("2026-12-24", "de"), "24.12.2026");
  assert.equal(formatHotelDate("2026-04-05T23:30:00Z", "en"), "5 Apr 2026");
  assert.equal(formatHotelDate(null), "");
  assert.equal(formatHotelDateRange("2026-12-24", "2026-12-26", "tr"), "24.12.2026 – 26.12.2026");
});

test("PDF text keeps dashes, quotes and the euro sign and transliterates guest names", () => {
  assert.equal(sanitizeWinAnsi("24.12. – 26.12. · €\u202f280 „Bergblick“ …"), "24.12. – 26.12. · € 280 „Bergblick“ …");
  assert.equal(sanitizeWinAnsi("Dvořák Łukasz Szűcs Đorđević Şahin Yıldız Müller Šimić"), "Dvorák Lukasz Szücs Dordevic Sahin Yildiz Müller Šimic".replace("Szücs", "Szucs"));
  assert.equal(sanitizeWinAnsi("日本"), "??");
});

test("guest documents follow the hotel language, not the receptionist's screen", () => {
  assert.equal(resolveDocumentLanguage(null, "de"), "de");
  assert.equal(resolveDocumentLanguage("en", "de"), "en");
  assert.equal(resolveDocumentLanguage("xx", "tr"), "tr");
  assert.equal(resolveDocumentLanguage(null, null), "de");
});

test("missing legal details are reported while the invoice can still be changed", () => {
  const base = { status: "draft", totalGrossCents: 28_000, sellerAddress: "Dorfstraße 1", sellerTaxId: null, recipientName: "Anna Huber", recipientAddress: null };
  assert.deepEqual(missingInvoiceDetails(base), []); // small-amount invoice up to € 400
  assert.deepEqual(missingInvoiceDetails({ ...base, totalGrossCents: 40_001 }), ["seller_tax_id", "recipient_address"]);
  assert.deepEqual(missingInvoiceDetails({ ...base, sellerAddress: " " }), ["seller_address"]);
  assert.deepEqual(missingInvoiceDetails({ ...base, totalGrossCents: 90_000, status: "issued" }), []);
});

const labels: InvoiceLabels = {
  invoiceTitle: "Rechnung", creditNoteTitle: "Gutschrift", numberLabel: "Nummer", dateLabel: "Rechnungsdatum", recipientLabel: "Empfänger", taxIdLabel: "UID",
  cols: { description: "Bezeichnung", quantity: "Menge", unit: "Einzelpreis brutto", rate: "USt %", lineGross: "Summe brutto" },
  breakdown: { title: "Steueraufstellung", net: "Netto", rate: "Satz", tax: "USt", gross: "Brutto", subtotalNet: "Summe Netto", taxTotal: "USt gesamt", totalGross: "Gesamt brutto" },
  serviceLabel: "Leistungszeitraum", draftLabel: "Entwurf", pageLabel: "Seite",
};
const hotel = { name: "Almhof", legal_name: "Almhof GmbH", legal_address: "Dorfstraße 1, 5761 Maria Alm", address_street: null, address_zip: null, address_city: null, country: "AT", tax_id: "ATU12345678", iban: null, bic: null, invoice_footer: null, contact_email: null, contact_phone: null };

test("a long invoice breaks onto further pages instead of running off the sheet", async () => {
  const invoice = { type: "invoice", status: "issued", invoice_number: "2026-0001", currency: "EUR", bill_to_name: "Jiří Dvořák", bill_to_address: "Praha", bill_to_tax_id: null } as never;
  const items = Array.from({ length: 90 }, (_, index) => ({ description: `Übernachtung mit Frühstück und Seminarraum · Zimmer ${index} · 24.12.2026 – 26.12.2026`, quantity: 1, unit_price_gross_cents: 14_000, tax_rate_percent: 10, line_gross_cents: 14_000 })) as never;
  const bytes = await renderInvoicePdf({ invoice, items, hotel, labels, invoiceDate: "24.12.2026", servicePeriod: "24.12.2026 – 26.12.2026" });
  const parsed = await PDFDocument.load(bytes);
  assert.ok(parsed.getPageCount() >= 3);
  assert.equal(parsed.getTitle(), "Rechnung 2026-0001");
});

test("stored instants are shown on the hotel's clock, never in UTC", () => {
  assert.equal(formatHotelDateTime("2026-12-24T19:03:51.941654+00:00", "Europe/Vienna", "de"), "24.12.2026, 20:03");
  // Half past midnight in Vienna is still the day before in UTC.
  assert.equal(formatHotelDateTime("2026-07-31T22:30:00Z", "Europe/Vienna", "en"), "1 Aug 2026, 00:30");
  assert.equal(hotelDateOf("2026-07-31T22:30:00Z", "Europe/Vienna"), "2026-08-01");
  assert.equal(hotelDateOf(null, "Europe/Vienna"), "");
  assert.equal(formatHotelDateTime("kaputt", "Europe/Vienna"), "");
});
