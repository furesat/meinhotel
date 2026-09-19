import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

function between(source: string, start: string, end: string) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `could not isolate ${start}`);
  return source.slice(a, b);
}

test("core POS uses hospitality check terminology in DE EN TR", () => {
  const source = read("lib/pos-i18n.ts");
  assert.ok(source.includes('openChecks: "Offene Bons"'));
  assert.ok(source.includes('openCheck: "Bon öffnen"'));
  assert.ok(source.includes('openChecks: "Open checks"'));
  assert.ok(source.includes('openChecks: "Açık adisyonlar"'));
  assert.ok(source.includes('openCheck: "Adisyon aç"'));
  assert.ok(source.includes('check: "Adisyon"'));

  for (const legacy of [
    'openChecks: "Offene Checks"',
    'openCheck: "Check öffnen"',
    'openChecks: "Açık çekler"',
    'openCheck: "Çek aç"',
    'check: "Çek"',
    'product: "Article"',
  ]) {
    assert.ok(!source.includes(legacy), `legacy POS label returned: ${legacy}`);
  }
});

test("Turkish quick posting has no mixed English operator vocabulary", () => {
  const source = read("lib/quick-posting-i18n.ts");
  const tr = between(source, "const tr = {", "export type QuickPostingStrings");

  for (const legacy of [
    "Hızlı Posting",
    "Son posting",
    "Yeni posting",
    "posting yapılamaz",
    "posting türü",
    "in-house",
  ]) {
    assert.ok(!tr.includes(legacy), `mixed Turkish Quick Posting label: ${legacy}`);
  }

  assert.ok(tr.includes('title: "Hızlı Folyo İşlemi"'));
  assert.ok(tr.includes('postingType: "İşlem türü"'));
  assert.ok(tr.includes('receiptTitle: "Son folyo işlemi"'));
  assert.ok(tr.includes('postedAnother: "Yeni folyo işlemi"'));
});

test("Bar POS keeps POS-specific room-charge semantics and clean Turkish wording", () => {
  const source = read("lib/pos/bar-i18n.ts");
  const tr = between(source, "const tr = {", "export type BarPosStrings");

  assert.ok(tr.includes('roomCharge: "Oda Hesabı"'));
  assert.ok(tr.includes('openChecks: "Açık Adisyonlar"'));
  assert.ok(tr.includes('soft: "Alkolsüz İçecekler"'));
  assert.ok(tr.includes('"Bar Misafiri"'));
  assert.ok(tr.includes('folioBalance: "Folyo Bakiyesi"'));
  assert.ok(tr.includes('step4Hint: "Oda folyosuna işle ve kaydet"'));
  assert.ok(tr.includes('avgCheck: "Ortalama Adisyon"'));

  for (const legacy of [
    'soft: "Soft Drink"',
    '"Bar Guest"',
    '"Lobby"',
    "checked-in misafirler",
    "folio hedefini",
    'avgCheck: "Ortalama Hesap"',
  ]) {
    assert.ok(!tr.includes(legacy), `mixed Bar POS label: ${legacy}`);
  }

  assert.ok(source.includes('roomCharge: "Zimmerkonto"'));
  assert.ok(source.includes('roomCharge: "Room Charge"'));
  assert.ok(source.includes('serviceCharge: "Servicegebühr"'));
  assert.ok(source.includes('serviceCharge: "Service Charge"'));
  assert.ok(source.includes('serviceCharge: "Servis Ücreti"'));
});
