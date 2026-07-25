// The structured occupant payload — the reusable, serialized occupant state that
// replaces the fixed `additional_1..4` field names (#Part 9). The client builds
// a strict JSON array of ACCOMPANYING occupants (everything except the primary,
// which the reservation form carries separately); the server parses it strictly,
// validates it, and hands it to the canonical reservation aggregate transaction.
//
// Designed so the future full pricing form consumes the SAME model without a
// rewrite: it carries the slot identity, role, guest id (link, not recreate),
// nationality and child age — everything pricing/contract resolution needs.
//
// Pure: no React, no DB. Slot identity comes from occupancy-slots.

const SLOT_KEY = /^(adult|child)-(\d+)$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hard upper bound on occupants a single reservation payload may carry. */
export const MAX_OCCUPANTS = 20;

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
  | { code: "bad_slot_key"; value: string }
  | { code: "duplicate_slot"; slotKey: string }
  | { code: "duplicate_guest"; guestId: string }
  | { code: "bad_guest_id"; slotKey: string }
  | { code: "bad_dob"; slotKey: string }
  | { code: "bad_age"; slotKey: string }
  | { code: "count_mismatch"; expectedAdults: number; expectedChildren: number };

function cleanStr(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Build the JSON string the hidden input submits, from client assignments. */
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
 * Strictly parse + validate the occupant payload. Rejects malformed JSON,
 * non-arrays, unknown/duplicate slot keys, non-uuid guest ids, duplicate guests,
 * bad DOB/age, and over-length. Returns typed errors — never throws.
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
    if (!item || typeof item !== "object") return { ok: false, error: { code: "bad_slot_key", value: String(item) } };
    const record = item as Record<string, unknown>;
    const slotKey = typeof record.slotKey === "string" ? record.slotKey : "";
    const match = SLOT_KEY.exec(slotKey);
    if (!match) return { ok: false, error: { code: "bad_slot_key", value: slotKey } };
    const kind = match[1] as "adult" | "child";
    if (record.kind !== kind) return { ok: false, error: { code: "bad_slot_key", value: slotKey } };
    if (seenSlots.has(slotKey)) return { ok: false, error: { code: "duplicate_slot", slotKey } };
    seenSlots.add(slotKey);

    const guestId = cleanStr(record.guestId);
    if (guestId) {
      if (!UUID.test(guestId)) return { ok: false, error: { code: "bad_guest_id", slotKey } };
      if (seenGuests.has(guestId)) return { ok: false, error: { code: "duplicate_guest", guestId } };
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

/**
 * Verify the payload does not carry MORE accompanying occupants than the declared
 * adults/children allow (accompanying = adults−1 + children). The payload only
 * lists FILLED slots, so fewer than expected is legal (unnamed occupants); more
 * than expected is tampering and is rejected. Returns a typed error or null.
 */
export function validateOccupantCounts(
  occupants: readonly OccupantPayloadEntry[],
  adults: number,
  children: number,
): OccupantParseError | null {
  const adultAccompanying = occupants.filter((o) => o.kind === "adult").length;
  const childAccompanying = occupants.filter((o) => o.kind === "child").length;
  const expectedAdults = Math.max(0, Math.floor(adults) - 1);
  const expectedChildren = Math.max(0, Math.floor(children));
  if (adultAccompanying > expectedAdults || childAccompanying > expectedChildren) {
    return { code: "count_mismatch", expectedAdults, expectedChildren };
  }
  return null;
}
