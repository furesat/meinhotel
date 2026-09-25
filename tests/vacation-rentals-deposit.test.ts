import assert from "node:assert/strict";
import test from "node:test";
import { checkSettlement, depositReference, depositState, overdueRefund } from "../lib/vacation-rentals/deposit";
import { accessCodeGate } from "../lib/vacation-rentals/self-checkin";

test("depositState: none, due, held, settled", () => {
  assert.deepEqual(depositState(null, null), { kind: "none" });
  assert.deepEqual(depositState(0, null), { kind: "none" });
  assert.deepEqual(depositState(30000, null), { kind: "due", amountCents: 30000 });
  const held = { received_cents: 30000, refunded_cents: 0, withheld_cents: 0, settled_at: null };
  assert.deepEqual(depositState(30000, held), { kind: "held", heldCents: 30000 });
  // A recorded deposit counts even if the Objekt no longer asks for one.
  assert.deepEqual(depositState(null, held), { kind: "held", heldCents: 30000 });
  assert.deepEqual(depositState(30000, { ...held, refunded_cents: 25000, withheld_cents: 5000, settled_at: "2026-10-01T10:00:00Z" }), {
    kind: "settled",
    refundedCents: 25000,
    withheldCents: 5000,
  });
});

test("checkSettlement: the whole deposit is accounted for, withheld needs a reason", () => {
  assert.deepEqual(checkSettlement({ receivedCents: 30000, refundCents: 30000, withheldCents: 0, reason: "" }), { ok: true });
  assert.deepEqual(checkSettlement({ receivedCents: 30000, refundCents: 25000, withheldCents: 5000, reason: "Glas zerbrochen" }), { ok: true });
  assert.deepEqual(checkSettlement({ receivedCents: 30000, refundCents: 25000, withheldCents: 5000, reason: "  " }), { ok: false, error: "reason" });
  assert.deepEqual(checkSettlement({ receivedCents: 30000, refundCents: 20000, withheldCents: 0, reason: "" }), { ok: false, error: "incomplete" });
  assert.deepEqual(checkSettlement({ receivedCents: 30000, refundCents: 30000, withheldCents: 1, reason: "x" }), { ok: false, error: "exceeds" });
  assert.deepEqual(checkSettlement({ receivedCents: 30000, refundCents: -1, withheldCents: 0, reason: "" }), { ok: false, error: "negative" });
});

test("overdueRefund and reference", () => {
  assert.equal(overdueRefund("2026-10-01", "2026-10-08"), false);
  assert.equal(overdueRefund("2026-10-01", "2026-10-09"), true);
  assert.equal(depositReference("a1b2c3d4-0000-0000-0000-000000000000"), "KAUTION-A1B2C3D4");
});

test("access code waits for the deposit when the Objekt asks for it", () => {
  const base = {
    now: new Date("2026-07-10T14:00:00Z"),
    arrivalDate: "2026-07-10",
    departureDate: "2026-07-14",
    checkInTime: "15:00",
    timeZone: "Europe/Vienna",
    revealHours: 24,
    reservationStatus: "confirmed",
    cards: [{ completion_status: "COMPLETED" }],
    hasCode: true,
  };
  const due = accessCodeGate({ ...base, depositDue: true });
  assert.equal(!due.visible && due.reason, "deposit");
  assert.equal(accessCodeGate({ ...base, depositDue: false }).visible, true);
  // Registration is asked first.
  const both = accessCodeGate({ ...base, depositDue: true, cards: [{ completion_status: "DRAFT" }] });
  assert.equal(!both.visible && both.reason, "registration");
});
