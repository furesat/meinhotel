// Night-audit planner — the pure heart of the day-end ("gün sonu") process.
//
// Given the business date being closed, the reservations around it, their
// night prices, the rooms and the configured policy, it decides WITHOUT side
// effects:
//   - what blocks the audit (overdue departures, zero room prices, open POS…),
//   - which expected arrivals become no-show / cancelled,
//   - which accommodation nights must be posted to the folio,
//   - which occupied rooms get the day-end housekeeping status,
//   - the day's statistics (occupancy, ADR, RevPAR, revenue) to snapshot.
// The server action executes this plan step by step; every step is idempotent,
// so re-running a half-finished audit is safe.

import { addDays } from "@/lib/calendar/date-range";
import { canAuditDate } from "@/lib/night-audit/business-date";
import type { NightAuditPolicy } from "@/lib/night-audit/policy";
import { closingReceiptsDue } from "@/lib/fiscalization/rksv";

export type AuditReservation = {
  id: string;
  status: string;
  check_in: string;
  check_out: string;
  room_id: string | null;
  room_number?: string | null;
  guest_name?: string | null;
  adults?: number | null;
  children?: number | null;
};

export type AuditNightPrice = {
  id: string;
  reservation_id: string;
  stay_date: string;
  final_cents: number;
  currency: string;
  posting_status: string;
};

export type AuditRoom = {
  id: string;
  number: string;
  housekeeping_status: string;
  is_active?: boolean | null;
};

export type NightAuditInput = {
  businessDate: string;
  calendarToday: string;
  currency: string;
  policy: NightAuditPolicy;
  reservations: AuditReservation[];
  nightPrices: AuditNightPrice[];
  rooms: AuditRoom[];
  openPosChecks: number;
  /** Rooms under an active out-of-order block on the business date (room_blocks). */
  blockedRoomIds?: readonly string[];
  /** Legal folio balance (calculate_reservation_balance) of stays that checked out on the date. */
  checkoutBalances?: readonly { reservationId: string; openCents: number }[];
  /** The hotel takes cash/card (RKSV applies): remind the Monats-/Jahresbeleg at month / year end. */
  rksvReminders?: boolean;
};

export type NightAuditIssueKind =
  | "future_date"
  | "overdue_departure"
  | "pending_arrival"
  | "missing_room_price"
  | "zero_room_price"
  | "open_pos_checks"
  | "open_checkout_folio"
  | "rksv_month_receipt"
  | "rksv_year_receipt";

export type NightAuditIssue = {
  kind: NightAuditIssueKind;
  severity: "blocker" | "warning";
  reservationId?: string;
  roomNumber?: string | null;
  guestName?: string | null;
  count?: number;
};

export type NightAuditPosting = {
  nightPriceId: string;
  reservationId: string;
  stayDate: string;
  amountCents: number;
  currency: string;
};

export type NightAuditStats = {
  totalRooms: number;
  outOfOrderRooms: number;
  sellableRooms: number;
  occupiedRooms: number;
  inHouseReservations: number;
  guestsInHouse: number;
  arrivals: number;
  departures: number;
  noShows: number;
  cancellations: number;
  occupancyPct: number;
  roomRevenueCents: number;
  adrCents: number;
  revparCents: number;
  currency: string;
};

export type NightAuditPlan = {
  businessDate: string;
  canRun: boolean;
  issues: NightAuditIssue[];
  /** Expected arrivals that never checked in, with the action the policy applies. */
  arrivalAction: NightAuditPolicy["expectedArrivalAction"];
  pendingArrivals: AuditReservation[];
  /** Pending arrivals whose arrival moves to the next day (deUpdateNotCheckedInReservations). */
  arrivalRolls: AuditReservation[];
  /** Overdue in-house stays extended by one night (deExtendNotCheckedOutInhouse). */
  extensions: AuditReservation[];
  postings: NightAuditPosting[];
  roomsToMark: string[];
  stats: NightAuditStats;
};

/** A stay occupies its room on `date` when date ∈ [check_in, check_out). */
function staysOn(r: AuditReservation, date: string): boolean {
  return r.check_in <= date && date < r.check_out;
}

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

