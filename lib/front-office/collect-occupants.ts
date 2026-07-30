// Shared occupant collection for BOTH reservation create and edit. Strictly
// parses the `occupants` JSON payload, validates the exact legal slot set for the
// declared occupancy, rejects primary-as-additional before the RPC, verifies each
// selected occupant guest exists in THIS hotel (via the RLS-scoped client, not
// picker search results), and maps every occupant to a PmsAdditionalGuest that
// carries slot / kind / ordinal / child age + stay-context nationality/DOB. An
// unnamed slot (no guest, no name) is forwarded as a context-only element so its
// slot identity persists. Returns a typed, localized message on any failure.
//
// Server-safe module (no "use server"): imported by the reservation server
// actions; the DB access is via the caller's authenticated Supabase client.

/* eslint-disable @typescript-eslint/no-explicit-any */

import {
  parseOccupantsPayload,
  validateOccupantSlots,
  parseSlotKey,
} from "@/lib/front-office/occupant-payload";
import {
  occupantErrorMessage,
  occupantParseErrorToCode,
  occupantSlotErrorToCode,
} from "@/lib/front-office/occupant-errors";
import type { PmsAdditionalGuest } from "@/lib/reservations/transactions";
import type { AppLanguage } from "@/lib/i18n";

export type CollectOccupantsResult =
  | { ok: true; guests: PmsAdditionalGuest[] }
  | { ok: false; error: string };

/**
 * Collect the accompanying occupants from the strict `occupants` payload. `lang`
 * localizes the safe error message (the reception surface is Turkish-first).
 */
export async function collectOccupantsFromPayload(
  supabase: any,
  hotelId: string,
  payload: string,
  adults: number,
  children: number,
  primaryGuestId: string | null,
  lang: AppLanguage = "tr",
): Promise<CollectOccupantsResult> {
  const parsed = parseOccupantsPayload(payload);
  if (!parsed.ok) {
    const mapped = occupantParseErrorToCode(parsed.error);
    return { ok: false, error: occupantErrorMessage(mapped.code, lang, mapped.slotKey) };
  }
  const slotError = validateOccupantSlots(parsed.occupants, adults, children);
  if (slotError) {
    const mapped = occupantSlotErrorToCode(slotError);
    return { ok: false, error: occupantErrorMessage(mapped.code, lang, mapped.slotKey) };
  }

  // The primary can never also be an accompanying occupant.
  if (primaryGuestId) {
    const clash = parsed.occupants.find((o) => o.guestId === primaryGuestId);
    if (clash) return { ok: false, error: occupantErrorMessage("primary_as_additional", lang, clash.slotKey) };
  }

  // Verify each selected occupant guest is a real guest of THIS hotel.
  const selectedIds = parsed.occupants.map((o) => o.guestId).filter((id): id is string => Boolean(id));
  if (selectedIds.length) {
    const { data: found } = await supabase.from("guests").select("id").eq("hotel_id", hotelId).in("id", selectedIds);
    const visible = new Set((found ?? []).map((row: { id: string }) => row.id));
    const missing = parsed.occupants.find((o) => o.guestId && !visible.has(o.guestId));
    if (missing) return { ok: false, error: occupantErrorMessage("occupant_guest_not_found", lang, missing.slotKey) };
  }

  const guests: PmsAdditionalGuest[] = [];
  for (const occupant of parsed.occupants) {
    const slot = parseSlotKey(occupant.slotKey);
    const context = {
      slot_key: occupant.slotKey,
      kind: occupant.kind,
      ordinal: slot ? slot.index : null,
      ...(occupant.ageAtCheckin != null ? { age_at_checkin: occupant.ageAtCheckin } : {}),
      ...(occupant.nationality ? { nationality: occupant.nationality } : {}),
      ...(occupant.dateOfBirth ? { date_of_birth: occupant.dateOfBirth } : {}),
    };
    if (occupant.guestId) {
      guests.push({ guest_id: occupant.guestId, ...context });
    } else if (occupant.firstName || occupant.lastName) {
      guests.push({ first_name: occupant.firstName ?? "", last_name: occupant.lastName ?? "", ...context });
    } else {
      // Unnamed active slot — forwarded so slot/kind/ordinal/age/nationality/DOB
      // persist (guest_id NULL, no stay_guest).
      guests.push({ ...context });
    }
  }
  return { ok: true, guests };
}
