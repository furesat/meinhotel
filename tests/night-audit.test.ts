import test from "node:test";
import assert from "node:assert/strict";
import {
  businessDateLagDays,
  canAuditDate,
  isArrivalDue,
  resolveBusinessDate,
} from "../lib/night-audit/business-date";
import { DEFAULT_NIGHT_AUDIT_POLICY, dayEndSettingsLocked, readNightAuditPolicy, type NightAuditPolicy } from "../lib/night-audit/policy";
import { planNightAudit, type AuditNightPrice, type AuditReservation, type AuditRoom } from "../lib/night-audit/plan";

const D = "2026-09-24";

test("business date is the calendar day until the first audit, then last audit + 1", () => {
  assert.equal(resolveBusinessDate(null, D), D);
  assert.equal(resolveBusinessDate("garbage", D), D);
  assert.equal(resolveBusinessDate("2026-09-20", D), "2026-09-21");
  assert.equal(resolveBusinessDate("2026-12-31", "2027-01-05"), "2027-01-01");
  assert.equal(businessDateLagDays("2026-09-21", D), 3);
  assert.equal(businessDateLagDays(D, D), 0);
  assert.equal(businessDateLagDays("2026-09-25", D), 0);
});

test("a day can only be audited once it has started", () => {
  assert.equal(canAuditDate(D, D), true);
  assert.equal(canAuditDate("2026-09-20", D), true);
  assert.equal(canAuditDate("2026-09-25", D), false);
});

test("check-in / no-show are only allowed from the arrival day on", () => {
  assert.equal(isArrivalDue(D, D), true);
  assert.equal(isArrivalDue("2026-09-23", D), true);
  assert.equal(isArrivalDue("2026-09-25", D), false);
  assert.equal(isArrivalDue("", D), false);
});

test("policy reader brings the dayEnd + housekeeping settings to life with safe defaults", () => {
  assert.deepEqual(readNightAuditPolicy(null), DEFAULT_NIGHT_AUDIT_POLICY);
  assert.deepEqual(readNightAuditPolicy({ hotelDefinition: { dayEnd: { deExpectedArrivalStatus: "bogus" } } }), DEFAULT_NIGHT_AUDIT_POLICY);
  const policy = readNightAuditPolicy({
    hotelDefinition: {
      dayEnd: {
        deExpectedArrivalStatus: "noShow",
        deRoomPriceZeroStop: true,
        deDayEndPosOpenTableControl: true,
        deExtendNotCheckedOutInhouse: true,
        deUpdateNotCheckedInReservations: true,
        deCheckoutFoliosControl: true,
      },
      housekeeping: { hkMarkAllDirtyAtDayEnd: true, hkDayEndOccupiedRoomStatus: "clean" },
    },
  });
  assert.deepEqual(policy, {
    expectedArrivalAction: "noShow",
    stopOnZeroRoomPrice: true,
    stopOnOpenPosChecks: true,
    allowOverdueDepartures: true,
    rollPendingArrivals: true,
    checkCheckoutFolios: true,
    markOccupiedRooms: true,
    occupiedRoomStatus: "clean",
  });
});

const rooms: AuditRoom[] = [
  { id: "r1", number: "101", housekeeping_status: "clean" },
  { id: "r2", number: "102", housekeeping_status: "inspected" },
  { id: "r3", number: "103", housekeeping_status: "out_of_order" },
  { id: "r4", number: "104", housekeeping_status: "clean" },
  { id: "r5", number: "105", housekeeping_status: "clean", is_active: false },
];

function res(id: string, status: string, checkIn: string, checkOut: string, roomId: string | null, extra: Partial<AuditReservation> = {}): AuditReservation {
  return { id, status, check_in: checkIn, check_out: checkOut, room_id: roomId, room_number: roomId, guest_name: id, adults: 2, children: 0, ...extra };
}

function night(id: string, reservationId: string, date: string, cents: number, status = "unposted", currency = "EUR"): AuditNightPrice {
  return { id, reservation_id: reservationId, stay_date: date, final_cents: cents, currency, posting_status: status };
}

