const DAY_MS = 86_400_000;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type CalendarReservationRange = {
  check_in: string;
  check_out: string;
};

export type ClampedReservationRange = {
  startIndex: number;
  endIndex: number;
  span: number;
  continuesFromLeft: boolean;
  continuesToRight: boolean;
};

export function parseStartDate(searchParam: string | string[] | undefined, fallback: string) {
  const value = Array.isArray(searchParam) ? searchParam[0] : searchParam;
  if (!value || !isValidDateOnly(value)) return fallback;
  return value;
}

export function addDays(date: string, days: number) {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return toDateOnly(next);
}

export function getDateRange(start: string, days: number) {
  return Array.from({ length: days }, (_, index) => addDays(start, index));
}

export function dateDiffInDays(a: string, b: string) {
  const start = Date.parse(`${a}T00:00:00.000Z`);
  const end = Date.parse(`${b}T00:00:00.000Z`);
  return Math.round((end - start) / DAY_MS);
}

export function formatDateHeader(date: string) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  const weekday = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" }).format(parsed);
  const dayMonth = new Intl.DateTimeFormat("en", { day: "2-digit", month: "short", timeZone: "UTC" }).format(parsed);
  return { weekday, dayMonth };
}

export function formatRangeDate(date: string) {
  return new Intl.DateTimeFormat("en", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00.000Z`));
}

export function clampReservationToRange(
  reservation: CalendarReservationRange,
  visibleStart: string,
  visibleEnd: string,
): ClampedReservationRange | null {
  if (reservation.check_in >= visibleEnd || reservation.check_out <= visibleStart) return null;

  const clampedStart = reservation.check_in < visibleStart ? visibleStart : reservation.check_in;
  const clampedEnd = reservation.check_out > visibleEnd ? visibleEnd : reservation.check_out;
  const startIndex = Math.max(0, dateDiffInDays(visibleStart, clampedStart));
  const endIndex = Math.max(startIndex + 1, dateDiffInDays(visibleStart, clampedEnd));
  const span = Math.max(1, endIndex - startIndex);

  return {
    startIndex,
    endIndex,
    span,
    continuesFromLeft: reservation.check_in < visibleStart,
    continuesToRight: reservation.check_out > visibleEnd,
  };
}

export function todayInServerTimezone() {
  return toDateOnly(new Date());
}

function isValidDateOnly(value: string) {
  if (!DATE_ONLY_PATTERN.test(value)) return false;
  return toDateOnly(new Date(`${value}T00:00:00.000Z`)) === value;
}

function toDateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}
