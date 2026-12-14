import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { canPersistBarSettlement } from "../lib/pos/settlement-preview";

const read = (path: string) => fs.readFileSync(path, "utf8");

test("room charge screen lists only checked-in posting targets and omits policy block", () => {
  const source = read("components/pos/bar/room-charge-screen.tsx");
  assert.match(source, /reservation\.status === "checked_in" && reservation\.roomNumber/);
  assert.doesNotMatch(source, /policyTitle|policy1|policy2|policy3|policy4|policy5/);
  assert.doesNotMatch(source, /postingCategory|barCharge|minibar|otherCharge|name="posting-category"/);
  assert.doesNotMatch(read("lib/pos/bar-i18n.ts"), /Zimmerkonto-Richtlinie|Barumsätze|Room Charge Policy|Oda Hesabı Politikası|Buchungskategorie|Posting Category|Aktarım Kategorisi/);
  assert.match(source, /noGuestSelectedTitle/);
});

test("payment screen supports editable mixed payment previews without persisting them", () => {
  const source = read("components/pos/bar/payments-screen.tsx");
  assert.match(source, /type PaymentLine =/);
  assert.match(source, /setMethod\("multi"\)/);
  assert.match(source, /paymentLines\.reduce/);
  assert.match(source, /Math\.min\(remainingCents,/);
  assert.match(source, /if \(unsupportedSettlement\) return ctrl\.toastErr/);
  assert.match(source, /disabled=\{!check \|\| ctrl\.busy \|\| check\.items\.length === 0 \|\| unsupportedSettlement\}/);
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
    "snapOn",
    "snapOff",
    "gridOn",
    "gridOff",
    "showChairs",
    "hideChairs",
    "rotation",
    "locked",
    "objectStyle",
    "editBadge",
    "editHint",
    "unsavedWarning",
    "deleteConfirm",
    "fitView",
    "zoomIn",
    "zoomOut",
    "thickness",
    "fontSize",
    "tintStrength",
    "sendBackward",
    "bringForward",
    "resetRotation",
    "resetSize",
    "layoutSummary",
    "totalCapacity",
    "quickAdd",
    "helpRotate",
    "emptyAreaHint",
    "booth",
  ]) {
    assert.equal((source.match(new RegExp(`${key}:`, "g")) ?? []).length, 3, `${key} should exist in all languages`);
  }
});


test("table layout editor is hotel-settings backed and supports the full shape set", () => {
  const types = read("lib/pos/bar-types.ts");
  const server = read("server/actions/pos.ts");
  const page = read("app/(pos)/bar-pos/page.tsx");
  const tables = read("components/pos/bar/tables-screen.tsx");
  assert.ok(types.includes(`"round" | "square" | "rectangle" | "banquet" | "oval" | "highTop" | "sofa" | "booth"`));
  assert.ok(types.includes(`"solid" | "dashed" | "soft" | "glass" | "rail" | "plant"`));
  assert.match(server, /quickUpdatePosTableLayout/);
  assert.match(server, /settings: \{ \.\.\.currentSettings, posTableLayout \}/);
  assert.match(server, /version: 2/);
  assert.match(server, /"booth"/);
  assert.match(server, /element\.area && areaSet\.has\(element\.area\)/);
  assert.match(page, /Runtime migration/);
  assert.match(tables, /s\.tables\.editLayout/);
  assert.match(tables, /s\.tables\.saveLayout/);
  assert.match(tables, /addElement\("wall"\)/);
  assert.match(tables, /addElement\("divider"\)/);
  assert.match(tables, /addElement\("zone"\)/);
  assert.match(tables, /addElement\("label"\)/);
  assert.match(tables, /beginDrag\(event, "table", table\.id, "move"\)/);
  assert.match(tables, /setSnapToGrid/);
  assert.match(tables, /rotation/);
  assert.match(tables, /locked/);
  assert.match(tables, /zIndex/);
});

test("floor editor has planner interactions: zoom, rotate, undo, unsaved guard, stable shell", () => {
  const tables = read("components/pos/bar/tables-screen.tsx");
  // the POS shell must not overflow: flexible column via minmax(0,1fr), world scales inside
  assert.match(tables, /minmax\(0,1fr\)/);
  assert.match(tables, /transform: `scale\(\$\{zoom\}\)`/);
  assert.match(tables, /applyFit/);
  // rotation handle + rotation-aware resize + keyboard shortcuts
  assert.match(tables, /ObjectHandles/);
  assert.match(tables, /onRotateStart/);
  assert.match(tables, /"rotate"/);
  assert.match(tables, /ArrowRight/);
  assert.match(tables, /Escape/);
  // undo/redo history with draft snapshots
  assert.match(tables, /function undo\(\)/);
  assert.match(tables, /function redo\(\)/);
  assert.match(tables, /s\.tables\.unsavedWarning/);
  assert.match(tables, /s\.tables\.deleteConfirm/);
  // service mode never renders edit handles; elements are per-area
  assert.match(tables, /editMode && isSelected && !table\.locked \? \(/);
  assert.match(tables, /\(element\.area \?\? "salon"\) === area/);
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

test("settlement guard permits only implemented payment paths", () => {
  const clean = { method: "cash", tipCents: 0, splitMode: null, serviceCents: 0, discountCents: 0 };
  for (const method of ["cash", "card", "contactless", "room", "quick"]) {
    assert.equal(canPersistBarSettlement({ ...clean, method }), true, method);
  }
  for (const method of ["multi", "", "unsupported"]) assert.equal(canPersistBarSettlement({ ...clean, method }), false);
  for (const splitMode of ["equal", "person", "item", "custom"]) assert.equal(canPersistBarSettlement({ ...clean, splitMode }), false);
  for (const amount of [1, -1, NaN, Infinity]) {
    assert.equal(canPersistBarSettlement({ ...clean, tipCents: amount }), false);
    assert.equal(canPersistBarSettlement({ ...clean, serviceCents: amount }), false);
    assert.equal(canPersistBarSettlement({ ...clean, discountCents: amount }), false);
  }
});