function plan(policy: Partial<NightAuditPolicy> = {}, overrides: Partial<Parameters<typeof planNightAudit>[0]> = {}) {
  return planNightAudit({
    businessDate: D,
    calendarToday: D,
    currency: "EUR",
    policy: { ...DEFAULT_NIGHT_AUDIT_POLICY, ...policy },
    rooms,
    openPosChecks: 0,
    reservations: [
      res("stay-a", "checked_in", "2026-09-22", "2026-09-26", "r1", { children: 1 }),
      res("stay-b", "checked_in", D, "2026-09-25", "r2"),
      res("arrival-late", "confirmed", D, "2026-09-27", "r4"),
      res("left-today", "checked_out", "2026-09-20", D, "r4"),
      res("future", "confirmed", "2026-09-30", "2026-10-02", "r4"),
    ],
    nightPrices: [
      night("a-22", "stay-a", "2026-09-22", 10_000, "posted"),
      night("a-23", "stay-a", "2026-09-23", 10_000),
      night("a-24", "stay-a", D, 10_000),
      night("a-25", "stay-a", "2026-09-25", 10_000),
      night("b-24", "stay-b", D, 12_000),
    ],
    ...overrides,
  });
}

test("posts tonight plus earlier unposted nights of in-house stays, never future ones", () => {
  const p = plan();
  assert.equal(p.canRun, true);
  assert.deepEqual(
    p.postings.map((x) => x.nightPriceId),
    ["a-23", "a-24", "b-24"],
  );
});

test("computes occupancy, ADR and RevPAR on sellable rooms (active, not out of order)", () => {
  const { stats } = plan();
  assert.equal(stats.totalRooms, 4);
  assert.equal(stats.outOfOrderRooms, 1);
  assert.equal(stats.sellableRooms, 3);
  assert.equal(stats.occupiedRooms, 2);
  assert.equal(stats.inHouseReservations, 2);
  assert.equal(stats.guestsInHouse, 5);
  assert.equal(stats.arrivals, 1);
  assert.equal(stats.departures, 1);
  assert.equal(stats.roomRevenueCents, 22_000);
  assert.equal(stats.adrCents, 11_000);
  assert.equal(stats.revparCents, 7_333);
  assert.equal(stats.occupancyPct, 66.7);
});

test("foreign-currency nights are posted but kept out of the hotel-currency revenue", () => {
  const p = plan({}, { nightPrices: [night("b-24", "stay-b", D, 12_000, "unposted", "USD"), night("a-24", "stay-a", D, 10_000)] });
  assert.equal(p.stats.roomRevenueCents, 10_000);
  assert.equal(p.postings.length, 2);
});

test("expected arrivals: keep warns, noShow / cancel act and count", () => {
  const keep = plan();
  assert.deepEqual(keep.pendingArrivals.map((r) => r.id), ["arrival-late"]);
  assert.ok(keep.issues.some((i) => i.kind === "pending_arrival" && i.severity === "warning"));
  assert.equal(keep.stats.noShows, 0);

  const noShow = plan({ expectedArrivalAction: "noShow" });
  assert.equal(noShow.issues.some((i) => i.kind === "pending_arrival"), false);
  assert.equal(noShow.stats.noShows, 1);
  assert.equal(noShow.arrivalAction, "noShow");

  assert.equal(plan({ expectedArrivalAction: "cancel" }).stats.cancellations, 1);
});

test("an overdue departure blocks the audit unless the hotel extends such stays", () => {
  const reservations = [res("overdue", "checked_in", "2026-09-20", D, "r1")];
  const blocked = plan({}, { reservations });
  assert.equal(blocked.canRun, false);
  assert.equal(blocked.issues[0].kind, "overdue_departure");
  assert.equal(blocked.issues[0].severity, "blocker");
  assert.deepEqual(blocked.extensions, []);
  const extended = plan({ allowOverdueDepartures: true }, { reservations });
  assert.equal(extended.canRun, true);
  assert.deepEqual(extended.extensions.map((r) => r.id), ["overdue"]);
  // Extended by one night → in house tonight, but no agreed price for it yet.
  assert.equal(extended.stats.inHouseReservations, 1);
  assert.equal(extended.stats.occupiedRooms, 1);
  assert.equal(extended.postings.length, 0);
  assert.ok(extended.issues.some((i) => i.kind === "missing_room_price" && i.reservationId === "overdue"));
});

