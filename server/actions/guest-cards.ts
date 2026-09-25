/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { missingGuestCardFieldsFor } from "@/lib/guest-cards/status";
import { guestCardIdSchema, guestCardUpdateSchema } from "@/lib/validations/guest-cards";
import { actionError, formString } from "@/server/actions/helpers";

async function currentHotelId(errorPath = "/reservations") {
  return (await currentHotelScope(errorPath)).hotelId;
}

async function currentHotelScope(errorPath = "/reservations") {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return { hotelId: hotel.id, country: (hotel as { country?: string | null }).country ?? null };
}

// Columns added by 20260926120000_guest_card_austria.sql. Writes that carry
// them retry without them while the migration is not applied yet.
const AUSTRIAN_CARD_COLUMNS = ["document_issue_date", "document_issued_by"] as const;
function isMissingAustrianColumnError(error: { message?: string } | null | undefined) {
  const message = error?.message ?? "";
  return AUSTRIAN_CARD_COLUMNS.some((column) => message.includes(column)) && /does not exist|schema cache|could not find/i.test(message);
}
function withoutAustrianColumns<T extends Record<string, unknown>>(row: T): T {
  const copy = { ...row };
  for (const column of AUSTRIAN_CARD_COLUMNS) delete copy[column];
  return copy;
}

function revalidateOccupantScreens(roomId?: string | null, _reservationId?: string | null) {
  void _reservationId;
  revalidatePath("/room-rack");
  revalidatePath("/reservations");
  if (roomId) revalidatePath(`/rooms/${roomId}`);
  // revalidatePath matches by pathname only — the query string is ignored, so
  // the "/reservations" revalidation above already refreshes the selected view.
}

export async function createGuestCardForStayGuest(stayGuestId: string, returnTo = "/reservations") {
  const { hotelId, country: hotelCountry } = await currentHotelScope(returnTo);
  const supabase = await createClient();
  const { data: stayGuest, error } = await (supabase.from("stay_guests" as never) as any)
    .select("id, hotel_id, reservation_id, room_stay_id, guest_id, role, age_at_checkin, arrival_date, departure_date, room_stays(room_id), guests(*)")
    .eq("hotel_id", hotelId)
    .eq("id", stayGuestId)
    .maybeSingle();
  if (error) actionError(returnTo, error.message);
  if (!stayGuest) actionError(returnTo, "Stay guest not found.");
  const guest = stayGuest.guests;
  const payload = {
    hotel_id: hotelId,
    reservation_id: stayGuest.reservation_id,
    room_stay_id: stayGuest.room_stay_id,
    stay_guest_id: stayGuest.id,
    guest_profile_id: stayGuest.guest_id,
    legal_first_name: guest?.first_name ?? null,
    legal_last_name: guest?.last_name ?? null,
    birth_date: guest?.date_of_birth ?? null,
    nationality: guest?.nationality ?? null,
    document_type: guest?.document_type ?? null,
    document_number: guest?.document_number ?? null,
    address_line: guest?.address_line ?? null,
    city: guest?.city ?? null,
    zip: guest?.zip ?? null,
    country: guest?.country ?? null,
    arrival_date: stayGuest.arrival_date,
    departure_date: stayGuest.departure_date,
    marketing_consent: Boolean(guest?.marketing_consent),
    document_issue_date: guest?.document_issue_date ?? null,
    document_issued_by: guest?.document_issued_by ?? null,
    missing_required_fields: missingGuestCardFieldsFor(hotelCountry, {
      role: stayGuest.role,
      age_at_checkin: stayGuest.age_at_checkin,
      legal_first_name: guest?.first_name,
      legal_last_name: guest?.last_name,
      birth_date: guest?.date_of_birth,
      nationality: guest?.nationality,
      document_type: guest?.document_type,
      document_number: guest?.document_number,
      document_issue_date: guest?.document_issue_date,
      document_issued_by: guest?.document_issued_by,
      address_line: guest?.address_line,
      city: guest?.city,
      zip: guest?.zip,
      country: guest?.country,
      arrival_date: stayGuest.arrival_date,
      departure_date: stayGuest.departure_date,
    }),
  };
  const cards = supabase.from("guest_cards" as never) as any;
  let { error: insertError } = await cards.upsert(payload, { onConflict: "stay_guest_id" });
  if (isMissingAustrianColumnError(insertError))
    ({ error: insertError } = await (supabase.from("guest_cards" as never) as any).upsert(withoutAustrianColumns(payload), { onConflict: "stay_guest_id" }));
  if (insertError) actionError(returnTo, insertError.message);
  revalidateOccupantScreens(stayGuest.room_stays?.room_id, stayGuest.reservation_id);
}

export async function createGuestCardForStayGuestAction(formData: FormData) {
  const returnTo = formString(formData, "return_to") || "/reservations";
  await createGuestCardForStayGuest(formString(formData, "stay_guest_id"), returnTo);
}

/**
 * Ensure every active occupant of a reservation has a registration card
 * (Meldezettel) — not just the primary guest. The second person and any other
 * accompanying guests get their own card so they are properly registered.
 * Existing cards are left untouched.
 */
