// Manager report — the numbers a hotel manager reads every morning.
//
// Two halves, both pure:
//   - history: closed business days from the night-audit snapshots (the only
//     trustworthy source for past occupancy — reservations keep changing after
//     the fact, a closed day does not);
//   - forecast: "on the books" for the coming days, derived from live
//     reservations and their agreed night prices.
// Occupancy/ADR/RevPAR follow the usual industry definitions:
//   occupancy = rooms sold / sellable rooms, ADR = room revenue / rooms sold,
//   RevPAR = room revenue / sellable rooms.

import { addDays } from "@/lib/calendar/date-range";
import type { NightAuditStats } from "@/lib/night-audit/plan";

export type PeriodSummary = {
  days: number;
  roomNights: number;
  sellableNights: number;
  roomRevenueCents: number;
  occupancyPct: number;
  adrCents: number;
  revparCents: number;
  arrivals: number;
  departures: number;
  noShows: number;
  guestNights: number;
};

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

function ratio(cents: number, units: number): number {
  return units > 0 ? Math.round(cents / units) : 0;
}

/** Aggregate closed-day snapshots into period KPIs (never averages of averages). */
export function summarizePeriod(days: Pick<NightAuditStats, "occupiedRooms" | "sellableRooms" | "roomRevenueCents" | "arrivals" | "departures" | "noShows" | "guestsInHouse">[]): PeriodSummary {
  const roomNights = days.reduce((sum, d) => sum + d.occupiedRooms, 0);
  const sellableNights = days.reduce((sum, d) => sum + d.sellableRooms, 0);
  const roomRevenueCents = days.reduce((sum, d) => sum + d.roomRevenueCents, 0);
  return {
    days: days.length,
    roomNights,
    sellableNights,
    roomRevenueCents,
    occupancyPct: pct(roomNights, sellableNights),
    adrCents: ratio(roomRevenueCents, roomNights),
    revparCents: ratio(roomRevenueCents, sellableNights),
    arrivals: days.reduce((sum, d) => sum + d.arrivals, 0),
    departures: days.reduce((sum, d) => sum + d.departures, 0),
    noShows: days.reduce((sum, d) => sum + d.noShows, 0),
    guestNights: days.reduce((sum, d) => sum + d.guestsInHouse, 0),
  };
}

export type ForecastReservation = {
  id: string;
  status: string;
  check_in: string;
  check_out: string;
  adults?: number | null;
  children?: number | null;
};

export type ForecastNightPrice = {
  reservation_id: string;
  stay_date: string;
  final_cents: number;
  currency: string;
};

export type ForecastDay = {
  date: string;
  roomsSold: number;
  sellableRooms: number;
  occupancyPct: number;
  arrivals: number;
  departures: number;
  guests: number;
  roomRevenueCents: number;
  adrCents: number;
  /** Stays on this date without an agreed price (revenue is understated). */
  unpricedStays: number;
};

const ON_THE_BOOKS = new Set(["confirmed", "checked_in"]);

/**
 * On-the-books forecast for `days` dates from `start`. A reservation counts as
 * a room sold on every night it covers, whether or not a room is assigned yet —
 * unassigned bookings still consume inventory.
 */
export function buildForecast(input: {
  start: string;
  days: number;
  sellableRooms: number;
  currency: string;
  reservations: ForecastReservation[];
  nightPrices: ForecastNightPrice[];
  /** Extra rooms out of inventory per date (date-ranged out-of-order blocks). */
  blockedRoomsOn?: (date: string) => number;
}): ForecastDay[] {
  const booked = input.reservations.filter((r) => ON_THE_BOOKS.has(r.status));
  const priceByNight = new Map<string, ForecastNightPrice>();
  for (const n of input.nightPrices) priceByNight.set(`${n.reservation_id}|${n.stay_date}`, n);

  return Array.from({ length: Math.max(0, input.days) }, (_, i) => {
    const date = addDays(input.start, i);
    const staying = booked.filter((r) => r.check_in <= date && date < r.check_out);
    const sellableRooms = Math.max(0, input.sellableRooms - (input.blockedRoomsOn?.(date) ?? 0));
    let revenue = 0;
    let unpriced = 0;
    for (const r of staying) {
      const night = priceByNight.get(`${r.id}|${date}`);
      if (!night) unpriced += 1;
      else if (night.currency === input.currency) revenue += night.final_cents;
    }
    return {
      date,
      roomsSold: staying.length,
      sellableRooms,
      occupancyPct: pct(staying.length, sellableRooms),
      arrivals: booked.filter((r) => r.check_in === date).length,
      departures: input.reservations.filter((r) => r.check_out === date && (ON_THE_BOOKS.has(r.status) || r.status === "checked_out")).length,
      guests: staying.reduce((sum, r) => sum + Number(r.adults ?? 0) + Number(r.children ?? 0), 0),
      roomRevenueCents: revenue,
      adrCents: ratio(revenue, staying.length),
      unpricedStays: unpriced,
    };
  });
}

/** Forecast rows collapsed into the same KPI shape as the history summary. */
export function summarizeForecast(rows: ForecastDay[]): PeriodSummary {
  return summarizePeriod(
    rows.map((row) => ({
      occupiedRooms: row.roomsSold,
      sellableRooms: row.sellableRooms,
      roomRevenueCents: row.roomRevenueCents,
      arrivals: row.arrivals,
      departures: row.departures,
      noShows: 0,
      guestsInHouse: row.guests,
    })),
  );
}
