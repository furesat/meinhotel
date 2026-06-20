export function getTodayInTimeZone(timezone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error(`Could not resolve current date for timezone: ${timezone}`);
  }

  return `${year}-${month}-${day}`;
}

export function nightsBetween(checkIn: string, checkOut: string) {
  const start = Date.parse(`${checkIn}T00:00:00Z`);
  const end = Date.parse(`${checkOut}T00:00:00Z`);
  const nights = Math.round((end - start) / 86_400_000);
  return Math.max(0, nights);
}

export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  // Half-open interval logic: [start, end)
  return aStart < bEnd && bStart < aEnd;
}
