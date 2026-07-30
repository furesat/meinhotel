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
  /** NULL for an UNNAMED active slot (the slot exists, no guest is assigned). */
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
  /** NULL for an unnamed slot. */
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
      guestId: row.guest_id ?? null,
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

/**
 * Exact-slot reconstruction using the reservation's declared occupancy PLUS the
 * persisted rows: derives the full legal slot skeleton (adult-0 = primary, then
 * accompanying adults, then children) and overlays each persisted row's context.
 * A slot with no persisted row (e.g. a pre‑hardening legacy reservation) comes
 * back as an unnamed slot (guestId null). This is what the reservation form
 * loads into, so the slot set is always complete and stable.
 */
export function reconstructOccupantSlots(
  rows: readonly OccupantContextRow[],
  adults: number,
  children: number,
): ReconstructedOccupant[] {
  const byKind = reconstructOccupants(rows);
  const bySlot = new Map(byKind.map((o) => [o.slotKey, o]));
  const a = Math.max(1, Math.floor(adults) || 1);
  const c = Math.max(0, Math.floor(children) || 0);
  const out: ReconstructedOccupant[] = [];
  const empty = (slotKey: string, role: "primary" | "accompanying", kind: "adult" | "child", ordinal: number): ReconstructedOccupant => ({
    slotKey, role, kind, ordinal, guestId: null, ageAtCheckin: null, nationality: null, dateOfBirth: null, phone: null, email: null, humanIndex: 0,
  });
  for (let i = 0; i < a; i += 1) {
    out.push(bySlot.get(`adult-${i}`) ?? empty(`adult-${i}`, i === 0 ? "primary" : "accompanying", "adult", i));
  }
  for (let i = 0; i < c; i += 1) {
    out.push(bySlot.get(`child-${i}`) ?? empty(`child-${i}`, "accompanying", "child", i));
  }
  let adultN = 0;
  let childN = 0;
  for (const occ of out) occ.humanIndex = occ.kind === "adult" ? (adultN += 1) : (childN += 1);
  return out;
}
