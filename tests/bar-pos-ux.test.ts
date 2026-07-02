import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const read = (path: string) => fs.readFileSync(path, "utf8");

test("room charge screen lists only checked-in posting targets and omits policy block", () => {
  const source = read("components/pos/bar/room-charge-screen.tsx");
  assert.match(source, /reservation\.status === "checked_in" && reservation\.roomNumber/);
  assert.doesNotMatch(source, /policyTitle|policy1|policy2|policy3|policy4|policy5/);
  assert.doesNotMatch(source, /postingCategory|barCharge|minibar|otherCharge|name="posting-category"/);
  assert.doesNotMatch(read("lib/pos/bar-i18n.ts"), /Zimmerkonto-Richtlinie|Barumsätze|Room Charge Policy|Oda Hesabı Politikası|Buchungskategorie|Posting Category|Aktarım Kategorisi/);
  assert.match(source, /noGuestSelectedTitle/);
});

test("payment screen supports editable mixed payment allocations", () => {
  const source = read("components/pos/bar/payments-screen.tsx");
  assert.match(source, /type PaymentLine =/);
  assert.match(source, /setMethod\("multi"\)/);
  assert.match(source, /paymentLines\.reduce/);
  assert.match(source, /remainingCents !== 0/);
  assert.match(source, /s\.payments\.editPayment/);
});

test("Theme Studio is collapsed behind a settings action", () => {
  const source = read("components/pos/bar/settings-screen.tsx");
  assert.match(source, /themeStudioOpen/);
  assert.match(source, /open \? s\.topbar\.close : s\.settings\.theme\.openStudio/);
  assert.match(source, /!open \? null/);
});

test("new Bar POS UX strings are translated in TR DE and EN", () => {
  const source = read("lib/pos/bar-i18n.ts");
  for (const key of [
    "inHouseRooms",
    "noGuestSelectedTitle",
    "editPayment",
    "paymentMethod",
    "fillRemaining",
    "remainingMustBeZero",
    "openStudio",
    "quickSale",
    "editLayout",
    "saveLayout",
    "walkIn",
    "addDivider",
    "addLabel",
    "resizeSmaller",
    "resizeLarger",
    "snapOn",
    "snapOff",
    "showChairs",
    "hideChairs",
    "rotation",
    "locked",
    "objectStyle",
  ]) {
    assert.equal((source.match(new RegExp(`${key}:`, "g")) ?? []).length, 3, `${key} should exist in all languages`);
  }
});


test("table layout editor is hotel-settings backed and supports multiple shapes", () => {
  const types = read("lib/pos/bar-types.ts");
  const server = read("server/actions/pos.ts");
  const tables = read("components/pos/bar/tables-screen.tsx");
  assert.match(types, /BarPosTableShape = "round" | "square" | "rectangle" | "banquet" | "oval" | "highTop" | "sofa"/);
  assert.match(server, /quickUpdatePosTableLayout/);
  assert.match(server, /settings: \{ \.\.\.currentSettings, posTableLayout \}/);
  assert.match(tables, /s\.tables\.editLayout/);
  assert.match(tables, /s\.tables\.saveLayout/);
  assert.match(tables, /addElement\("wall"\)/);
  assert.match(tables, /addElement\("divider"\)/);
  assert.match(tables, /addElement\("zone"\)/);
  assert.match(tables, /addElement\("label"\)/);
  assert.match(tables, /resizeSmaller/);
  assert.match(tables, /resizeLarger/);
  assert.match(tables, /beginDrag\(event, "table", table\.id, "move"\)/);
  assert.match(tables, /ResizeHandles/);
  assert.match(tables, /setSnapToGrid/);
  assert.match(tables, /rotation/);
  assert.match(tables, /locked/);
  assert.match(tables, /zIndex/);
});

test("no-table sales can be labeled and no longer fall back to a physical Bar table", () => {
  const app = read("components/pos/bar/bar-pos-app.tsx");
  const activeOrder = read("components/pos/bar/active-order-panel.tsx");
  const tables = read("components/pos/bar/tables-screen.tsx");
  assert.match(app, /cartTableName \?\? s\.order\.walkIn/);
  assert.doesNotMatch(app, /cartTableName \?\? "Bar"/);
  assert.match(activeOrder, /s\.order\.quickLabels\.map/);
  assert.match(activeOrder, /customSaleLabel/);
  assert.match(tables, /s\.tables\.quickSale/);
});
