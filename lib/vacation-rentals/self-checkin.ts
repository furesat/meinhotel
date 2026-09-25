// Ferienwohnungen self check-in: the guest opens a secret link, completes the
// Austrian registration sheet for everyone in the booking, and only then — and
// not earlier than N hours before the Objekt's check-in time — sees the key-box
// / door code. Everything here is pure; the page and action do the I/O.

export const CHECKIN_TOKEN = /^[0-9a-f]{40}$/;

/** Offset of `timeZone` from UTC at the given instant, in minutes. */
function tzOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/** The UTC instant of a local wall-clock date + "HH:MM" in `timeZone`. */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const [h, m] = time.split(":").map(Number);
  const guess = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h || 0, m || 0));
  let zone = timeZone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    zone = "Europe/Vienna";
  }
  // Two passes settle the offset across a DST change.
  const first = new Date(guess.getTime() - tzOffsetMinutes(guess, zone) * 60_000);
  return new Date(guess.getTime() - tzOffsetMinutes(first, zone) * 60_000);
}

export type CardState = { completion_status: string };

/** Every occupant has a completed (or verified) registration card. */
export function registrationComplete(cards: readonly CardState[]): boolean {
  return cards.length > 0 && cards.every((c) => c.completion_status === "COMPLETED" || c.completion_status === "VERIFIED");
}

export type CodeGateInput = {
  now: Date;
  arrivalDate: string;
  departureDate: string;
  checkInTime: string | null | undefined;
  timeZone: string;
  revealHours: number;
  reservationStatus: string;
  cards: readonly CardState[];
  hasCode: boolean;
  /** The Objekt wants the Kaution before the code and it is not received yet. */
  depositDue?: boolean;
};

export type CodeGate =
  | { visible: true }
  | { visible: false; reason: "no_code" | "cancelled" | "registration" | "deposit" | "too_early" | "departed"; revealAt?: Date };

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** When (and whether) the door code may be shown to the link holder. */
export function accessCodeGate(input: CodeGateInput): CodeGate {
  if (!input.hasCode) return { visible: false, reason: "no_code" };
  if (!["confirmed", "checked_in"].includes(input.reservationStatus)) return { visible: false, reason: "cancelled" };
  const departure = zonedInstant(input.departureDate, "23:59", input.timeZone);
  if (input.now.getTime() > departure.getTime()) return { visible: false, reason: "departed" };
  if (!registrationComplete(input.cards)) return { visible: false, reason: "registration" };
  if (input.depositDue) return { visible: false, reason: "deposit" };
  if (input.reservationStatus === "checked_in") return { visible: true };
  const time = TIME.test((input.checkInTime ?? "").trim()) ? (input.checkInTime as string).trim() : "15:00";
  const hours = Math.min(168, Math.max(0, Math.floor(input.revealHours)));
  const revealAt = new Date(zonedInstant(input.arrivalDate, time, input.timeZone).getTime() - hours * 3_600_000);
  if (input.now.getTime() < revealAt.getTime()) return { visible: false, reason: "too_early", revealAt };
  return { visible: true };
}

/** Form fields per occupant — the Austrian sheet: main guest gives residence and travel document. */
export type CheckinField =
  | "legal_first_name"
  | "legal_last_name"
  | "birth_date"
  | "nationality"
  | "address_line"
  | "zip"
  | "city"
  | "country"
  | "document_type"
  | "document_number"
  | "document_issue_date"
  | "document_issued_by";

const PERSON: CheckinField[] = ["legal_first_name", "legal_last_name", "birth_date", "nationality"];
const MAIN: CheckinField[] = [...PERSON, "address_line", "zip", "city", "country", "document_type", "document_number", "document_issue_date", "document_issued_by"];

export function checkinFieldsFor(role: string): CheckinField[] {
  return role === "PRIMARY" || role === "PAYER" ? MAIN : PERSON;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Stored as the register prints them (the Gästeverzeichnis is German). */
export const CHECKIN_DOCUMENT_TYPES = ["Reisepass", "Personalausweis", "Führerschein", "Sonstiges"] as const;

/**
 * Clean one occupant's submitted values: trimmed, length-capped, dates must be
 * real ISO dates in the past, country / nationality upper-cased codes when
 * short. Unknown or empty fields are dropped (never overwrite with blanks).
 */
export function sanitizeCheckinCard(role: string, raw: Record<string, string | null | undefined>, today: string): Partial<Record<CheckinField, string>> {
  const out: Partial<Record<CheckinField, string>> = {};
  for (const field of checkinFieldsFor(role)) {
    let value = (raw[field] ?? "").trim().replace(/\s+/g, " ");
    if (!value) continue;
    if (field === "birth_date" || field === "document_issue_date") {
      const parsed = new Date(`${value}T00:00:00Z`);
      // Round trip rejects 30 Feb and friends, which Date would roll over.
      if (!DATE.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || value > today) continue;
    }
    if ((field === "nationality" || field === "country") && value.length <= 3) value = value.toUpperCase();
    if (field === "document_type" && !(CHECKIN_DOCUMENT_TYPES as readonly string[]).includes(value)) continue;
    out[field] = value.slice(0, 160);
  }
  return out;
}
