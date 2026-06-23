/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addExistingStayGuestSchema, assignFolioWindowSchema, createAndAddStayGuestSchema, occupantStatusSchema, setPrimaryStayGuestSchema, stayGuestIdSchema } from "@/lib/validations/room-occupants";
import { actionError, formString, safeRedirectPath } from "@/server/actions/helpers";
import { createGuestCardForStayGuest } from "@/server/actions/guest-cards";

async function currentHotelId(errorPath = "/room-rack") {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel.id;
}

function revalidate(roomId?: string | null, _reservationId?: string | null) {
  void _reservationId;
  revalidatePath("/room-rack");
  revalidatePath("/reservations");
  revalidatePath("/reception");
  revalidatePath("/dashboard");
  if (roomId) revalidatePath(`/rooms/${roomId}`);
  // Note: revalidatePath matches by pathname only — a query string is ignored,
  // so "/reservations" above already covers the selected-reservation view.
}

async function loadRoomStay(hotelId: string, roomStayId: string, errorPath: string) {
  const supabase = await createClient();
  const { data, error } = await (supabase.from("room_stays" as never) as any)
    .select("id, hotel_id, reservation_id, room_id, check_in, check_out")
    .eq("hotel_id", hotelId)
    .eq("id", roomStayId)
    .maybeSingle();
  if (error) actionError(errorPath, error.message);
  if (!data) actionError(errorPath, "Room stay not found.");
  return data;
}

async function ensureGuest(hotelId: string, guestId: string, errorPath: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("guests").select("id").eq("hotel_id", hotelId).eq("id", guestId).maybeSingle();
  if (error) actionError(errorPath, error.message);
  if (!data) actionError(errorPath, "Guest not found in this hotel.");
}

export async function addExistingGuestToRoomStay(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/room-rack");
  const hotelId = await currentHotelId(returnTo);
  const parsed = addExistingStayGuestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid room guest.");
  const roomStay = await loadRoomStay(hotelId, parsed.data.room_stay_id, returnTo);
  await ensureGuest(hotelId, parsed.data.guest_id, returnTo);
  const supabase = await createClient();
  if (parsed.data.role === "PRIMARY") await clearPrimary(hotelId, parsed.data.room_stay_id);
  const { data, error } = await (supabase.from("stay_guests" as never) as any).insert({ hotel_id: hotelId, reservation_id: roomStay.reservation_id, room_stay_id: roomStay.id, guest_id: parsed.data.guest_id, role: parsed.data.role, age_at_checkin: parsed.data.age_at_checkin, arrival_date: parsed.data.arrival_date, departure_date: parsed.data.departure_date, folio_window: parsed.data.folio_window, is_payer: parsed.data.is_payer, notes: parsed.data.notes }).select("id").single();
  if (error) actionError(returnTo, error.message);
  if (parsed.data.create_guest_card) await createGuestCardForStayGuest(data.id, returnTo);
  revalidate(roomStay.room_id, roomStay.reservation_id);
}

export async function createGuestAndAddToRoomStay(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/room-rack");
  const hotelId = await currentHotelId(returnTo);
  const parsed = createAndAddStayGuestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid guest.");
  const roomStay = await loadRoomStay(hotelId, parsed.data.room_stay_id, returnTo);
  const supabase = await createClient();
  const { data: guest, error: guestError } = await supabase.from("guests").insert({ hotel_id: hotelId, first_name: parsed.data.first_name, last_name: parsed.data.last_name, phone: parsed.data.phone, email: parsed.data.email, date_of_birth: parsed.data.date_of_birth, nationality: parsed.data.nationality }).select("id").single();
  if (guestError) actionError(returnTo, guestError.message);
  if (parsed.data.role === "PRIMARY") await clearPrimary(hotelId, parsed.data.room_stay_id);
  const { data, error } = await (supabase.from("stay_guests" as never) as any).insert({ hotel_id: hotelId, reservation_id: roomStay.reservation_id, room_stay_id: roomStay.id, guest_id: guest.id, role: parsed.data.role, age_at_checkin: parsed.data.age_at_checkin, arrival_date: parsed.data.arrival_date, departure_date: parsed.data.departure_date, folio_window: parsed.data.folio_window, is_payer: parsed.data.is_payer, notes: parsed.data.notes }).select("id").single();
  if (error) actionError(returnTo, error.message);
  if (parsed.data.create_guest_card) await createGuestCardForStayGuest(data.id, returnTo);
  revalidate(roomStay.room_id, roomStay.reservation_id);
}

async function clearPrimary(hotelId: string, roomStayId: string) {
  const supabase = await createClient();
  const { error } = await (supabase.from("stay_guests" as never) as any).update({ role: "ACCOMPANYING" }).eq("hotel_id", hotelId).eq("room_stay_id", roomStayId).eq("role", "PRIMARY").neq("occupant_status", "REMOVED");
  if (error) throw new Error(error.message);
}

