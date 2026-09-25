// iCal (RFC 5545) — the calendar format every holiday-rental channel speaks
// (Airbnb, Booking.com, Vrbo, FeWo-direkt, Holidu …) without a partner API.
// Import: read VEVENTs as busy date ranges. Export: publish our busy ranges.
// Accommodation works on whole nights: [start, end) as dates, like stays.

export type IcalBusyRange = {
  uid: string;
  start: string; // YYYY-MM-DD, first night
  end: string; // YYYY-MM-DD, departure day (exclusive)
  summary: string;
};

const DATE_RE = /^(\d{4})(\d{2})(\d{2})/;

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function unescapeText(value: string): string {
  return value.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

function toIsoDate(value: string): string | null {
  const m = DATE_RE.exec(value.trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Busy ranges of an iCal feed. Cancelled events, events without a start and
 * inverted ranges are skipped; a missing DTEND means one night. Only the date
 * part of DATE-TIME values is used (check-in / check-out days).
 */
export function parseIcalBusyRanges(text: string, maxEvents = 2000): IcalBusyRange[] {
  const ranges: IcalBusyRange[] = [];
  let current: Record<string, string> | null = null;
  for (const line of unfold(text)) {
    if (/^BEGIN:VEVENT$/i.test(line.trim())) {
      current = {};
      continue;
    }
    if (/^END:VEVENT$/i.test(line.trim())) {
      if (current) {
        const start = current.DTSTART ? toIsoDate(current.DTSTART) : null;
        const end = current.DTEND ? toIsoDate(current.DTEND) : start ? addDays(start, 1) : null;
        const cancelled = (current.STATUS ?? "").toUpperCase() === "CANCELLED";
        if (start && end && end > start && !cancelled) {
          ranges.push({
            uid: (current.UID ?? `${start}_${end}`).slice(0, 255),
            start,
            end,
            summary: unescapeText(current.SUMMARY ?? "").slice(0, 200),
          });
          if (ranges.length >= maxEvents) break;
        }
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).split(";")[0].toUpperCase();
    if (["DTSTART", "DTEND", "UID", "SUMMARY", "STATUS"].includes(name) && current[name] === undefined) {
      current[name] = line.slice(colon + 1);
    }
  }
  return ranges;
}

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold to 75 octets per line (RFC 5545 §3.1). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest, "utf8") > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut), "utf8") > 75) cut -= 1;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

const compact = (date: string) => date.replace(/-/g, "");

/**
 * Our busy nights for one apartment as an iCal feed. Never carries guest
 * names or other personal data — channels only need "not available".
 */
export function buildIcalFeed(input: {
  calendarName: string;
  ranges: readonly { uid: string; start: string; end: string }[];
  stampUtc: string; // e.g. 2026-09-25T10:00:00Z
}): string {
  const stamp = input.stampUtc.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MeinHotel//Ferienwohnungen//DE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(input.calendarName)}`,
  ];
  for (const r of input.ranges) {
    if (!(r.end > r.start)) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escapeText(r.uid)}@meinhotel`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(r.start)}`,
      `DTEND;VALUE=DATE:${compact(r.end)}`,
      "SUMMARY:Not available",
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
