import test from "node:test";
import assert from "node:assert/strict";
import {
  allocateToBuckets,
  bucketForRate,
  buildPaymentReceipt,
  closingReceiptsDue,
  emptyBuckets,
  isBarumsatz,
  readRksvSettings,
  rksvMissing,
  taxBreakdown,
} from "../lib/fiscalization/rksv";

test("Barumsatz: cash and card, not bank transfer / online", () => {
  assert.equal(isBarumsatz("cash"), true);
  assert.equal(isBarumsatz("card"), true);
  assert.equal(isBarumsatz("bank_transfer"), false);
  assert.equal(isBarumsatz("online"), false);
});

test("Austrian VAT rates map to the RKSV buckets; foreign rates are reported", () => {
  assert.equal(bucketForRate(20), "normal");
  assert.equal(bucketForRate(10), "ermaessigt1");
  assert.equal(bucketForRate(13), "ermaessigt2");
  assert.equal(bucketForRate(0), "null");
  assert.equal(bucketForRate(19), "besonders");
  assert.equal(bucketForRate(7), null);
  const { buckets, unmappedRates } = taxBreakdown([
    { grossCents: 22_000, taxRatePercent: 10 },
    { grossCents: 1_200, taxRatePercent: 20 },
    { grossCents: 520, taxRatePercent: 0 },
    { grossCents: 100, taxRatePercent: 7 },
  ]);
  assert.deepEqual(buckets, { normal: 1_200, ermaessigt1: 22_000, ermaessigt2: 0, null: 520, besonders: 0 });
  assert.deepEqual(unmappedRates, [7]);
});

test("a partial payment carries the invoice's VAT mix and adds up exactly", () => {
  const base = { ...emptyBuckets(), ermaessigt1: 20_000, normal: 10_000 };
  const parts = allocateToBuckets(10_001, base);
  assert.equal(parts.ermaessigt1 + parts.normal, 10_001);
  assert.equal(parts.ermaessigt1, 6_667);
  assert.equal(parts.normal, 3_334);
  const refund = allocateToBuckets(-300, base);
  assert.deepEqual(refund, { ...emptyBuckets(), ermaessigt1: -200, normal: -100 });
  assert.deepEqual(allocateToBuckets(500, emptyBuckets()), emptyBuckets());
});

test("payment receipt payload", () => {
  const receipt = buildPaymentReceipt({
    paymentId: "p1", type: "refund", method: "card", amountCents: 1_000, paidAt: "2026-09-25T10:00:00Z",
    currency: "EUR", cashRegisterId: "KASSE-1", base: { ...emptyBuckets(), normal: 5_000 },
  });
  assert.equal(receipt.kind, "refund");
  assert.equal(receipt.totalCents, -1_000);
  assert.equal(receipt.amounts.normal, -1_000);
  assert.equal(receipt.reference, "payment:p1");
});

test("Monatsbeleg at every month end, Jahresbeleg with the December one", () => {
  assert.deepEqual(closingReceiptsDue("2026-09-30"), ["month"]);
  assert.deepEqual(closingReceiptsDue("2026-12-31"), ["month", "year"]);
  assert.deepEqual(closingReceiptsDue("2028-02-28"), []);
  assert.deepEqual(closingReceiptsDue("2028-02-29"), ["month"]);
  assert.deepEqual(closingReceiptsDue("2026-09-15"), []);
  assert.deepEqual(closingReceiptsDue("bogus"), []);
});

test("readiness lists exactly what is missing", () => {
  const empty = readRksvSettings({}, false);
  assert.deepEqual(rksvMissing(empty), ["provider", "credentials", "cashRegisterId", "registered"]);
  const ready = readRksvSettings(
    { fiscalization_mode: "provider", fiscal_provider_name: "fiskaltrust", rksv_cash_register_id: "KASSE-1", rksv_registered_on: "2026-09-01" },
    true,
  );
  assert.deepEqual(rksvMissing(ready), []);
  assert.deepEqual(rksvMissing(ready, [7]), ["taxRates"]);
  assert.deepEqual(rksvMissing({ ...ready, cashRegisterId: "bad id with spaces" }), ["cashRegisterId"]);
});

test("the night audit reminds the Monats- and Jahresbeleg", async () => {
  const { planNightAudit } = await import("../lib/night-audit/plan");
  const { readNightAuditPolicy } = await import("../lib/night-audit/policy");
  const base = {
    calendarToday: "2027-01-05", currency: "EUR", policy: readNightAuditPolicy({}),
    reservations: [], nightPrices: [], rooms: [], openPosChecks: 0,
  };
  const kinds = (d: string, on = true) => planNightAudit({ ...base, businessDate: d, rksvReminders: on }).issues.map((i) => i.kind);
  assert.ok(kinds("2026-12-31").includes("rksv_month_receipt"));
  assert.ok(kinds("2026-12-31").includes("rksv_year_receipt"));
  assert.ok(kinds("2026-11-30").includes("rksv_month_receipt"));
  assert.ok(!kinds("2026-11-30").includes("rksv_year_receipt"));
  assert.ok(!kinds("2026-11-29").some((k) => k.startsWith("rksv")));
  assert.ok(!kinds("2026-11-30", false).some((k) => k.startsWith("rksv")));
  for (const issue of planNightAudit({ ...base, businessDate: "2026-11-30", rksvReminders: true }).issues.filter((i) => i.kind.startsWith("rksv"))) {
    assert.equal(issue.severity, "warning", "a reminder never blocks the audit");
  }
});
