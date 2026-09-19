import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("main PMS navigation uses canonical hotel terminology in DE/EN/TR", () => {
  const source = read("lib/i18n.ts");

  for (const expected of [
    'roomRack: "Zimmerplan"',
    'housekeeping: "Housekeeping"',
    'roomCategories: "Zimmertypen"',
    'typeAvailability: "Zimmertyp-Verfügbarkeit"',
    'frontCash: "Rezeptionskasse"',
    'folioOperations: "Foliobuchungen"',
    'rateManagement: "Ratenverwaltung"',
    'rateCalendar: "Ratenkalender"',
    'ratePlans: "Ratencodes"',
    'reception: "Front Desk"',
    'roomCategories: "Room Types"',
    'frontCash: "Front Desk Cashier"',
    'folioOperations: "Folio Postings"',
    'ratePlans: "Rate Codes"',
    'bulkInvoices: "Batch Invoicing"',
    'creditControl: "Accounts Receivable"',
    'dashboard: "Günlük Durum"',
    'reception: "Ön Büro"',
    'roomRack: "Oda Planı"',
    'roomCategories: "Oda Tipleri"',
    'typeAvailability: "Oda Tipi Müsaitliği"',
    'frontCash: "Resepsiyon Kasası"',
    'pos: "Hızlı Folyo İşlemi"',
    'folioOperations: "Folyo İşlemleri"',
    'ratePlans: "Fiyat Kodları"',
    'creditControl: "Cari Hesaplar"',
  ]) {
    assert.ok(source.includes(expected), `missing canonical PMS label: ${expected}`);
  }

  for (const legacy of [
    'roomRack: "Zimmerstatus"',
    'housekeeping: "Etage"',
    'roomCategories: "Zimmerkategorien"',
    'rateManagement: "Preisverwaltung"',
    'rateCalendar: "Preiskalender"',
    'ratePlans: "Preispläne"',
    'frontCash: "Frontkasse"',
    'reception: "Reception"',
    'roomCategories: "Room categories"',
    'ratePlans: "Rate plans"',
    'frontCash: "Front cash"',
    'roomRack: "Oda Durumu"',
    'roomCategories: "Oda kategorileri"',
    'ratePlans: "Fiyat planları"',
    'pos: "Hızlı Posting"',
    'frontCash: "Ön kasa"',
  ]) {
    assert.ok(!source.includes(legacy), `legacy PMS label returned: ${legacy}`);
  }
});

test("front-office, folio and rate modules keep domain-specific wording", () => {
  const desk = read("lib/front-office/desk-i18n.ts");
  const reception = read("lib/front-office/reception-i18n.ts");
  const payments = read("lib/payments/i18n.ts");
  const rates = read("lib/rates/management-i18n.ts");
  const windows = read("lib/windows/i18n.ts");

  assert.ok(desk.includes("Settle folio"));
  assert.ok(desk.includes("Folio abrechnen"));
  assert.ok(desk.includes("Folyoyu kapat"));
  assert.ok(!desk.includes("Close guest account"));

  assert.ok(reception.includes('confirmed: "Confirmed"'));
  assert.ok(reception.includes('confirmed: "Onaylı"'));
  assert.ok(reception.includes("Ratencode"));
  assert.ok(!reception.includes("Front DeskStrings"));

  assert.ok(payments.includes('accountCard: "Folio card"'));
  assert.ok(payments.includes('accountCard: "Foliokarte"'));
  assert.ok(payments.includes('accountCard: "Folyo kartı"'));
  assert.ok(payments.includes("folio_charge:"), "schema keys must remain unchanged");
  assert.ok(payments.includes("bookCharge:"), "action keys must remain unchanged");

  assert.ok(rates.includes("Rate Codes"));
  assert.ok(rates.includes("Ratencodes"));
  assert.ok(rates.includes("Fiyat Kodları"));
  assert.ok(!rates.includes("Sync room categories"));

  assert.ok(windows.includes("Front Desk Cashier / Folio"));
  assert.ok(windows.includes("Rezeptionskasse / Folio"));
  assert.ok(windows.includes("Resepsiyon Kasası / Folyo"));
});
