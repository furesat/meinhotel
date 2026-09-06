import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { displayToCents } from "../lib/validations/folio";

test("folio posting forms add an optimistic pending row before the server action", () => {
  const picker = readFileSync("components/front-office/product-charge-picker.tsx", "utf8");
  assert.ok(picker.includes("usePendingFolio"), "product picker must use the pending folio hook");
  assert.ok(picker.indexOf("addPending") < picker.indexOf("await postFolioChargeFromProduct"), "pending row must be added before awaiting the action");

  const panel = readFileSync("components/front-office/folio-actions-panel.tsx", "utf8");
  assert.ok(panel.includes("usePendingFolio"), "actions panel must use the pending folio hook");
  assert.ok(panel.includes("await postFolioCharge(") && panel.includes("await postFolioCorrection("), "wrapped actions must still call the server actions");
});

test("the optimistic layer wraps charges only — payments stay confirmation-first", () => {
  const pending = readFileSync("components/front-office/folio-pending.tsx", "utf8");
  assert.ok(pending.includes("useOptimistic"), "pending layer must build on useOptimistic so it reverts automatically");
  const quickCollect = readFileSync("components/payments/quick-collect.tsx", "utf8") + readFileSync("components/payments/quick-collect-form.tsx", "utf8");
  assert.ok(!quickCollect.includes("usePendingFolio"), "payments must not post optimistically");
  const paymentForm = readFileSync("components/payments/payment-form.tsx", "utf8");
  assert.ok(!paymentForm.includes("usePendingFolio"), "payments must not post optimistically");
});

test("pending rows render above the ledger inside the folio tab", () => {
  const detail = readFileSync("components/front-office/reservation-detail.tsx", "utf8");
  const provider = detail.indexOf("<PendingFolioProvider>");
  const rows = detail.indexOf("<PendingFolioRows");
  const ledger = detail.indexOf("variant=\"ledger\"");
  assert.ok(provider !== -1 && rows !== -1 && ledger !== -1, "folio tab must compose provider, pending rows and ledger");
  assert.ok(provider < rows && rows < ledger, "pending rows must sit between the forms and the ledger");
});

test("optimistic amount preview parses money like the server schema", () => {
  assert.equal(displayToCents("150,00 €"), 15000);
  assert.equal(displayToCents("1.150,50"), 115050);
  assert.equal(displayToCents("12.5"), 1250);
  assert.equal(displayToCents("abc"), undefined);
});

test("the posting label exists for every app language", () => {
  const i18n = readFileSync("lib/payments/i18n.ts", "utf8");
  const matches = i18n.match(/posting: "/g) ?? [];
  assert.equal(matches.length, 3, "DE/EN/TR must all define folioForm.posting");
});