export async function createGuestCardsForReservation(
  reservationId: string,
  returnTo = "/reservations",
) {
  const hotelId = await currentHotelId(returnTo);
  const supabase = await createClient();
  const { data: occupants, error } = await (
    supabase.from("stay_guests" as never) as any
  )
    .select("id, guest_cards(id)")
    .eq("hotel_id", hotelId)
    .eq("reservation_id", reservationId)
    .neq("occupant_status", "REMOVED");
  if (error) actionError(returnTo, error.message);
  for (const occupant of occupants ?? []) {
    const hasCard = Array.isArray(occupant.guest_cards)
      ? occupant.guest_cards.length > 0
      : Boolean(occupant.guest_cards);
    if (!hasCard) await createGuestCardForStayGuest(occupant.id, returnTo);
  }
}

export async function createGuestCardsForReservationAction(formData: FormData) {
  const returnTo = formString(formData, "return_to") || "/reservations";
  await createGuestCardsForReservation(
    formString(formData, "reservation_id"),
    returnTo,
  );
}

export async function updateGuestCard(formData: FormData) {
  const { hotelId, country: hotelCountry } = await currentHotelScope();
  const parsed = guestCardUpdateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) actionError("/reservations", parsed.error.issues[0]?.message ?? "Invalid guest card.");
  const supabase = await createClient();
  const { data: card, error: fetchError } = await (supabase.from("guest_cards" as never) as any)
    .select("id, room_stay_id, reservation_id, stay_guest_id, room_stays(room_id), stay_guests(role, age_at_checkin)")
    .eq("hotel_id", hotelId)
    .eq("id", parsed.data.id)
    .maybeSingle();
  if (fetchError) actionError("/reservations", fetchError.message);
  if (!card) actionError("/reservations", "Guest card not found.");
  const stayGuest = Array.isArray(card.stay_guests) ? card.stay_guests[0] : card.stay_guests;
  const missing = missingGuestCardFieldsFor(hotelCountry, { role: stayGuest?.role ?? "ACCOMPANYING", age_at_checkin: stayGuest?.age_at_checkin, ...parsed.data });
  const { id, ...update } = parsed.data;
  const row = { ...update, missing_required_fields: missing, completion_status: missing.length ? "DRAFT" : "COMPLETED", completed_at: missing.length ? null : new Date().toISOString() };
  let { error } = await (supabase.from("guest_cards" as never) as any).update(row).eq("id", id).eq("hotel_id", hotelId);
  if (isMissingAustrianColumnError(error))
    ({ error } = await (supabase.from("guest_cards" as never) as any).update(withoutAustrianColumns(row)).eq("id", id).eq("hotel_id", hotelId));
  if (error) actionError("/reservations", error.message);
  revalidateOccupantScreens(card.room_stays?.room_id, card.reservation_id);
}

export async function completeGuestCard(formData: FormData) {
  const { hotelId, country: hotelCountry } = await currentHotelScope();
  const parsed = guestCardIdSchema.safeParse({ id: formString(formData, "id") });
  if (!parsed.success) actionError("/reservations", "Invalid guest card.");
  const supabase = await createClient();
  const { data: card } = await (supabase.from("guest_cards" as never) as any).select("*, room_stays(room_id), stay_guests(role, age_at_checkin)").eq("hotel_id", hotelId).eq("id", parsed.data.id).maybeSingle();
  if (!card) actionError("/reservations", "Guest card not found.");
  const stayGuest = Array.isArray(card.stay_guests) ? card.stay_guests[0] : card.stay_guests;
  const missing = missingGuestCardFieldsFor(hotelCountry, {
    role: stayGuest?.role ?? "ACCOMPANYING",
    age_at_checkin: stayGuest?.age_at_checkin,
    legal_first_name: card.legal_first_name,
    legal_last_name: card.legal_last_name,
    birth_date: card.birth_date,
    nationality: card.nationality,
    document_type: card.document_type,
    document_number: card.document_number,
    document_issue_date: card.document_issue_date,
    document_issued_by: card.document_issued_by,
    address_line: card.address_line,
    city: card.city,
    zip: card.zip,
    country: card.country,
    arrival_date: card.arrival_date,
    departure_date: card.departure_date,
  });
  if (missing.length) actionError("/reservations", `Guest card is missing: ${missing.join(", ")}.`);
  const { error } = await (supabase.from("guest_cards" as never) as any).update({ completion_status: "COMPLETED", police_status: "READY", missing_required_fields: [], completed_at: new Date().toISOString() }).eq("id", card.id).eq("hotel_id", hotelId);
  if (error) actionError("/reservations", error.message);
  revalidateOccupantScreens(card.room_stays?.room_id, card.reservation_id);
}

export async function verifyGuestCard(formData: FormData) {
  const hotelId = await currentHotelId();
  const parsed = guestCardIdSchema.safeParse({ id: formString(formData, "id") });
  if (!parsed.success) actionError("/reservations", "Invalid guest card.");
  const supabase = await createClient();
  const { data: card, error } = await (supabase.from("guest_cards" as never) as any).update({ completion_status: "VERIFIED", verified_at: new Date().toISOString() }).eq("id", parsed.data.id).eq("hotel_id", hotelId).select("reservation_id, room_stays(room_id)").maybeSingle();
  if (error) actionError("/reservations", error.message);
  revalidateOccupantScreens(card?.room_stays?.room_id, card?.reservation_id);
}
