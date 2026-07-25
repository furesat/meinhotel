// The structured occupant payload — the reusable, serialized occupant state that
// replaces the fixed `additional_1..4` field names (#Part 9). The client builds
// a strict JSON array of ACCOMPANYING occupants (everything except the primary,
// which the reservation form carries separately); the server parses it strictly,
// validates it against the declared occupancy, and hands it to the canonical
// reservation aggregate transaction.
//
// Strictness (this is the whole point):
//   * the payload carries EXACTLY these keys per entry — an unknown key is a hard
//     error, never silently ignored;
//   * `slotKey` is `adult-<n>` / `child-<n>` with NO leading zero and a
//     non-negative index; `kind` must agree with the prefix;
//   * for a declared occupancy the payload must list the EXACT legal accompanying
//     slot set once each (adults=3,children=2 → adult-1, adult-2, child-0,
//     child-1) — extras, missing slots, adult-0 (that is the primary) and
//     out-of-range indexes are all rejected;
//   * an occupant may be UNNAMED (guestId=null, no name) — the slot identity is
//     still validated; the hotel's name requirement is enforced by the server.
//
// Pure: no React, no DB. Slot identity comes from occupancy-slots.

// `adult-0` / `adult-12` / `child-3` — non-negative, NO leading zero.
const SLOT_KEY = /^(adult|child)-(0|[1-9]\d*)$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hard upper bound on occupants a single reservation payload may carry. */
export const MAX_OCCUPANTS = 20;

/** The ONLY keys a serialized occupant entry may contain. Any other key is a
 *  hard `unknown_field` error — the payload is a strict contract, not a bag. */
export const OCCUPANT_ALLOWED_KEYS = [
  "slotKey",
  "kind",
  "guestId",
  "firstName",
  "lastName",
  "nationality",
  "dateOfBirth",
  "ageAtCheckin",
] as const;
const ALLOWED = new Set<string>(OCCUPANT_ALLOWED_KEYS);

/** One serialized accompanying occupant. */
export type OccupantPayloadEntry = {
  slotKey: string;
  kind: "adult" | "child";
  guestId: string | null;
  firstName: string | null;
  lastName: string | null;
  nationality: string | null;
  dateOfBirth: string | null;
  ageAtCheckin: number | null;
};

export type OccupantParseError =
  | { code: "invalid_json" }
  | { code: "not_array" }
  | { code: "too_many"; max: number }
  | { code: "unknown_field"; slotKey: string; field: string }
  | { code: "bad_slot_key"; value: string }
  | { code: "kind_mismatch"; slotKey: string }
  | { code: "duplicate_slot"; slotKey: string }
  | { code: "duplicate_guest"; slotKey: string }
  | { code: "bad_guest_id"; slotKey: string }
  | { code: "bad_dob"; slotKey: string }
  | { code: "bad_age"; slotKey: string };

/** Slot-set validation against the declared occupancy (separate from per-entry
 *  parsing). Identifies the offending slot for a targeted, human-facing error. */
export type OccupantSlotError =
  | { code: "slot_invalid"; slotKey: string }
  | { code: "slot_missing"; slotKey: string };

