// Google Hotel ARI (Availability, Rates, Inventory) foundation.
//
// Google Hotel Center consumes, per room type ("Room") and rate plan
// ("PackageData"), a per-date series of: rooms available, price + currency,
// and stay restrictions (min/max stay, closed to arrival/departure, stop
// sell). This module builds that snapshot from the PMS's own data — room
// categories bridged to rate-engine room types, physical rooms, open
// reservations and the rate calendar. It is a PURE function so it can be unit
// tested; the booking-engine phase wraps it in feed endpoints (Transaction /
// OTA HotelRateAmountNotif messages) for Google.

export type AriRoomType = {
  id: string;
  name: string;
  /** Inventory room categories bridged to this rate-engine room type. */
  categoryIds: string[];
};

export type AriPhysicalRoom = {
  id: string;
  categoryId: string | null;
  /** Rooms out of order are excluded from sellable inventory. */
  outOfOrder?: boolean;
  /** Date-ranged out-of-order periods [start, end): excluded on those nights only. */
  blockedRanges?: { start: string; end: string }[];
};

export type AriReservation = {
  /** The assigned room's category, or null for a floating (room-less) booking. */
  roomCategoryId: string | null;
  /**
   * The room type the reservation has allocated. Used to consume inventory when
   * the reservation is floating (no physical room yet); ignored once a room is
   * assigned, because the assigned room's category is authoritative.
   */
  roomTypeId?: string | null;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  status: string;
};

export type AriRateRow = {
  roomTypeId: string;
  ratePlanId: string;
  date: string;
  priceCents: number;
  currency: string;
  minStay?: number | null;
  maxStay?: number | null;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
  stopSell?: boolean;
  priority?: number;
};

export type AriDay = {
  date: string;
  /** Sellable rooms: physical (non-OOO) rooms minus overlapping open reservations. */
  available: number;
  /** Best (highest-priority) rate for the date; null when no rate is loaded. */
  priceCents: number | null;
  currency: string | null;
  minStay: number | null;
  maxStay: number | null;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  /** True when explicitly stop-sold OR when no rate exists for the date. */
  stopSell: boolean;
};

export type AriRoomTypeSnapshot = {
  roomTypeId: string;
  roomTypeName: string;
  ratePlanId: string;
  days: AriDay[];
};

/** Reservation statuses that consume inventory. */
const BLOCKING_STATUSES = new Set(["inquiry", "confirmed", "checked_in"]);

/** OTA/Google meal-plan codes supported by the feeds. */
export const GOOGLE_MEAL_PLANS = ["RO", "BB", "HB", "FB", "AI"] as const;
export type GoogleMealPlan = (typeof GOOGLE_MEAL_PLANS)[number];

/**
 * Normalize a free-text meal plan (settings/board code) to the Google/OTA code.
 * Unknown values fall back to RO (room only) — feeds must never emit garbage.
 */
export function googleMealPlanCode(mealPlan: string | null | undefined): GoogleMealPlan {
  const value = (mealPlan ?? "").trim().toUpperCase();
  if ((GOOGLE_MEAL_PLANS as readonly string[]).includes(value)) return value as GoogleMealPlan;
  if (["UF", "ULTRA", "UAI"].includes(value)) return "AI";
  if (["HP", "HALF", "HALFBOARD"].includes(value)) return "HB";
  if (["VP", "FULL", "FULLBOARD"].includes(value)) return "FB";
  if (["B&B", "BREAKFAST", "OF"].includes(value)) return "BB";
  return "RO";
}

function listDates(start: string, endExclusive: string): string[] {
  const out: string[] = [];
  for (
    let d = new Date(`${start}T00:00:00Z`);
    d < new Date(`${endExclusive}T00:00:00Z`);
    d = new Date(d.getTime() + 86_400_000)
  )
    out.push(d.toISOString().slice(0, 10));
  return out;
}

/**
 * Build the per-date ARI series for one room type + rate plan over [start, end).
 *
 * Availability = physical, in-service rooms of the bridged categories minus
 * reservations in a blocking status that occupy the night. Rates come from the
 * highest-priority calendar row per date; a date without a rate is emitted as
 * stop-sell so Google never shows an unpriced room.
 */
export function buildAriSnapshot({
  roomType,
  ratePlanId,
  start,
  endExclusive,
  rooms,
  reservations,
  rateRows,
}: {
  roomType: AriRoomType;
  ratePlanId: string;
  start: string;
  endExclusive: string;
  rooms: AriPhysicalRoom[];
  reservations: AriReservation[];
  rateRows: AriRateRow[];
}): AriRoomTypeSnapshot {
  const categorySet = new Set(roomType.categoryIds);
  const typeRooms = rooms.filter(
    (room) => room.categoryId && categorySet.has(room.categoryId) && !room.outOfOrder,
  );
  const physicalOn = (date: string) =>
    typeRooms.filter((room) => !(room.blockedRanges ?? []).some((b) => b.start <= date && date < b.end)).length;
  const relevantReservations = reservations.filter((reservation) => {
    if (!BLOCKING_STATUSES.has(reservation.status)) return false;
    // A reservation with a physical room consumes inventory through that room's
    // category. This branch wins so assigning a room later never double-counts.
    if (reservation.roomCategoryId) return categorySet.has(reservation.roomCategoryId);
    // A floating (room-less) reservation consumes its allocated room type.
    return reservation.roomTypeId != null && reservation.roomTypeId === roomType.id;
  });
  const bestRate = new Map<string, AriRateRow>();
  for (const row of rateRows) {
    if (row.roomTypeId !== roomType.id || row.ratePlanId !== ratePlanId) continue;
    const current = bestRate.get(row.date);
    if (!current || (row.priority ?? 0) > (current.priority ?? 0)) bestRate.set(row.date, row);
  }

  const days = listDates(start, endExclusive).map((date): AriDay => {
    const occupied = relevantReservations.filter(
      (reservation) => reservation.checkIn <= date && reservation.checkOut > date,
    ).length;
    const rate = bestRate.get(date);
    return {
      date,
      available: Math.max(0, physicalOn(date) - occupied),
      priceCents: rate ? rate.priceCents : null,
      currency: rate ? rate.currency : null,
      minStay: rate?.minStay ?? null,
      maxStay: rate?.maxStay ?? null,
      closedToArrival: Boolean(rate?.closedToArrival),
      closedToDeparture: Boolean(rate?.closedToDeparture),
      stopSell: !rate || Boolean(rate.stopSell),
    };
  });

  return { roomTypeId: roomType.id, roomTypeName: roomType.name, ratePlanId, days };
}
