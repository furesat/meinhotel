import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const read = (path: string) => fs.readFileSync(path, "utf8");

test("room charge screen lists only checked-in posting targets and omits policy block", () => {
  const source = read("components/pos/bar/room-charge-screen.tsx");
  assert.match(source, /reservation\.status === "checked_in" && reservation\.roomNumber/);
  assert.doesNotMatch(source, /policyTitle|policy1|policy2|policy3|policy4|policy5/);
  assert.doesNotMatch(read("lib/pos/bar-i18n.ts"), /Zimmerkonto-Richtlinie|Barumsätze|Room Charge Policy|Oda Hesabı Politikası/);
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
  ]) {
    assert.equal((source.match(new RegExp(`${key}:`, "g")) ?? []).length, 3, `${key} should exist in all languages`);
  }
});
