// Police / gendarmerie guest list (KBS — Kimlik Bildirim Sistemi).
//
// Turkish accommodation law requires every guest who stays overnight to be
// reported: arrivals (giriş bildirimi) the same day, departures (çıkış
// bildirimi) when they leave, and the in-house list on request. This pure
// module turns occupants into those three lists and flags the identity data
// the report would be rejected for — so the desk can fix it before the police
// does. The actual KBS web-service transport needs the hotel's credentials and
// is a later step; the lists and the CSV export work without it.

import { countryCodeFromValue } from "@/lib/geo/countries";

export type KbsOccupant = {
  stayGuestId: string;
  reservationId: string;
  reservationStatus: string;
  occupantStatus: string;
  role: string;
  arrivalDate: string;
  departureDate: string;
  roomNumber: string | null;
  guest: {
    first_name: string | null;
    last_name: string | null;
    gender: string | null;
    date_of_birth: string | null;
    nationality: string | null;
    document_type: string | null;
    document_number: string | null;
    place_of_birth?: string | null;
  };
};

export type KbsIssue =
  | "first_name"
  | "last_name"
  | "birth_date"
  | "gender"
  | "nationality"
  | "tckn_invalid"
  | "document_number";

export type KbsRow = KbsOccupant & {
  citizen: "tr" | "foreign" | "unknown";
  issues: KbsIssue[];
};

export type KbsLists = {
  arrivals: KbsRow[];
  departures: KbsRow[];
  inHouse: KbsRow[];
  /** Rows (across all three lists, de-duplicated) that would be rejected. */
  incomplete: number;
};

/** T.C. Kimlik No checksum (11 digits, no leading zero, digits 10/11 are check digits). */
export function isValidTckn(value: string | null | undefined): boolean {
  const digits = (value ?? "").replace(/\s+/g, "");
  if (!/^[1-9]\d{10}$/.test(digits)) return false;
  const d = digits.split("").map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const eleventh = d.slice(0, 10).reduce((sum, n) => sum + n, 0) % 10;
  return d[9] === tenth && d[10] === eleventh;
}

export function citizenship(nationality: string | null | undefined): KbsRow["citizen"] {
  const value = (nationality ?? "").trim();
  if (!value) return "unknown";
  if (countryCodeFromValue(value) === "TR" || /^(t\.?\s?c\.?|türk|turk|tür|tur)$/i.test(value)) return "tr";
  return "foreign";
}

/** Identity fields the KBS report needs for this guest. */
export function kbsIssues(guest: KbsOccupant["guest"]): KbsIssue[] {
  const issues: KbsIssue[] = [];
  if (!guest.first_name?.trim()) issues.push("first_name");
  if (!guest.last_name?.trim()) issues.push("last_name");
  if (!guest.date_of_birth) issues.push("birth_date");
  if (!guest.gender || guest.gender === "not_specified") issues.push("gender");
  const citizen = citizenship(guest.nationality);
  if (citizen === "unknown") issues.push("nationality");
  if (citizen === "tr") {
    if (!isValidTckn(guest.document_number)) issues.push("tckn_invalid");
  } else if (!guest.document_number?.trim()) {
    issues.push("document_number");
  }
  return issues;
}

const REPORTED_RESERVATION_STATUSES = new Set(["checked_in", "checked_out"]);
const SKIPPED_OCCUPANTS = new Set(["REMOVED", "NO_SHOW"]);

function byRoom(a: KbsRow, b: KbsRow): number {
  return (
    (a.roomNumber ?? "").localeCompare(b.roomNumber ?? "", undefined, { numeric: true }) ||
    (a.guest.last_name ?? "").localeCompare(b.guest.last_name ?? "")
  );
}

/**
 * Build the three KBS lists for `date`. Only guests who actually arrived count
 * (reservation checked in or already checked out) — expected arrivals are not
 * reportable yet.
 */
export function buildKbsLists(occupants: KbsOccupant[], date: string): KbsLists {
  const rows: KbsRow[] = occupants
    .filter((o) => REPORTED_RESERVATION_STATUSES.has(o.reservationStatus) && !SKIPPED_OCCUPANTS.has(o.occupantStatus))
    .map((o) => ({ ...o, citizen: citizenship(o.guest.nationality), issues: kbsIssues(o.guest) }));

  const arrivals = rows.filter((r) => r.arrivalDate === date).sort(byRoom);
  const departures = rows
    .filter((r) => r.departureDate === date && (r.reservationStatus === "checked_out" || r.occupantStatus === "DEPARTED"))
    .sort(byRoom);
  const inHouse = rows
    .filter((r) => r.reservationStatus === "checked_in" && r.occupantStatus !== "DEPARTED" && r.arrivalDate <= date && date < r.departureDate)
    .sort(byRoom);

  const incomplete = new Set([...arrivals, ...departures, ...inHouse].filter((r) => r.issues.length).map((r) => r.stayGuestId)).size;
  return { arrivals, departures, inHouse, incomplete };
}

/** CSV columns in the order the KBS manual-entry screen asks for them. */
export function kbsCsvRows(rows: KbsRow[], kind: "arrival" | "departure" | "in_house"): unknown[][] {
  return rows.map((r) => [
    kind,
    r.roomNumber ?? "",
    r.guest.first_name ?? "",
    r.guest.last_name ?? "",
    r.citizen === "tr" ? (r.guest.document_number ?? "") : "",
    r.citizen === "tr" ? "" : (r.guest.document_number ?? ""),
    r.guest.nationality ?? "",
    r.guest.date_of_birth ?? "",
    r.guest.gender ?? "",
    r.guest.place_of_birth ?? "",
    r.arrivalDate,
    r.departureDate,
    r.issues.join(" "),
  ]);
}

export const KBS_CSV_HEADER = [
  "type",
  "room",
  "first_name",
  "last_name",
  "tckn",
  "passport_no",
  "nationality",
  "birth_date",
  "gender",
  "place_of_birth",
  "arrival",
  "departure",
  "missing",
];
