import test from "node:test";
import assert from "node:assert/strict";
import {
  readReservationDefaults,
  readReservationRequirements,
  readReservationRules,
  readCancellationPolicy,
  anyReservationRequirement,
  EMPTY_RESERVATION_DEFAULTS,
  EMPTY_RESERVATION_REQUIREMENTS,
  EMPTY_RESERVATION_RULES,
  EMPTY_CANCELLATION_POLICY,
} from "../lib/front-office/reservation-defaults";

const UUID = "11111111-1111-4111-8111-111111111111";

function settingsWith(reservationDefaults: Record<string, unknown>) {
  return { hotelDefinition: { reservationDefaults } };
}

function requiredWith(reservationRequired: Record<string, unknown>) {
  return { hotelDefinition: { reservationRequired } };
}

test("readReservationDefaults maps the pre-fill values", () => {
  const d = readReservationDefaults(
    settingsWith({
      resDefBoardTypeId: UUID,
      resDefRateTypeId: UUID,
      resDefAgencyId: UUID,
      resDefMarket: UUID,
      resDefSegment: UUID,
      resDefSource: UUID,
      resDefAdults: 2,
    }),
  );
  assert.deepEqual(d, {
    boardTypeId: UUID,
    rateTypeId: UUID,
    agencyId: UUID,
    marketId: UUID,
    segmentId: UUID,
    sourceId: UUID,
    adults: 2,
  });
});

test("readReservationRequirements maps the required flags", () => {
  const r = readReservationRequirements(
    requiredWith({ resReqMarket: true, resReqSegment: true, resReqSource: true, resReqNames: true }),
  );
  assert.deepEqual(r, { market: true, segment: true, source: true, names: true });
});

test("readReservationRequirements is empty for missing/garbage settings", () => {
  assert.deepEqual(readReservationRequirements(undefined), EMPTY_RESERVATION_REQUIREMENTS);
  assert.deepEqual(readReservationRequirements(requiredWith({ resReqMarket: "yes" })), EMPTY_RESERVATION_REQUIREMENTS);
});

test("anyReservationRequirement is true only when something is required", () => {
  assert.equal(anyReservationRequirement(EMPTY_RESERVATION_REQUIREMENTS), false);
  assert.equal(anyReservationRequirement({ ...EMPTY_RESERVATION_REQUIREMENTS, source: true }), true);
});

test("readCancellationPolicy maps reason-required and room status", () => {
  assert.deepEqual(
    readCancellationPolicy({
      hotelDefinition: {
        reservationOther: { resDefaultCancelReasonRequired: true, resRoomStatusAfterCancel: "dirty" },
      },
    }),
    { reasonRequired: true, roomStatusAfterCancel: "dirty" },
  );
});

test("readCancellationPolicy defaults to keep for missing/garbage settings", () => {
  assert.deepEqual(readCancellationPolicy(undefined), EMPTY_CANCELLATION_POLICY);
  assert.deepEqual(
    readCancellationPolicy({
      hotelDefinition: { reservationOther: { resRoomStatusAfterCancel: "demolished" } },
    }),
    EMPTY_CANCELLATION_POLICY,
  );
});

test("readReservationRules maps resCatchDuplicate", () => {
  assert.deepEqual(
    readReservationRules({ hotelDefinition: { reservationOther: { resCatchDuplicate: true } } }),
    { catchDuplicate: true },
  );
  assert.deepEqual(readReservationRules(undefined), EMPTY_RESERVATION_RULES);
  assert.deepEqual(
    readReservationRules({ hotelDefinition: { reservationOther: { resCatchDuplicate: "on" } } }),
    EMPTY_RESERVATION_RULES,
  );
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