test("keep + roll moves a no-show's arrival to tomorrow while a night is left", () => {
  const reservations = [
    res("rolls", "confirmed", D, "2026-09-27", "r1"),
    res("last-night", "confirmed", D, "2026-09-25", "r2"),
  ];
  const p = plan({ rollPendingArrivals: true }, { reservations });
  assert.deepEqual(p.arrivalRolls.map((r) => r.id), ["rolls"]);
  assert.deepEqual(p.issues.filter((i) => i.kind === "pending_arrival").map((i) => i.reservationId), ["last-night"]);
  // Only applies to "keep": noShow still no-shows everyone.
  assert.deepEqual(plan({ rollPendingArrivals: true, expectedArrivalAction: "noShow" }, { reservations }).arrivalRolls, []);
});

test("an open checked-out folio blocks only when deCheckoutFoliosControl is on", () => {
  const overrides = { checkoutBalances: [{ reservationId: "left-today", openCents: 4_500 }, { reservationId: "stay-a", openCents: 900 }] };
  assert.equal(plan({}, overrides).canRun, true);
  const p = plan({ checkCheckoutFolios: true }, overrides);
  assert.equal(p.canRun, false);
  assert.deepEqual(
    p.issues.filter((i) => i.kind === "open_checkout_folio").map((i) => [i.reservationId, i.count]),
    [["left-today", 4_500]],
    "only checked-out stays count",
  );
  assert.equal(plan({ checkCheckoutFolios: true }, { checkoutBalances: [{ reservationId: "left-today", openCents: 0 }] }).canRun, true);
});

test("locked day-end options can only be changed by the owner", () => {
  const locked = { hotelDefinition: { dayEnd: { deOptionsNotEditable: true } } };
  assert.equal(dayEndSettingsLocked(locked, "manager"), true);
  assert.equal(dayEndSettingsLocked(locked, "owner"), false);
  assert.equal(dayEndSettingsLocked({}, "manager"), false);
});

test("zero room price and open POS checks block only when the hotel says so", () => {
  const zero = { nightPrices: [night("b-24", "stay-b", D, 0), night("a-24", "stay-a", D, 10_000)] };
  assert.equal(plan({}, zero).canRun, true);
  assert.equal(plan({ stopOnZeroRoomPrice: true }, zero).canRun, false);

  const pos = plan({}, { openPosChecks: 2 });
  assert.equal(pos.canRun, true);
  assert.deepEqual(pos.issues.find((i) => i.kind === "open_pos_checks"), { kind: "open_pos_checks", severity: "warning", count: 2 });
  assert.equal(plan({ stopOnOpenPosChecks: true }, { openPosChecks: 2 }).canRun, false);
});

test("an in-house stay without a price for tonight is flagged", () => {
  const p = plan({}, { nightPrices: [night("a-24", "stay-a", D, 10_000)] });
  assert.ok(p.issues.some((i) => i.kind === "missing_room_price" && i.reservationId === "stay-b"));
});

test("future business dates can never be closed", () => {
  const p = plan({}, { businessDate: "2026-09-25" });
  assert.equal(p.canRun, false);
  assert.equal(p.issues[0].kind, "future_date");
});

test("day-end housekeeping sweep marks occupied rooms that are not already in the target status", () => {
  assert.deepEqual(plan().roomsToMark, []);
  assert.deepEqual(plan({ markOccupiedRooms: true }).roomsToMark, ["r1", "r2"]);
  assert.deepEqual(plan({ markOccupiedRooms: true, occupiedRoomStatus: "inspected" }).roomsToMark, ["r1"]);
});
