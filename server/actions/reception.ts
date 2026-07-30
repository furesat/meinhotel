/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createReservationSchema } from "@/lib/validations/reservations";
import { parseGuestName } from "@/lib/front-office/guest-name";
import { collectNewGuestFields, readGuestRequirements } from "@/lib/front-office/guest-requirements";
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
import {
  createPmsReservation,
  pmsErrorMessage,
  setPmsReservationPlacement,
  transitionPmsReservation,
  type PmsAdditionalGuest,
} from "@/lib/reservations/transactions";

type ReceptionReservationState = {
  ok: boolean;
  error?: string;
  /** Typed machine code so the dialog can react specifically (e.g. offer
   * alternative rooms on room_unavailable) instead of parsing message text. */
  code?: string;
  reservationId?: string;
  primaryGuestId?: string;
  /** Status after an optional save+check-in ("checked_in" when it succeeded). */
  finalStatus?: string;
  /** Set when the reservation was created but the follow-up check-in failed. */
  checkInWarning?: string;
};

function str(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function settingsOf(hotel: { settings?: unknown }): Record<string, unknown> {
  return hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings)
    ? (hotel.settings as Record<string, unknown>)
    : {};
}

type OccupantCollectResult =
  | { ok: true; guests: PmsAdditionalGuest[] }
  | { ok: false; error: string };

// Collect accompanying occupants WITH their stay context. Preferred: the strict
// `occupants` JSON payload — parsed against the exact legal slot set, each guest
// verified to exist in THIS hotel (via the RLS-scoped client, never the picker's
// search results), the primary rejected as an additional, and each occupant
// mapped to a PmsAdditionalGuest that carries slot / kind / ordinal / child age
// and stay-context nationality + DOB. An existing guest is LINKED by id (its
// profile is never rewritten); a new one is find-or-created INSIDE the
// reservation transaction. Falls back to the legacy additional_1..4 fields.
async function collectAdditionalGuests(
  supabase: any,
  hotelId: string,
  formData: FormData,
  adults: number,
  children: number,
  primaryGuestId: string | null,
): Promise<OccupantCollectResult> {
  const payload = str(formData, "occupants");
  if (payload) {
    const parsed = parseOccupantsPayload(payload);
    if (!parsed.ok) {
      const mapped = occupantParseErrorToCode(parsed.error);
      return { ok: false, error: occupantErrorMessage(mapped.code, "tr", mapped.slotKey) };
    }
    // The payload must enumerate EXACTLY the legal accompanying slots for the
    // declared occupancy — extras, gaps, adult-0 (the primary) are all rejected.
    const slotError = validateOccupantSlots(parsed.occupants, adults, children);
    if (slotError) {
      const mapped = occupantSlotErrorToCode(slotError);
      return { ok: false, error: occupantErrorMessage(mapped.code, "tr", mapped.slotKey) };
    }

    // The primary can never also be an accompanying occupant — reject BEFORE the
    // RPC (which would silently skip it) with a targeted, human-facing message.
    if (primaryGuestId) {
      const clash = parsed.occupants.find((o) => o.guestId === primaryGuestId);
      if (clash) {
        return { ok: false, error: occupantErrorMessage("primary_as_additional", "tr", clash.slotKey) };
      }
    }

    // Verify each SELECTED occupant guest is a real guest of THIS hotel. The
    // RLS-scoped client only returns same-hotel rows, so a missing/cross-hotel id
    // is not visible → occupant_guest_not_found for that exact slot. The RPC's
    // pms_assert_same_hotel remains the authoritative backstop.
    const selectedIds = parsed.occupants
      .map((o) => o.guestId)
      .filter((id): id is string => Boolean(id));
    if (selectedIds.length) {
      const { data: found } = await supabase
        .from("guests")
        .select("id")
        .eq("hotel_id", hotelId)
        .in("id", selectedIds);
      const visible = new Set((found ?? []).map((row: { id: string }) => row.id));
      const missing = parsed.occupants.find((o) => o.guestId && !visible.has(o.guestId));
      if (missing) {
        return { ok: false, error: occupantErrorMessage("occupant_guest_not_found", "tr", missing.slotKey) };
      }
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
        // A NEW accompanying guest: find-or-created in the transaction. Its
        // nationality/DOB seed BOTH the profile and the stay context.
        guests.push({ first_name: occupant.firstName ?? "", last_name: occupant.lastName ?? "", ...context });
      } else {
        // An UNNAMED active slot (guestId=null, no name): still forwarded so its
        // slot/kind/ordinal/age/nationality/DOB persist (guest_id NULL, no
        // stay_guest). The strict slot set stays complete on reload.
        guests.push({ ...context });
      }
    }
    return { ok: true, guests };
  }
  // Legacy fallback (no strict payload) — the RPC assigns deterministic slots.
  const guests: PmsAdditionalGuest[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const explicit = str(formData, `additional_${i}_guest_id`);
    if (explicit) {
      guests.push({ guest_id: explicit });
      continue;
    }
    const parsedName = parseGuestName(str(formData, `additional_${i}_full_name`));
    const first = str(formData, `additional_${i}_first_name`) || parsedName.firstName;
    const last = str(formData, `additional_${i}_last_name`) || parsedName.lastName;
    if (!first && !last) continue;
    const dob = str(formData, `additional_${i}_dob`);
    const nationality = str(formData, `additional_${i}_nationality`);
    guests.push({
      first_name: first,
      last_name: last,
      ...(dob ? { date_of_birth: dob } : {}),
      ...(nationality ? { nationality } : {}),
    });
  }
  return { ok: true, guests };
}