export function planNightAudit(input: NightAuditInput): NightAuditPlan {
  const { businessDate: d, policy } = input;
  const issues: NightAuditIssue[] = [];

  if (!canAuditDate(d, input.calendarToday)) issues.push({ kind: "future_date", severity: "blocker" });
  if (input.rksvReminders) {
    for (const due of closingReceiptsDue(d)) {
      issues.push({ kind: due === "year" ? "rksv_year_receipt" : "rksv_month_receipt", severity: "warning" });
    }
  }

  const next = addDays(d, 1);

  // Guests who were due by the business date but never arrived.
  const pendingArrivals = input.reservations.filter((r) => r.status === "confirmed" && r.check_in <= d);
  // "Keep" + deUpdateNotCheckedInReservations: the arrival moves to tomorrow
  // (only while at least one night is left), so the booking keeps holding its
  // room without counting as a stay that never started.
  const arrivalRolls =
    policy.expectedArrivalAction === "keep" && policy.rollPendingArrivals
      ? pendingArrivals.filter((r) => r.check_out > next)
      : [];
  const rolledIds = new Set(arrivalRolls.map((r) => r.id));
  if (policy.expectedArrivalAction === "keep") {
    for (const r of pendingArrivals.filter((r) => !rolledIds.has(r.id)))
      issues.push({ kind: "pending_arrival", severity: "warning", reservationId: r.id, roomNumber: r.room_number, guestName: r.guest_name });
  }

  const checkedIn = input.reservations.filter((r) => r.status === "checked_in");

  // A guest still in house on/after the departure day: check out before the day
  // can close, or — when the hotel says so — the stay is extended by one night.
  const overdue = checkedIn.filter((r) => r.check_out <= d);
  const extensions = policy.allowOverdueDepartures ? overdue : [];
  for (const r of overdue) {
    issues.push({
      kind: "overdue_departure",
      severity: policy.allowOverdueDepartures ? "warning" : "blocker",
      reservationId: r.id,
      roomNumber: r.room_number,
      guestName: r.guest_name,
    });
  }

  // Checked-out folios that still carry a balance (deCheckoutFoliosControl).
  if (policy.checkCheckoutFolios) {
    const departed = new Map(input.reservations.filter((r) => r.status === "checked_out").map((r) => [r.id, r]));
    for (const b of input.checkoutBalances ?? []) {
      const r = departed.get(b.reservationId);
      if (!r || b.openCents === 0) continue;
      issues.push({ kind: "open_checkout_folio", severity: "blocker", reservationId: r.id, roomNumber: r.room_number, guestName: r.guest_name, count: b.openCents });
    }
  }

  // Tonight's in-house stays, including the ones the audit extends.
  const inHouse = [
    ...checkedIn.filter((r) => staysOn(r, d)),
    ...extensions.map((r) => ({ ...r, check_out: next })),
  ];
  const inHouseIds = new Set(inHouse.map((r) => r.id));

  // Accommodation postings: tonight plus any earlier unposted night of a stay
  // that is still in house (catches up when the hotel starts using the audit
  // mid-stay). Posting is idempotent per night in the database.
  const postings: NightAuditPosting[] = [];
  const nightsByReservation = new Map<string, AuditNightPrice[]>();
  for (const n of input.nightPrices) {
    if (!inHouseIds.has(n.reservation_id)) continue;
    const list = nightsByReservation.get(n.reservation_id) ?? [];
    list.push(n);
    nightsByReservation.set(n.reservation_id, list);
  }
  let roomRevenueCents = 0;
  for (const r of inHouse) {
    const nights = nightsByReservation.get(r.id) ?? [];
    const tonight = nights.find((n) => n.stay_date === d);
    if (!tonight) {
      issues.push({ kind: "missing_room_price", severity: "warning", reservationId: r.id, roomNumber: r.room_number, guestName: r.guest_name });
    } else {
      if (tonight.final_cents === 0 && policy.stopOnZeroRoomPrice)
        issues.push({ kind: "zero_room_price", severity: "blocker", reservationId: r.id, roomNumber: r.room_number, guestName: r.guest_name });
      if (tonight.currency === input.currency) roomRevenueCents += tonight.final_cents;
    }
    for (const n of nights) {
      if (n.posting_status !== "unposted" || n.stay_date > d || n.stay_date < r.check_in) continue;
      postings.push({ nightPriceId: n.id, reservationId: r.id, stayDate: n.stay_date, amountCents: n.final_cents, currency: n.currency });
    }
  }
  postings.sort((a, b) => a.stayDate.localeCompare(b.stayDate) || a.reservationId.localeCompare(b.reservationId));

  if (input.openPosChecks > 0)
    issues.push({ kind: "open_pos_checks", severity: policy.stopOnOpenPosChecks ? "blocker" : "warning", count: input.openPosChecks });

  // Rooms: sellable inventory and the day-end housekeeping sweep.
  const activeRooms = input.rooms.filter((room) => room.is_active !== false);
  const blocked = new Set(input.blockedRoomIds ?? []);
  const outOfOrder = activeRooms.filter((room) => room.housekeeping_status === "out_of_order" || blocked.has(room.id));
  const sellableRooms = activeRooms.length - outOfOrder.length;
  const occupiedRoomIds = new Set(inHouse.map((r) => r.room_id).filter((id): id is string => Boolean(id)));
  const roomsToMark = policy.markOccupiedRooms
    ? activeRooms
        .filter((room) => occupiedRoomIds.has(room.id))
        .filter((room) => room.housekeeping_status !== "out_of_order" && room.housekeeping_status !== policy.occupiedRoomStatus)
        .map((room) => room.id)
    : [];

  const occupiedRooms = occupiedRoomIds.size;
  const arrivals = input.reservations.filter(
    (r) => r.check_in === d && (r.status === "checked_in" || r.status === "checked_out"),
  ).length;
  const departures = input.reservations.filter((r) => r.status === "checked_out" && r.check_out === d).length;

  const stats: NightAuditStats = {
    totalRooms: activeRooms.length,
    outOfOrderRooms: outOfOrder.length,
    sellableRooms,
    occupiedRooms,
    inHouseReservations: inHouse.length,
    guestsInHouse: inHouse.reduce((sum, r) => sum + Number(r.adults ?? 0) + Number(r.children ?? 0), 0),
    arrivals,
    departures,
    noShows: policy.expectedArrivalAction === "noShow" ? pendingArrivals.length : 0,
    cancellations: policy.expectedArrivalAction === "cancel" ? pendingArrivals.length : 0,
    occupancyPct: pct(occupiedRooms, sellableRooms),
    roomRevenueCents,
    adrCents: occupiedRooms > 0 ? Math.round(roomRevenueCents / occupiedRooms) : 0,
    revparCents: sellableRooms > 0 ? Math.round(roomRevenueCents / sellableRooms) : 0,
    currency: input.currency,
  };

  return {
    businessDate: d,
    canRun: !issues.some((issue) => issue.severity === "blocker"),
    issues,
    arrivalAction: policy.expectedArrivalAction,
    pendingArrivals,
    arrivalRolls,
    extensions,
    postings,
    roomsToMark,
    stats,
  };
}
