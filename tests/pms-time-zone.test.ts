import assert from "node:assert/strict";
import test from "node:test";
import { safeHotelTimeZone } from "../lib/dates/safe-time-zone";
test("valid hotel timezone is preserved; malformed legacy values use UTC", () => {
  assert.equal(safeHotelTimeZone("Europe/Vienna"), "Europe/Vienna");
  assert.equal(safeHotelTimeZone("Invalid/Zone"), "UTC");
  assert.equal(safeHotelTimeZone(null), "UTC");
});
test("hotel clock follows Vienna winter and summer time", () => {
  const format = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: safeHotelTimeZone("Europe/Vienna") });
  assert.equal(format.format(new Date("2026-01-01T10:00:00Z")), "11:00");
  assert.equal(format.format(new Date("2026-07-01T10:00:00Z")), "12:00");
});
