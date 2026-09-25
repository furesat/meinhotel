// Austrian guest register (Gästeverzeichnis) and the monthly overnight-stay /
// Ortstaxe figures derived from it.
//
// Hotels report their Nächtigungen per month to the municipality / tourism
// association and pay the Ortstaxe on them. A Nächtigung is one person
// sleeping one night; only guests who actually stayed count (checked in or
// checked out), never cancelled / no-show bookings or removed occupants.

import { computeCityTax, type CityTaxPolicy } from "@/lib/city-tax/city-tax";
import { missingAustrianGuestSheetFields, type GuestCardRequirementInput } from "@/lib/guest-cards/status";

export type RegisterCard = GuestCardRequirementInput & {
  id: string;
  reservationId: string;
  reservationStatus: string;
  occupantStatus: string;
  roomNumber: string | null;
  arrival_date: string;
  departure_date: string;
  completion_status?: string | null;
};

export type RegisterRow = RegisterCard & {
  nightsInPeriod: number;
  liable: boolean;
  missing: string[];
};

export type RegisterSummary = {
  rows: RegisterRow[];
  guests: number;
  nights: number;
  liableNights: number;
  exemptNights: number;
  /** Per-person-night Ortstaxe due for the period (null in percent mode — see invoices). */
  cityTaxCents: number | null;
  incomplete: number;
};

const STAYED = new Set(["checked_in", "checked_out"]);
const CHILD_ROLES = new Set(["CHILD", "INFANT", "TEEN"]);

function days(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Nights of [arrival, departure) that fall inside [start, end). */
export function nightsInPeriod(arrival: string, departure: string, start: string, end: string): number {
  const from = arrival > start ? arrival : start;
  const to = departure < end ? departure : end;
  return Math.max(0, days(from, to));
}

/** The month [first day, first day of next month) for "YYYY-MM". */
export function monthPeriod(month: string): { start: string; end: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) return null;
  const next = mon === 12 ? `${year + 1}-01` : `${year}-${String(mon + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, end: `${next}-01` };
}

export function buildGuestRegister(cards: RegisterCard[], period: { start: string; end: string }, policy: CityTaxPolicy): RegisterSummary {
  const rows = cards
    .filter((c) => STAYED.has(c.reservationStatus) && c.occupantStatus !== "REMOVED" && c.occupantStatus !== "NO_SHOW")
    .map((card) => {
      const nights = nightsInPeriod(card.arrival_date, card.departure_date, period.start, period.end);
      const liable = !(policy.childrenExempt && CHILD_ROLES.has(card.role));
      return { ...card, nightsInPeriod: nights, liable, missing: missingAustrianGuestSheetFields(card) };
    })
    .filter((row) => row.nightsInPeriod > 0)
    .sort((a, b) => a.arrival_date.localeCompare(b.arrival_date) || (a.roomNumber ?? "").localeCompare(b.roomNumber ?? "", undefined, { numeric: true }));

  const nights = rows.reduce((sum, r) => sum + r.nightsInPeriod, 0);
  const liableNights = rows.filter((r) => r.liable).reduce((sum, r) => sum + r.nightsInPeriod, 0);
  const cityTax =
    policy.mode === "per_person_night"
      ? // One liable person × liableNights nights == liableNights person-nights (no per-stay cap across a month).
        computeCityTax({ ...policy, maxNights: 0 }, { adults: 1, children: 0, nights: liableNights })?.totalCents ?? 0
      : null;
  return {
    rows,
    guests: rows.length,
    nights,
    liableNights,
    exemptNights: nights - liableNights,
    cityTaxCents: cityTax,
    incomplete: rows.filter((r) => r.missing.length).length,
  };
}

export const GUEST_REGISTER_CSV_HEADER = [
  "arrival",
  "departure",
  "nights_in_period",
  "room",
  "last_name",
  "first_name",
  "birth_date",
  "nationality",
  "street",
  "zip",
  "city",
  "country",
  "document_type",
  "document_number",
  "document_issue_date",
  "document_issued_by",
  "role",
  "ortstaxe_liable",
  "missing",
];

export function guestRegisterCsvRows(rows: RegisterRow[]): unknown[][] {
  return rows.map((r) => [
    r.arrival_date,
    r.departure_date,
    r.nightsInPeriod,
    r.roomNumber ?? "",
    r.legal_last_name ?? "",
    r.legal_first_name ?? "",
    r.birth_date ?? "",
    r.nationality ?? "",
    r.address_line ?? "",
    r.zip ?? "",
    r.city ?? "",
    r.country ?? "",
    r.document_type ?? "",
    r.document_number ?? "",
    r.document_issue_date ?? "",
    r.document_issued_by ?? "",
    r.role,
    r.liable ? "yes" : "no",
    r.missing.join(" "),
  ]);
}
