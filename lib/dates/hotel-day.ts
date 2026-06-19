import { todayInServerTimezone } from "@/lib/calendar/date-range";
import { getTodayInTimeZone } from "@/lib/dates";

export function getHotelDay(timezone: string) {
  try {
    return getTodayInTimeZone(timezone);
  } catch {
    return todayInServerTimezone();
  }
}

export function normalizeHotelDateInput(value: string | null | undefined, fallback = todayInServerTimezone()) {
  if (!value) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const localized = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/.exec(value);
  if (localized) {
    const [, day, month, year] = localized;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString().slice(0, 10);
}