export async function createReceptionReservation(
  _prev: ReceptionReservationState,
  formData: FormData,
): Promise<ReceptionReservationState> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Create a hotel first." };
    const settings = settingsOf(hotel as any);

    const primaryGuestId: string | null = str(formData, "primary_guest_id") || null;
    // Primary STAY context (Adult 1). Nationality + optional contact are reservation
    // context: they seed the primary occupant row and NEVER rewrite an existing
    // guest profile (for a brand-new guest the nationality also becomes the profile
    // nationality, below; the stay contact is stored separately either way).
    const primaryNationality = str(formData, "primary_nationality") || null;
    const primaryStayPhone = str(formData, "primary_phone") || null;
    const primaryStayEmail = str(formData, "primary_email") || null;
    const primaryStayContext: PmsAdditionalGuest = {
      ...(primaryNationality ? { nationality: primaryNationality } : {}),
      ...(primaryStayPhone ? { stay_phone: primaryStayPhone } : {}),
      ...(primaryStayEmail ? { stay_email: primaryStayEmail } : {}),
    };
    let primaryGuest: PmsAdditionalGuest | null = null;
    if (!primaryGuestId) {
      // New guest typed in → enforce the hotel's required guest fields
      // (Settings → Reservation → Guest) and capture them onto the guest.
      const collected = collectNewGuestFields((key) => str(formData, key), readGuestRequirements(settings));
      if ("error" in collected) return { ok: false, error: collected.error };
      const parsedGuestName = parseGuestName(str(formData, "guest_full_name"));
      const first = str(formData, "guest_first_name") || parsedGuestName.firstName;
      const last = str(formData, "guest_last_name") || parsedGuestName.lastName;
      if (!first && !last) return { ok: false, error: "Guest first name or last name is required." };
      primaryGuest = {
        first_name: first,
        last_name: last,
        ...collected.fields,
        ...(primaryNationality && !("nationality" in collected.fields) ? { nationality: primaryNationality } : {}),
        ...primaryStayContext,
      };
    } else if (Object.keys(primaryStayContext).length) {
      // Existing primary: pass stay context ONLY — find_or_create returns the
      // existing id and never reads these, so the profile is intact.
      primaryGuest = primaryStayContext;
    }

    // "Save + Check-in" (form submitter value). Check-in requires a confirmed
    // reservation, so the created status is forced to confirmed on this path.
    const thenCheckIn = str(formData, "then_check_in") === "1";
    const raw = {
      room_id: str(formData, "room_id") || undefined,
      primary_guest_id: primaryGuestId ?? "",
      status: thenCheckIn ? "confirmed" : str(formData, "status") || "inquiry",
      check_in: str(formData, "check_in"),
      check_out: str(formData, "check_out"),
      adults: str(formData, "adults") || "1",
      children: str(formData, "children") || "0",
      notes: [
        str(formData, "notes"),
        str(formData, "manual_daily_price")
          ? `Manual daily price: ${str(formData, "manual_daily_price")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
      reservation_type: "overnight",
    };
    const parsed = createReservationSchema.safeParse(raw);
    if (!parsed.success)
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid reservation data.",
      };
    const p = parsed.data;

    const supabase = await createClient();
    const additional = await collectAdditionalGuests(
      supabase,
      hotel.id,
      formData,
      p.adults,
      p.children,
      primaryGuestId,
    );
    if (!additional.ok) return { ok: false, error: additional.error };
    const outcome = await createPmsReservation(supabase, {
      hotelId: hotel.id,
      roomId: p.room_id,
      status: p.status,
      checkIn: p.check_in,
      checkOut: p.check_out,
      adults: p.adults,
      children: p.children,
      notes: p.notes,
      reservationType: p.reservation_type,
      // Classification + pricing definitions are captured on the full form,
      // not the quick reception entry.
      boardTypeId: null,
      rateTypeId: null,
      agencyId: null,
      marketId: null,
      segmentId: null,
      sourceId: null,
      ratePlanId: null,
      primaryGuestId,
      guest: primaryGuest,
      additionalGuests: additional.guests,
    });
    if (!outcome.ok) {
      const message =
        outcome.code === "room_unavailable"
          ? "Oda bu tarih aralığında az önce doldu. Aşağıdan boş bir oda seçin veya tarihleri değiştirin."
          : pmsErrorMessage(outcome.code, outcome.detail);
      return { ok: false, code: outcome.code, error: message };
    }

    // Optional follow-up check-in. The reservation is already committed; a
    // failing transition is reported as a warning, never as a failed save.
    let finalStatus = p.status;
    let checkInWarning: string | undefined;
    if (thenCheckIn) {
      const transition = await transitionPmsReservation(supabase, {
        hotelId: hotel.id,
        reservationId: outcome.data.reservationId,
        targetStatus: "checked_in",
        cancelReasonId: null,
        cancelNote: null,
      });
      if (transition.ok) finalStatus = "checked_in";
      else checkInWarning = pmsErrorMessage(transition.code, transition.detail);
    }

    revalidatePath("/reception");
    revalidatePath("/reservations");
    revalidatePath("/dashboard");
    revalidatePath("/room-rack");
    return {
      ok: true,
      reservationId: outcome.data.reservationId,
      primaryGuestId: outcome.data.primaryGuestId,
      finalStatus,
      checkInWarning,
    };
  } catch (error) {
    // Never surface raw driver/Postgres text to the receptionist.
    console.error("pms:reception-create-crashed", error);
    return { ok: false, code: "error", error: "Rezervasyon oluşturulamadı. Tekrar deneyin." };
  }
}

export async function updateReceptionReservationPlacement(
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Create a hotel first." };
    const id = str(formData, "id");
    const roomId = str(formData, "room_id") || null;
    const checkIn = str(formData, "check_in");
    const checkOut = str(formData, "check_out");
    if (!id || !checkIn || !checkOut)
      return {
        ok: false,
        error: "Reservation, arrival and departure are required.",
      };
    const supabase = await createClient();
    const outcome = await setPmsReservationPlacement(supabase, {
      hotelId: hotel.id,
      reservationId: id,
      roomId,
      checkIn,
      checkOut,
      auto: false,
    });
    if (!outcome.ok) {
      const message =
        outcome.code === "room_unavailable"
          ? "Room already has a reception reservation in this date range."
          : pmsErrorMessage(outcome.code, outcome.detail);
      return { ok: false, error: message };
    }
    revalidatePath("/reception");
    revalidatePath("/reservations");
    revalidatePath("/dashboard");
    revalidatePath("/room-rack");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not update reservation.",
    };
  }
}
