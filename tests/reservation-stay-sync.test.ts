import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  roomStayStatusForReservation,
  shouldHaveDefaultRoomStay,
  stayGuestStatusForReservation,
} from "../lib/reservations/stay-sync";

test("reservation status maps keep room stays and occupants in sync", () => {
  assert.equal(roomStayStatusForReservation("confirmed"), "reserved");
  assert.equal(stayGuestStatusForReservation("confirmed"), "EXPECTED");
  assert.equal(roomStayStatusForReservation("checked_in"), "in_house");
  assert.equal(stayGuestStatusForReservation("checked_in"), "IN_HOUSE");
  assert.equal(roomStayStatusForReservation("checked_out"), "departed");
  assert.equal(stayGuestStatusForReservation("checked_out"), "DEPARTED");
  assert.equal(roomStayStatusForReservation("no_show"), "no_show");
  assert.equal(stayGuestStatusForReservation("no_show"), "NO_SHOW");
});

test("default room stays are created only for assigned reservations", () => {
  assert.equal(shouldHaveDefaultRoomStay("room-1"), true);
  assert.equal(shouldHaveDefaultRoomStay(null), false);
  assert.equal(shouldHaveDefaultRoomStay(undefined), false);
});

// The reservation aggregate is now written ONLY through the transactional RPC
// layer (migration 202607170002). The Server Actions must route every mutation
// through lib/reservations/transactions.ts and must NOT perform any direct,
// non-atomic write to the aggregate tables (room_stays / stay_guests /
// guest_cards / reservation_guests) — that is what these guards assert.
const AGGREGATE_TABLES = ["room_stays", "stay_guests", "guest_cards", "reservation_guests"];

test("reservations action routes every mutation through the transaction layer", () => {
  const source = readFileSync("server/actions/reservations.ts", "utf8");
  for (const fn of [
    "createPmsReservation",
    "updatePmsReservation",
    "setPmsReservationPlacement",
    "transitionPmsReservation",
    "addPmsReservationGuest",
    "removePmsReservationGuest",
  ]) {
    assert.match(source, new RegExp(`\\b${fn}\\(`), `expected ${fn} to be used`);
  }
  // No direct writes to the aggregate tables remain.
  for (const table of AGGREGATE_TABLES) {
    assert.doesNotMatch(
      source,
      new RegExp(`from\\("${table}`),
      `reservations action must not write ${table} directly`,
    );
  }
  // The old non-atomic helpers and column-retry fallbacks are gone.
  for (const gone of [
    "ensureDefaultRoomStay",
    "syncLegacyAdditionalGuestsToStayGuests",
    "setStayStateForReservation",
    "clearRoomStaysForReservation",
    "isMissingClassificationColumnError",
    "isMissingCancellationColumnError",
  ]) {
    assert.doesNotMatch(source, new RegExp(gone), `dead helper ${gone} must be removed`);
  }
});

test("reception quick create no longer loops separate additional-guest writes", () => {
  const source = readFileSync("server/actions/reception.ts", "utf8");
  assert.match(source, /createPmsReservation\(/);
  assert.match(source, /setPmsReservationPlacement\(/);
  assert.match(source, /collectAdditionalGuests\(/);
  // No direct reservation / guest inserts outside the transaction.
  assert.doesNotMatch(source, /from\("reservation_guests/);
  assert.doesNotMatch(source, /from\("reservations"\)\s*\n?\s*\.insert/);
  assert.doesNotMatch(source, /from\("room_stays/);
  assert.match(
    source,
    /guests\.push\(\{ guest_id: null, \.\.\.context \}\)/,
    "unnamed active slots must reach the aggregate RPC instead of being discarded",
  );
});

test("the transaction wrapper fails closed when the RPC migration is unavailable", () => {
  const source = readFileSync("lib/reservations/transactions.ts", "utf8");
  assert.match(source, /migration_unavailable/);
  assert.match(source, /isPmsMigrationUnavailable/);
  // The fail-closed message the actions surface.
  assert.match(source, /Reservation transaction infrastructure is unavailable/);
});
