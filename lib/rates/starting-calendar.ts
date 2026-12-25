// First prices for a new hotel: one nightly price per room category, written
// into the rate calendar day by day. Pure – the server action only adds I/O.

export type StartingPrice = { roomTypeId: string; priceCents: number };

export type StartingRateRow = {
  room_type_id: string;
  rate_plan_id: string;
  date: string;
  base_price_cents: number;
  currency: string;
  priority: number;
};

/** Prices are written for one year; seasons are then edited in the calendar. */
export const STARTING_RATE_DAYS = 365;

export function buildStartingRates(input: {
  prices: StartingPrice[];
  ratePlanId: string;
  startDate: string;
  currency: string;
  days?: number;
}): StartingRateRow[] {
  const days = input.days ?? STARTING_RATE_DAYS;
  const start = Date.parse(`${input.startDate}T00:00:00Z`);
  const rows: StartingRateRow[] = [];
  // Two categories can share a room type; the calendar holds one price per
  // type and night, so the first priced category wins.
  const seen = new Set<string>();
  for (const { roomTypeId, priceCents } of input.prices) {
    if (seen.has(roomTypeId) || !Number.isInteger(priceCents) || priceCents <= 0) continue;
    seen.add(roomTypeId);
    for (let day = 0; day < days; day += 1) {
      rows.push({
        room_type_id: roomTypeId,
        rate_plan_id: input.ratePlanId,
        date: new Date(start + day * 86_400_000).toISOString().slice(0, 10),
        base_price_cents: priceCents,
        currency: input.currency,
        priority: 10,
      });
    }
  }
  return rows;
}

/** "120", "120.50" or "120,50" → cents; anything else (or ≤ 0) → null. */
export function parsePriceCents(value: unknown): number | null {
  const text = typeof value === "string" ? value.trim().replace(",", ".") : "";
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return cents > 0 ? cents : null;
}
