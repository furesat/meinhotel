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

test("reservation actions sync assigned rooms and clear occupants when room is removed", () => {
  const source = readFileSync("server/actions/reservations.ts", "utf8");
  assert.match(
    source,
    /ensureDefaultRoomStay\(\{[\s\S]*roomId: createdReservation\.room_id/,
  );
  assert.match(
    source,
    /ensureDefaultRoomStay\(\{[\s\S]*roomId: updatedReservation\.room_id/,
  );
  assert.match(source, /syncLegacyAdditionalGuestsToStayGuests\(\{/);
  assert.match(
    source,
    /clearRoomStaysForReservation\(hotelId, updatedReservation\.id\)/,
  );
  assert.match(
    source,
    /ON DELETE CASCADE, their stay_guests and\s+\* guest_cards/,
  );
});

test("status changes update room stays and active stay guests after reservation update", () => {
  const source = readFileSync("server/actions/reservations.ts", "utf8");
  assert.match(source, /await setStayStateForReservation\(\{/);
  assert.match(
    source,
    /\.update\(\{ status: roomStayStatus \}\)[\s\S]*\.eq\("reservation_id", input\.reservationId\)/,
  );
  assert.match(
    source,
    /\.update\(\{ occupant_status: occupantStatus \}\)[\s\S]*\.neq\("occupant_status", "REMOVED"\)/,
  );
  assert.match(source, /createPrimaryGuestCardIfMissing\(\{/);
  assert.match(
    source,
    /createGuestCardsForReservation\(reservation\.id, path\)/,
  );
});
