// Reload reconstruction (read-only). Given the persisted reservation_occupants
// rows for a reservation, rebuild the ordered occupant list the reservation form
// loads into — Adult 1 (primary), Adult 2, Adult 3, Child 1, Child 2 — with each
// guest's id, role, kind, order and stay context (nationality / DOB / age at
// check-in). This is the proof that a saved reservation is reloadable: nothing is
// derived from transient React state, only from persisted context.
//
// Pure: no React, no DB. The server reader passes rows straight from the
// reservation_occupants table.

export type OccupantContextRow = {
  guest_id: string | null;
  role: string;
  kind: string;
  ordinal: number;
  slot_key: string;
  age_at_checkin: number | null;
  nationality: string | null;
  date_of_birth: string | null;
  phone?: string | null;
  email?: string | null;
};

export type ReconstructedOccupant = {
  slotKey: string;
  role: "primary" | "accompanying";
  kind: "adult" | "child";
  ordinal: number;
  guestId: string | null;
  ageAtCheckin: number | null;
  nationality: string | null;
  dateOfBirth: string | null;
  phone: string | null;
  email: string | null;
  /** Human-facing label position: Adult 1 = primary, Adult 2, …, Child 1, … */
  humanIndex: number;
};

/**
 * Reconstruct the ordered occupant list: the primary (adult-0) first, then the
 * accompanying adults by ordinal, then the children by ordinal. Rows with an
 * unknown role/kind are normalized defensively (never dropped).
 */
export function reconstructOccupants(rows: readonly OccupantContextRow[]): ReconstructedOccupant[] {
  const normalized = rows.map((row) => {
    const kind: "adult" | "child" = row.kind === "child" ? "child" : "adult";
    const role: "primary" | "accompanying" = row.role === "primary" ? "primary" : "accompanying";
    return {
      slotKey: row.slot_key,
      role,
      kind,
      ordinal: Number.isFinite(row.ordinal) ? Math.trunc(row.ordinal) : 0,
      guestId: row.guest_id,
      ageAtCheckin: row.age_at_checkin ?? null,
      nationality: row.nationality ?? null,
      dateOfBirth: row.date_of_birth ?? null,
      phone: row.phone ?? null,
      email: row.email ?? null,
      humanIndex: 0,
    };
  });
  // Adults (kind=adult) before children, each ordered by ordinal; the primary is
  // adult ordinal 0, so it sorts first naturally.
  normalized.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "adult" ? -1 : 1;
    return a.ordinal - b.ordinal;
  });
  // Human index is 1-based within kind (Adult 1..n, Child 1..n).
  let adultN = 0;
  let childN = 0;
  for (const occ of normalized) {
    occ.humanIndex = occ.kind === "adult" ? (adultN += 1) : (childN += 1);
  }
  return normalized;
}