export async function setStayGuestPrimary(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/room-rack");
  const hotelId = await currentHotelId(returnTo);
  const parsed = setPrimaryStayGuestSchema.safeParse({ id: formString(formData, "id") });
  if (!parsed.success) actionError(returnTo, "Invalid occupant.");
  const supabase = await createClient();
  const { data: occupant } = await (supabase.from("stay_guests" as never) as any).select("id, room_stay_id, reservation_id, room_stays(room_id)").eq("hotel_id", hotelId).eq("id", parsed.data.id).maybeSingle();
  if (!occupant) actionError(returnTo, "Occupant not found.");
  await clearPrimary(hotelId, occupant.room_stay_id);
  const { error } = await (supabase.from("stay_guests" as never) as any).update({ role: "PRIMARY", is_payer: true }).eq("hotel_id", hotelId).eq("id", occupant.id);
  if (error) actionError(returnTo, error.message);
  revalidate(occupant.room_stays?.room_id, occupant.reservation_id);
}

export async function markStayGuestArrived(formData: FormData) { await setStayGuestStatus(formData, "IN_HOUSE"); }
export async function markStayGuestDeparted(formData: FormData) { await setStayGuestStatus(formData, "DEPARTED"); }
export async function removeStayGuest(formData: FormData) { await setStayGuestStatus(formData, "REMOVED"); }

async function setStayGuestStatus(formData: FormData, status: "IN_HOUSE" | "DEPARTED" | "REMOVED") {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/room-rack");
  const hotelId = await currentHotelId(returnTo);
  const parsed = occupantStatusSchema.safeParse({ id: formString(formData, "id"), occupant_status: status });
  if (!parsed.success) actionError(returnTo, "Invalid occupant status.");
  const supabase = await createClient();
  const { data, error } = await (supabase.from("stay_guests" as never) as any).update({ occupant_status: parsed.data.occupant_status }).eq("hotel_id", hotelId).eq("id", parsed.data.id).select("reservation_id, room_stays(room_id)").maybeSingle();
  if (error) actionError(returnTo, error.message);
  revalidate(data?.room_stays?.room_id, data?.reservation_id);
}

export async function assignStayGuestFolioWindow(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/room-rack");
  const hotelId = await currentHotelId(returnTo);
  const parsed = assignFolioWindowSchema.safeParse({ id: formString(formData, "id"), folio_window: formString(formData, "folio_window") });
  if (!parsed.success) actionError(returnTo, "Invalid folio window.");
  const supabase = await createClient();
  const { data, error } = await (supabase.from("stay_guests" as never) as any).update({ folio_window: parsed.data.folio_window }).eq("hotel_id", hotelId).eq("id", parsed.data.id).select("reservation_id, room_stays(room_id)").maybeSingle();
  if (error) actionError(returnTo, error.message);
  revalidate(data?.room_stays?.room_id, data?.reservation_id);
}

export async function ensureDefaultRoomStayForReservation(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), "/reservations");
  const hotelId = await currentHotelId(returnTo);
  const parsed = stayGuestIdSchema.safeParse({ id: formString(formData, "reservation_id") });
  if (!parsed.success) actionError(returnTo, "Invalid reservation.");
  const supabase = await createClient();
  const { data: reservation, error } = await supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out").eq("hotel_id", hotelId).eq("id", parsed.data.id).maybeSingle();
  if (error) actionError(returnTo, error.message);
  if (!reservation?.room_id) actionError(returnTo, "Assign a room before creating room occupants.");
  const status = reservation.status === "checked_in" ? "in_house" : reservation.status === "checked_out" ? "departed" : reservation.status === "cancelled" ? "cancelled" : reservation.status === "no_show" ? "no_show" : "reserved";
  const { data: roomStay, error: upsertError } = await (supabase.from("room_stays" as never) as any).upsert({ hotel_id: hotelId, reservation_id: reservation.id, room_id: reservation.room_id, check_in: reservation.check_in, check_out: reservation.check_out, status }, { onConflict: "reservation_id,room_id,check_in,check_out" }).select("id").single();
  if (upsertError) actionError(returnTo, upsertError.message);
  await (supabase.from("stay_guests" as never) as any).insert({ hotel_id: hotelId, reservation_id: reservation.id, room_stay_id: roomStay.id, guest_id: reservation.primary_guest_id, role: "PRIMARY", arrival_date: reservation.check_in, departure_date: reservation.check_out, is_payer: true }).select("id").maybeSingle();
  revalidate(reservation.room_id, reservation.id);
}
