// Typed, safe occupant errors for the reservation flow. Maps the strict
// occupant-payload parse/slot errors AND the server's in-transaction validation
// failures to a stable machine code and a localized message that NEVER contains a
// raw UUID, SQL, PostgREST text or a table name — only a human-facing slot label
// ("Adult 2", "Child 1") when one applies.
//
// Pure: no React, no DB. TR/DE/EN come from the serializable reference strings.

import type { AppLanguage } from "@/lib/i18n";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { parseSlotKey } from "@/lib/front-office/occupant-payload";
import type { OccupantParseError, OccupantSlotError } from "@/lib/front-office/occupant-payload";

export type OccupantErrorCode =
  | "occupant_guest_not_found"
  | "occupant_cross_hotel"
  | "occupant_duplicate"
  | "primary_as_additional"
  | "occupant_count_mismatch"
  | "occupant_slot_invalid"
  | "occupant_slot_missing"
  | "occupant_unknown_field"
  | "occupant_name_required"
  | "child_age_missing"
  | "occupant_context_invalid"
  | "occupant_locked"
  | "room_became_unavailable"
  | "reservation_update_conflict";

/** Human-facing slot label ("Adult 2" / "Child 1"), never the raw slot key. */
export function occupantSlotLabel(slotKey: string | null | undefined, lang: AppLanguage): string {
  const strings = referenceStrings(lang).occupants;
  const parsed = slotKey ? parseSlotKey(slotKey) : null;
  if (!parsed) return strings.heading; // generic fallback — never leak a raw key
  const template = parsed.kind === "child" ? strings.child : strings.adult;
  return template.replace("{n}", String(parsed.index + 1));
}

/** Localized, safe message for a typed occupant error. */
export function occupantErrorMessage(
  code: OccupantErrorCode,
  lang: AppLanguage,
  slotKey?: string | null,
): string {
  const e = referenceStrings(lang).occupantErrors;
  const label = occupantSlotLabel(slotKey, lang);
  const table: Record<OccupantErrorCode, string> = {
    occupant_guest_not_found: e.guest_not_found,
    occupant_cross_hotel: e.cross_hotel,
    occupant_duplicate: e.duplicate,
    primary_as_additional: e.primary_as_additional,
    occupant_count_mismatch: e.count_mismatch,
    occupant_slot_invalid: e.slot_invalid,
    occupant_slot_missing: e.slot_missing,
    occupant_unknown_field: e.unknown_field,
    occupant_name_required: e.name_required,
    child_age_missing: e.child_age_missing,
    occupant_context_invalid: e.context_invalid,
    occupant_locked: e.locked,
    room_became_unavailable: e.room_unavailable,
    reservation_update_conflict: e.update_conflict,
  };
  return table[code].replace("{slot}", label);
}

/** Map a strict payload PARSE error to a typed occupant code + offending slot. */
export function occupantParseErrorToCode(
  error: OccupantParseError,
): { code: OccupantErrorCode; slotKey?: string } {
  switch (error.code) {
    case "unknown_field":
      return { code: "occupant_unknown_field", slotKey: error.slotKey };
    case "duplicate_slot":
    case "duplicate_guest":
      return { code: "occupant_duplicate", slotKey: error.slotKey };
    case "kind_mismatch":
    case "bad_guest_id":
    case "bad_dob":
    case "bad_age":
      return { code: "occupant_context_invalid", slotKey: error.slotKey };
    case "bad_slot_key":
    case "invalid_json":
    case "not_array":
    case "too_many":
      return { code: "occupant_context_invalid" };
  }
}

/** Map a slot-SET validation error to a typed occupant code + offending slot. */
export function occupantSlotErrorToCode(
  error: OccupantSlotError,
): { code: OccupantErrorCode; slotKey: string } {
  return error.code === "slot_invalid"
    ? { code: "occupant_slot_invalid", slotKey: error.slotKey }
    : { code: "occupant_slot_missing", slotKey: error.slotKey };
}
