// The "stay" a visitor is shopping for: dates, party and room count. Parsed
// from the URL (so a search can be shared, bookmarked and carried from the
// website's booking bar straight into the booking engine) and clamped to the
// hotel's live online-booking settings. PURE — no I/O, fully unit-tested.

export type WebsiteStay = {
  checkIn: string;
  checkOut: string;
  adults: number;
  childAges: number[];
  rooms: number;
};

export type StayQuery = {
  check_in?: string | string[];
  check_out?: string | string[];
  adults?: string | string[];
  children?: string | string[];
  rooms?: string | string[];
};

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_ROOMS = 5;
export const MAX_CHILDREN = 6;

const DAY_MS = 86_400_000;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / DAY_MS);
}

/** Child ages as "4,9" → [4, 9]; anything unusable is dropped, never guessed. */
export function parseChildAges(value: string | string[] | undefined, maxChildren = MAX_CHILDREN): number[] {
  return first(value)
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number)
    .filter((age) => Number.isInteger(age) && age >= 0 && age <= 17)
    .slice(0, maxChildren);
}

/**
 * Parse a stay from URL query params. Returns `null` for `stay` when no dates
 * were requested yet (the website shows its booking bar instead of results),
 * plus the party defaults so the form can be pre-filled either way.
 */
export function parseStayQuery(
  query: StayQuery,
  { today, defaultNights = 1 }: { today: string; defaultNights?: number },
): { stay: WebsiteStay | null; adults: number; childAges: number[]; rooms: number } {
  const adults = Math.min(Math.max(1, Number(first(query.adults)) || 2), 12);
  const childAges = parseChildAges(query.children);
  const rooms = Math.min(Math.max(1, Number(first(query.rooms)) || 1), MAX_ROOMS);
  const checkIn = first(query.check_in);
  const checkOut = first(query.check_out);
  if (!isValidDate(checkIn)) return { stay: null, adults, childAges, rooms };
  const validOut = isValidDate(checkOut) && checkOut > checkIn ? checkOut : addDays(checkIn, Math.max(1, defaultNights));
  const arrival = checkIn < today ? today : checkIn;
  const departure = validOut <= arrival ? addDays(arrival, Math.max(1, nightsBetween(checkIn, validOut) || defaultNights)) : validOut;
  return { stay: { checkIn: arrival, checkOut: departure, adults, childAges, rooms }, adults, childAges, rooms };
}

/** A sensible default stay for the booking bar: tomorrow → the night after. */
export function defaultStay(today: string, nights = 1): WebsiteStay {
  const checkIn = addDays(today, 1);
  return { checkIn, checkOut: addDays(checkIn, nights), adults: 2, childAges: [], rooms: 1 };
}

export function stayToQuery(stay: WebsiteStay): Record<string, string> {
  const query: Record<string, string> = {
    check_in: stay.checkIn,
    check_out: stay.checkOut,
    adults: String(stay.adults),
  };
  if (stay.childAges.length) query.children = stay.childAges.join(",");
  if (stay.rooms > 1) query.rooms = String(stay.rooms);
  return query;
}