function cleanStr(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Parse a slot key into its kind + index, or null when malformed. */
export function parseSlotKey(slotKey: string): { kind: "adult" | "child"; index: number } | null {
  const match = SLOT_KEY.exec(slotKey);
  if (!match) return null;
  return { kind: match[1] as "adult" | "child", index: Number(match[2]) };
}

/** Build the JSON string the hidden input submits, from client assignments.
 *  Emits EXACTLY the allowed keys so the strict parser accepts it. */
export function buildOccupantsPayload(entries: readonly OccupantPayloadEntry[]): string {
  return JSON.stringify(
    entries.map((entry) => ({
      slotKey: entry.slotKey,
      kind: entry.kind,
      guestId: entry.guestId ?? null,
      firstName: entry.firstName ?? null,
      lastName: entry.lastName ?? null,
      nationality: entry.nationality ?? null,
      dateOfBirth: entry.dateOfBirth ?? null,
      ageAtCheckin: entry.ageAtCheckin ?? null,
    })),
  );
}

/**
 * Strictly parse the occupant payload. Rejects malformed JSON, non-arrays,
 * unknown keys, unknown/duplicate slot keys, kind mismatch, non-uuid guest ids,
 * duplicate guests, bad DOB/age, and over-length. Returns typed errors — never
 * throws. Does NOT check the slot set against the declared occupancy — that is
 * `validateOccupantSlots`, which needs the adults/children counts.
 */
export function parseOccupantsPayload(
  raw: string | null | undefined,
): { ok: true; occupants: OccupantPayloadEntry[] } | { ok: false; error: OccupantParseError } {
  if (!raw || !raw.trim()) return { ok: true, occupants: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: { code: "invalid_json" } };
  }
  if (!Array.isArray(data)) return { ok: false, error: { code: "not_array" } };
  if (data.length > MAX_OCCUPANTS) return { ok: false, error: { code: "too_many", max: MAX_OCCUPANTS } };

  const occupants: OccupantPayloadEntry[] = [];
  const seenSlots = new Set<string>();
  const seenGuests = new Set<string>();
  for (const item of data) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: { code: "bad_slot_key", value: String(item) } };
    }
    const record = item as Record<string, unknown>;
    const slotKey = typeof record.slotKey === "string" ? record.slotKey : "";
    const parsedSlot = parseSlotKey(slotKey);
    if (!parsedSlot) return { ok: false, error: { code: "bad_slot_key", value: slotKey } };

    // Reject ANY key outside the allowed contract (never silently ignore).
    for (const key of Object.keys(record)) {
      if (!ALLOWED.has(key)) return { ok: false, error: { code: "unknown_field", slotKey, field: key } };
    }

    const kind = parsedSlot.kind;
    if (record.kind !== kind) return { ok: false, error: { code: "kind_mismatch", slotKey } };
    if (seenSlots.has(slotKey)) return { ok: false, error: { code: "duplicate_slot", slotKey } };
    seenSlots.add(slotKey);

    const guestId = cleanStr(record.guestId);
    if (guestId) {
      if (!UUID.test(guestId)) return { ok: false, error: { code: "bad_guest_id", slotKey } };
      if (seenGuests.has(guestId)) return { ok: false, error: { code: "duplicate_guest", slotKey } };
      seenGuests.add(guestId);
    }

    const dateOfBirth = cleanStr(record.dateOfBirth);
    if (dateOfBirth && !ISO_DATE.test(dateOfBirth)) return { ok: false, error: { code: "bad_dob", slotKey } };

    let ageAtCheckin: number | null = null;
    if (record.ageAtCheckin != null && record.ageAtCheckin !== "") {
      const age = Number(record.ageAtCheckin);
      if (!Number.isInteger(age) || age < 0 || age > 130) return { ok: false, error: { code: "bad_age", slotKey } };
      ageAtCheckin = age;
    }

    occupants.push({
      slotKey,
      kind,
      guestId,
      firstName: cleanStr(record.firstName),
      lastName: cleanStr(record.lastName),
      nationality: cleanStr(record.nationality),
      dateOfBirth,
      ageAtCheckin,
    });
  }
  return { ok: true, occupants };
}

/** The exact legal accompanying slot keys for a declared occupancy. adult-0 is
 *  the primary (carried separately), so accompanying adults are 1..adults-1 and
 *  children are 0..children-1. */
export function legalAccompanyingSlots(adults: number, children: number): string[] {
  const a = Math.max(0, Math.floor(adults) - 1);
  const c = Math.max(0, Math.floor(children));
  const slots: string[] = [];
  for (let i = 1; i <= a; i += 1) slots.push(`adult-${i}`);
  for (let i = 0; i < c; i += 1) slots.push(`child-${i}`);
  return slots;
}

/**
 * Validate the parsed occupants against the declared occupancy: the payload must
 * contain EXACTLY the legal accompanying slot set (each once). Returns the first
 * offending slot as a typed error, or null when the set is exact. An occupant may
 * be UNNAMED (guestId=null) — its slot still has to be present and legal.
 */
export function validateOccupantSlots(
  occupants: readonly OccupantPayloadEntry[],
  adults: number,
  children: number,
): OccupantSlotError | null {
  const legal = new Set(legalAccompanyingSlots(adults, children));
  const present = new Set<string>();
  for (const occ of occupants) {
    present.add(occ.slotKey);
    if (!legal.has(occ.slotKey)) return { code: "slot_invalid", slotKey: occ.slotKey };
  }
  for (const slot of legal) {
    if (!present.has(slot)) return { code: "slot_missing", slotKey: slot };
  }
  return null;
}
