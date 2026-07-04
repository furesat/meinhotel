import test from "node:test";
import assert from "node:assert/strict";
import {
  readReservationDefaults,
  EMPTY_RESERVATION_DEFAULTS,
} from "../lib/front-office/reservation-defaults";

const UUID = "11111111-1111-4111-8111-111111111111";

function settingsWith(reservationDefaults: Record<string, unknown>) {
  return { hotelDefinition: { reservationDefaults } };
}

test("readReservationDefaults maps the pre-fill values", () => {
  const d = readReservationDefaults(
    settingsWith({
      resDefBoardTypeId: UUID,
      resDefRateTypeId: UUID,
      resDefAgencyId: UUID,
      resDefAdults: 2,
    }),
  );
  assert.deepEqual(d, {
    boardTypeId: UUID,
    rateTypeId: UUID,
    agencyId: UUID,
    adults: 2,
  });
});

test("readReservationDefaults accepts a numeric adults string", () => {
  const d = readReservationDefaults(settingsWith({ resDefAdults: "3" }));
  assert.equal(d.adults, 3);
});

test("readReservationDefaults ignores a zero/blank adults value", () => {
  assert.equal(readReservationDefaults(settingsWith({ resDefAdults: 0 })).adults, null);
  assert.equal(readReservationDefaults(settingsWith({ resDefAdults: "" })).adults, null);
});

test("readReservationDefaults is empty for missing/garbage settings", () => {
  assert.deepEqual(readReservationDefaults(undefined), EMPTY_RESERVATION_DEFAULTS);
  assert.deepEqual(readReservationDefaults(null), EMPTY_RESERVATION_DEFAULTS);
  assert.deepEqual(readReservationDefaults("nope"), EMPTY_RESERVATION_DEFAULTS);
  assert.deepEqual(readReservationDefaults({}), EMPTY_RESERVATION_DEFAULTS);
});
