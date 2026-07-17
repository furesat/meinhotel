/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createReservationSchema } from "@/lib/validations/reservations";
import { parseGuestName } from "@/lib/front-office/guest-name";
import { collectNewGuestFields, readGuestRequirements } from "@/lib/front-office/guest-requirements";
import { readReservationRules } from "@/lib/front-office/reservation-defaults";
import { readGuestDuplicateChecks } from "@/lib/guests/duplicates";
import {
  createPmsReservation,
  pmsErrorMessage,
  setPmsReservationPlacement,
  type PmsAdditionalGuest,
} from "@/lib/reservations/transactions";

type ReceptionReservationState = {
  ok: boolean;
  error?: string;
  reservationId?: string;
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

function requireInspection(settings: Record<string, unknown>): boolean {
  return settings.require_inspection_before_sellable === true;
}

// Collect up to four additional guests from the quick form. Each is either an
// explicitly chosen guest id or a typed name — resolved (find-or-create) INSIDE
// the reservation transaction, never before it.
function collectAdditionalGuests(formData: FormData): PmsAdditionalGuest[] {
  const guests: PmsAdditionalGuest[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const explicit = str(formData, `additional_${i}_guest_id`);
    if (explicit) {
      guests.push({ guest_id: explicit });
      continue;
    }
    const parsed = parseGuestName(str(formData, `additional_${i}_full_name`));
    const first = str(formData, `additional_${i}_first_name`) || parsed.firstName;
    const last = str(formData, `additional_${i}_last_name`) || parsed.lastName;
    if (!first && !last) continue;
    guests.push({ first_name: first, last_name: last });
  }
  return guests;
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
      primaryGuest = { first_name: first, last_name: last, ...collected.fields };
    }

    const raw = {
      room_id: str(formData, "room_id") || undefined,
      primary_guest_id: primaryGuestId ?? "",
      status: str(formData, "status") || "inquiry",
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

    const dup = readGuestDuplicateChecks(settings);
    const supabase = await createClient();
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
      additionalGuests: collectAdditionalGuests(formData),
      requireInspection: requireInspection(settings),
      catchDuplicate: readReservationRules(settings).catchDuplicate,
      dupEmail: dup.email,
      dupPhone: dup.phone,
      dupPassport: dup.passport,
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
    return { ok: true, reservationId: outcome.data.reservationId };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not create reservation.",
    };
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
    const settings = settingsOf(hotel as any);
    const supabase = await createClient();
    const outcome = await setPmsReservationPlacement(supabase, {
      hotelId: hotel.id,
      reservationId: id,
      roomId,
      checkIn,
      checkOut,
      auto: false,
      requireInspection: requireInspection(settings),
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
