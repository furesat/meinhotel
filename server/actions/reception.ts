/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createReservationSchema } from "@/lib/validations/reservations";
import { parseGuestName } from "@/lib/front-office/guest-name";
import { collectNewGuestFields, readGuestRequirements, type NewGuestFields } from "@/lib/front-office/guest-requirements";
import { readReservationRules } from "@/lib/front-office/reservation-defaults";
import {
  findGuestDuplicateError,
  readGuestDuplicateChecks,
  EMPTY_GUEST_DUPLICATE_CHECKS,
  type GuestDuplicateChecks,
} from "@/lib/guests/duplicates";

type ReceptionReservationState = {
  ok: boolean;
  error?: string;
  reservationId?: string;
};
const receptionConflictStatuses = [
  "inquiry",
  "confirmed",
  "checked_in",
] as const;

function str(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function roomHasReceptionConflict({
  hotelId,
  roomId,
  checkIn,
  checkOut,
  ignoreReservationId,
}: {
  hotelId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  ignoreReservationId?: string;
}) {
  const supabase = await createClient();
  let query = supabase
    .from("reservations")
    .select("id")
    .eq("hotel_id", hotelId)
    .eq("room_id", roomId)
    .in("status", [...receptionConflictStatuses])
    .lt("check_in", checkOut)
    .gt("check_out", checkIn)
    .limit(1);
  if (ignoreReservationId) query = query.neq("id", ignoreReservationId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

async function findOrCreateGuest(
  hotelId: string,
  firstName: string,
  lastName: string,
  fields?: NewGuestFields,
  dupChecks: GuestDuplicateChecks = EMPTY_GUEST_DUPLICATE_CHECKS,
) {
  const supabase = await createClient();
  const first = firstName.trim();
  const last = lastName.trim();
  if (!first && !last)
    throw new Error("Guest first name or last name is required.");
  const { data: existing, error: existingError } = await supabase
    .from("guests")
    .select("id")
    .eq("hotel_id", hotelId)
    .ilike("first_name", first || "Guest")
    .ilike("last_name", last || "")
    .limit(1)
    .maybeSingle();
  if (existingError) throw new Error(existingError.message);
  if (existing?.id) return existing.id as string;
  // Duplicate control (Settings → Guest): block a second guest with the same
  // phone / e-mail / ID number before inserting.
  const dupError = await findGuestDuplicateError(supabase, hotelId, dupChecks, {
    email: fields?.email,
    phone: fields?.phone,
    documentNumber: fields?.document_number,
  });
  if (dupError) throw new Error(dupError);
  const guestRow: Record<string, unknown> = { hotel_id: hotelId, first_name: first || "Guest", last_name: last || "" };
  for (const [key, value] of Object.entries(fields ?? {})) if (value != null) guestRow[key] = value;
  const { data, error } = await supabase
    .from("guests")
    .insert(guestRow as any)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function createReceptionReservation(
  _prev: ReceptionReservationState,
  formData: FormData,
): Promise<ReceptionReservationState> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Create a hotel first." };
    const parsedGuestName = parseGuestName(str(formData, "guest_full_name"));
    const explicitGuestId = str(formData, "primary_guest_id");
    let primaryGuestId = explicitGuestId;
    if (!primaryGuestId) {
      // New guest typed in → enforce the hotel's required guest fields
      // (Settings → Reservation → Guest) and capture them onto the guest.
      const collected = collectNewGuestFields((key) => str(formData, key), readGuestRequirements((hotel as any).settings));
      if ("error" in collected) return { ok: false, error: collected.error };
      primaryGuestId = await findOrCreateGuest(
        hotel.id,
        str(formData, "guest_first_name") || parsedGuestName.firstName,
        str(formData, "guest_last_name") || parsedGuestName.lastName,
        collected.fields,
        readGuestDuplicateChecks((hotel as any).settings),
      );
    }
    const raw = {
      room_id: str(formData, "room_id") || undefined,
      primary_guest_id: primaryGuestId,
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
    const supabase = await createClient();
    const {
      board_type_id: _boardTypeId,
      rate_type_id: _rateTypeId,
      agency_id: _agencyId,
      // Classification (market/segment/source) is captured on the full
      // reservation form, not on the quick reception entry — drop them here so
      // the typed insert stays in sync with the generated schema types.
      market_id: _marketId,
      segment_id: _segmentId,
      source_id: _sourceId,
      ...reservationInput
    } = parsed.data;
    void _boardTypeId;
    void _rateTypeId;
    void _agencyId;
    void _marketId;
    void _segmentId;
    void _sourceId;
    if (
      reservationInput.room_id &&
      receptionConflictStatuses.includes(
        reservationInput.status as (typeof receptionConflictStatuses)[number],
      ) &&
      (await roomHasReceptionConflict({
        hotelId: hotel.id,
        roomId: reservationInput.room_id,
        checkIn: reservationInput.check_in,
        checkOut: reservationInput.check_out,
      }))
    ) {
      return {
        ok: false,
        error: "Room already has a reception reservation in this date range.",
      };
    }
    // Duplicate catch (Settings → Reservation → Other rules → resCatchDuplicate):
    // the same guest cannot hold two open reservations on overlapping dates.
    if (readReservationRules((hotel as any).settings).catchDuplicate) {
      const { data: dupRows, error: dupError } = await supabase
        .from("reservations")
        .select("id")
        .eq("hotel_id", hotel.id)
        .eq("primary_guest_id", reservationInput.primary_guest_id)
        .in("status", [...receptionConflictStatuses])
        .lt("check_in", reservationInput.check_out)
        .gt("check_out", reservationInput.check_in)
        .limit(1);
      if (!dupError && dupRows?.length) {
        return {
          ok: false,
          error:
            "This guest already has a reservation in this date range (duplicate catch is on in the hotel settings).",
        };
      }
    }
    const { data: reservation, error } = await supabase
      .from("reservations")
      .insert({ ...reservationInput, hotel_id: hotel.id })
      .select("id")
      .single();
    if (error) {
      // The DB exclusion constraint is the source of truth for double-booking:
      // it catches the race where two receptionists confirm the same room/dates
      // at once and both pass the earlier in-memory availability check. Match on
      // the standard Postgres exclusion_violation code (23P01) first — it is
      // language-agnostic — and keep the message regex only as a fallback.
      const code = (error as { code?: string }).code;
      if (
        code === "23P01" ||
        /reservations_no_double_booking|exclusion|conflicting key value/i.test(
          error.message,
        )
      )
        return {
          ok: false,
          error: "Room already has a reception reservation in this date range.",
        };
      return { ok: false, error: error.message };
    }

    for (let i = 1; i <= 4; i += 1) {
      const parsedAdditional = parseGuestName(
        str(formData, `additional_${i}_full_name`),
      );
      const first =
        str(formData, `additional_${i}_first_name`) ||
        parsedAdditional.firstName;
      const last =
        str(formData, `additional_${i}_last_name`) || parsedAdditional.lastName;
      if (!first && !last) continue;
      const guestId =
        str(formData, `additional_${i}_guest_id`) ||
        (await findOrCreateGuest(hotel.id, first, last));
      await supabase
        .from("reservation_guests")
        .insert({
          hotel_id: hotel.id,
          reservation_id: reservation.id,
          guest_id: guestId,
        });
    }

    revalidatePath("/reception");
    revalidatePath("/reservations");
    revalidatePath("/dashboard");
    revalidatePath("/room-rack");
    return { ok: true, reservationId: reservation.id };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not create reservation.",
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
    const supabase = await createClient();
    if (
      roomId &&
      (await roomHasReceptionConflict({
        hotelId: hotel.id,
        roomId,
        checkIn,
        checkOut,
        ignoreReservationId: id,
      }))
    ) {
      return {
        ok: false,
        error: "Room already has a reception reservation in this date range.",
      };
    }
    const { error } = await supabase
      .from("reservations")
      .update({ room_id: roomId, check_in: checkIn, check_out: checkOut })
      .eq("hotel_id", hotel.id)
      .eq("id", id);
    if (error) return { ok: false, error: error.message };
    if (!roomId) {
      // Dragged back to the unassigned pool — drop the orphaned room stay so
      // the room frees up in the rack/housekeeping views.
      const { error: stayError } = await (
        supabase.from("room_stays" as never) as any
      )
        .delete()
        .eq("hotel_id", hotel.id)
        .eq("reservation_id", id);
      if (stayError) return { ok: false, error: stayError.message };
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
        error instanceof Error
          ? error.message
          : "Could not update reservation.",
    };
  }
}
