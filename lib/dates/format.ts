import { getTodayInTimeZone } from "@/lib/dates";

// Deterministic calendar-date formatting for screens and documents. Pure string
// work on purpose: Intl output differs between Node and browsers (and between
// ICU versions), which breaks hydration, and `new Date("2026-12-24")` shifts by
// a day west of UTC.

const ENGLISH_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-24" (or a timestamp starting with it) → "24.12.2026" / "24 Dec 2026". */
export function formatHotelDate(value: string | null | undefined, language: string = "de"): string {
  if (!value) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  // English readers mix up 04/05 – spell the month so it can never be misread.
  if (language === "en") return `${Number(day)} ${ENGLISH_MONTHS[Number(month) - 1] ?? month} ${year}`;
  return `${day}.${month}.${year}`;
}

/** Stay range with an en dash: "24.12.2026 – 26.12.2026". */
export function formatHotelDateRange(from: string | null | undefined, to: string | null | undefined, language: string = "de"): string {
  return [formatHotelDate(from, language), formatHotelDate(to, language)].filter(Boolean).join(" – ");
}

/** The hotel's calendar day of a stored (UTC) instant: a payment at 00:30 in Vienna belongs to the new day. */
export function hotelDateOf(instant: string | null | undefined, timezone: string): string {
  if (!instant) return "";
  const time = new Date(instant);
  return Number.isNaN(time.getTime()) ? "" : getTodayInTimeZone(timezone, time);
}

/** A stored (UTC) instant on the hotel's clock: "24.12.2026, 20:03". Never print the raw timestamp – it is UTC. */
export function formatHotelDateTime(instant: string | null | undefined, timezone: string, language: string = "de"): string {
  const date = hotelDateOf(instant, timezone);
  if (!instant || !date) return "";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${formatHotelDate(date, language)}, ${part("hour")}:${part("minute")}`;
}
