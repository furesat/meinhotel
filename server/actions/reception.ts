"use server";

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createReservationSchema } from "@/lib/validations/reservations";

type ReceptionReservationState = { ok: boolean; error?: string; reservationId?: string };

function str(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function findOrCreateGuest(hotelId: string, firstName: string, lastName: string) {
  const supabase = await createClient();
  const first = firstName.trim();
  const last = lastName.trim();
  if (!first && !last) throw new Error("Guest first name or last name is required.");
  const { data: existing, error: existingError } = await supabase
    .from("guests")
    .select("id")
    .eq("hotel_id", hotelId)
    .ilike("first_name", first || "%")
    .ilike("last_name", last || "%")
    .limit(1)
    .maybeSingle();
  if (existingError) throw new Error(existingError.message);
  if (existing?.id) return existing.id as string;
  const { data, error } = await supabase
    .from("guests")
    .insert({ hotel_id: hotelId, first_name: first || "Guest", last_name: last || "" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function createReceptionReservation(_prev: ReceptionReservationState, formData: FormData): Promise<ReceptionReservationState> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Create a hotel first." };
    const primaryGuestId = str(formData, "primary_guest_id") || await findOrCreateGuest(hotel.id, str(formData, "guest_first_name"), str(formData, "guest_last_name"));
    const raw = {
      room_id: str(formData, "room_id") || undefined,
      primary_guest_id: primaryGuestId,
      status: str(formData, "status") || "inquiry",
      check_in: str(formData, "check_in"),
      check_out: str(formData, "check_out"),
      adults: str(formData, "adults") || "1",
      children: str(formData, "children") || "0",
      notes: str(formData, "notes"),
      reservation_type: "overnight",
    };
    const parsed = createReservationSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid reservation data." };
    const supabase = await createClient();
    const { board_type_id: _boardTypeId, rate_type_id: _rateTypeId, agency_id: _agencyId, ...reservationInput } = parsed.data;
    void _boardTypeId; void _rateTypeId; void _agencyId;
    const { data: reservation, error } = await supabase.from("reservations")
      .insert({ ...reservationInput, hotel_id: hotel.id })
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message };

    for (let i = 1; i <= 4; i += 1) {
      const first = str(formData, `additional_${i}_first_name`);
      const last = str(formData, `additional_${i}_last_name`);
      if (!first && !last) continue;
      const guestId = str(formData, `additional_${i}_guest_id`) || await findOrCreateGuest(hotel.id, first, last);
      await supabase.from("reservation_guests").insert({ hotel_id: hotel.id, reservation_id: reservation.id, guest_id: guestId });
    }

    revalidatePath("/reception");
    revalidatePath("/calendar");
    revalidatePath("/reservations");
    revalidatePath("/dashboard");
    revalidatePath("/room-rack");
    return { ok: true, reservationId: reservation.id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not create reservation." };
  }
}
