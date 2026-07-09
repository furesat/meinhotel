/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  createReservationSchema,
  reservationGuestSchema,
  reservationStatusChangeSchema,
  updateReservationSchema,
} from "@/lib/validations/reservations";
import {
  actionError,
  actionErrorLogged,
  describeDbError,
  formString,
  safeRedirectPath,
} from "@/server/actions/helpers";
import {
  createGuestCardForStayGuest,
  createGuestCardsForReservation,
} from "@/server/actions/guest-cards";
import { parseGuestName } from "@/lib/front-office/guest-name";
import {
  collectNewGuestFields,
  readGuestRequirements,
  EMPTY_GUEST_REQUIREMENTS,
  type GuestRequirements,
  type NewGuestFields,
} from "@/lib/front-office/guest-requirements";
import {
  roomStayStatusForReservation,
  shouldHaveDefaultRoomStay,
  stayGuestStatusForReservation,
} from "@/lib/reservations/stay-sync";
import {
  EMPTY_CANCELLATION_POLICY,
  readCancellationPolicy,
  readReservationRequirements,
  readReservationRules,
} from "@/lib/front-office/reservation-defaults";
import {
  findGuestDuplicateError,
  readGuestDuplicateChecks,
  EMPTY_GUEST_DUPLICATE_CHECKS,
  type GuestDuplicateChecks,
} from "@/lib/guests/duplicates";
import type { ReservationStatus } from "@/types/domain";

const path = "/reservations";
const blockingStatuses = ["confirmed", "checked_in"] as const;
const transitions: Record<ReservationStatus, ReservationStatus[]> = {
  inquiry: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "cancelled", "no_show"],
  checked_in: ["checked_out"],
  checked_out: [],
  cancelled: [],
  no_show: [],
};

async function currentHotelId(errorPath = path) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel.id;
}

async function readHotelSettings(hotelId: string): Promise<Record<string, unknown>> {
  const supabase = await createClient();
  const { data } = await supabase.from("hotels").select("settings").eq("id", hotelId).maybeSingle();
  return data?.settings && typeof data.settings === "object" && !Array.isArray(data.settings)
    ? (data.settings as Record<string, unknown>)
    : {};
}

// True when the hotel has at least one active row in a classification table.
// Errors (e.g. migration not applied yet) count as "no definitions" so a
// half-rolled-out schema can never block reservation creation.
async function hasActiveDefinitions(
  table: "markets" | "segments" | "source_codes",
  hotelId: string,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await (supabase.from(table as never) as any)
    .select("id")
    .eq("hotel_id", hotelId)
    .eq("is_active", true)
    .limit(1);
  return !error && Boolean(data?.length);
}

// PostgREST rejects the whole write when the payload names a column the schema
// doesn't have yet (classification migration not applied). Detect that exact
// failure so the write can be retried without the new columns.
function isMissingClassificationColumnError(message: string): boolean {
  return (
    /\b(?:market_id|segment_id|source_id)\b/i.test(message) &&
    /(?:does not exist|schema cache|could not find)/i.test(message)
  );
}

// Same guard for the cancellation columns (202607040002 not applied yet).
function isMissingCancellationColumnError(message: string): boolean {
  return (
    /\b(?:cancellation_reason_id|cancellation_note|cancelled_at)\b/i.test(message) &&
    /(?:does not exist|schema cache|could not find)/i.test(message)
  );
}

// True when the hotel has at least one active cancellation-typed reason to
// pick from — a switched-on "reason required" with an empty reason list must
// not make cancelling impossible.
async function hasActiveCancellationReasons(hotelId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await (supabase.from("reasons" as never) as any)
    .select("id")
    .eq("hotel_id", hotelId)
    .eq("is_active", true)
    .in("reason_type", ["cancellation", "no_show", "other"])
    .limit(1);
  return !error && Boolean(data?.length);
}

function stripClassificationColumns<T extends Record<string, unknown>>(data: T) {
  const { market_id: _m, segment_id: _s, source_id: _c, ...rest } = data as Record<string, unknown>;
  void _m;
  void _s;
  void _c;
  return rest;
}

// True when the guest already holds an open (inquiry/confirmed/checked-in)
// reservation overlapping the given date range — used by resCatchDuplicate.
async function guestHasOverlappingReservation({
  hotelId,
  guestId,
  checkIn,
  checkOut,
  ignoreReservationId,
}: {
  hotelId: string;
  guestId: string;
  checkIn: string;
  checkOut: string;
  ignoreReservationId?: string;
}): Promise<boolean> {
  const supabase = await createClient();
  let query = supabase
    .from("reservations")
    .select("id")
    .eq("hotel_id", hotelId)
    .eq("primary_guest_id", guestId)
    .in("status", ["inquiry", "confirmed", "checked_in"])
    .lt("check_in", checkOut)
    .gt("check_out", checkIn)
    .limit(1);
  if (ignoreReservationId) query = query.neq("id", ignoreReservationId);
  const { data, error } = await query;
  return !error && Boolean(data?.length);
}

function values(formData: FormData) {
  return {
    id: formString(formData, "id"),
    room_id: formString(formData, "room_id"),
    primary_guest_id: formString(formData, "primary_guest_id"),
    status: formString(formData, "status"),
    check_in: formString(formData, "check_in"),
    check_out: formString(formData, "check_out"),
    adults: formString(formData, "adults") || "1",
    children: formString(formData, "children") || "0",
    notes: formString(formData, "notes"),
    board_type_id: formString(formData, "board_type_id"),
    rate_type_id: formString(formData, "rate_type_id"),
    agency_id: formString(formData, "agency_id"),
    market_id: formString(formData, "market_id"),
    segment_id: formString(formData, "segment_id"),
    source_id: formString(formData, "source_id"),
    reservation_type: formString(formData, "reservation_type") || "overnight",
  };
}

function updateValues(formData: FormData) {
  return {
    id: formString(formData, "id"),
    room_id: formString(formData, "room_id"),
    primary_guest_id: formString(formData, "primary_guest_id"),
    check_in: formString(formData, "check_in"),
    check_out: formString(formData, "check_out"),
    adults: formString(formData, "adults") || "1",
    children: formString(formData, "children") || "0",
    notes: formString(formData, "notes"),
    board_type_id: formString(formData, "board_type_id"),
    rate_type_id: formString(formData, "rate_type_id"),
    agency_id: formString(formData, "agency_id"),
    market_id: formString(formData, "market_id"),
    segment_id: formString(formData, "segment_id"),
    source_id: formString(formData, "source_id"),
    reservation_type: formString(formData, "reservation_type") || "overnight",
  };
}

function revalidateFrontOffice() {
  revalidatePath(path);
  revalidatePath("/reception");
  revalidatePath("/dashboard");
  revalidatePath("/room-rack");
  revalidatePath("/guests");
  revalidatePath("/housekeeping");
}

function reservationDbError(message: string, errorPath = path): never {
  if (
    /reservations_no_double_booking|exclusion|conflicting key value/i.test(
      message,
    )
  ) {
    actionError(errorPath, "Room is not available for these dates.");
  }
  actionError(errorPath, message);
}

async function ensureAvailable(
  input: {
    hotelId: string;
    roomId: string;
    checkIn: string;
    checkOut: string;
    reservationId?: string;
  },
  errorPath = path,
) {
  const supabase = await createClient();
  const { data: room, error: roomError } = await supabase
    .from("rooms")
    .select("id, housekeeping_status, is_active")
    .eq("id", input.roomId)
    .eq("hotel_id", input.hotelId)
    .maybeSingle();
  if (roomError) await actionErrorLogged(errorPath, roomError.message, "Reservation availability room lookup");
  if (!room) {
    await actionErrorLogged(errorPath, "Select a valid room for this hotel.", "Reservation availability room lookup");
    throw new Error("Select a valid room for this hotel.");
  }
  if (room.is_active === false)
    await actionErrorLogged(errorPath, "Room is inactive and cannot be booked.", "Reservation availability inactive room");
  const { data: hotelSettings } = await supabase
    .from("hotels")
    .select("settings")
    .eq("id", input.hotelId)
    .maybeSingle();
  const settings =
    hotelSettings?.settings &&
    typeof hotelSettings.settings === "object" &&
    !Array.isArray(hotelSettings.settings)
      ? (hotelSettings.settings as Record<string, unknown>)
      : {};
  if (room.housekeeping_status === "out_of_order")
    await actionErrorLogged(errorPath, "Room is marked out of order and cannot be booked.", "Reservation availability out of order");
  if (
    settings.require_inspection_before_sellable === true &&
    room.housekeeping_status !== "inspected"
  )
    await actionErrorLogged(errorPath, "Room must be inspected before it can be sold.", "Reservation availability inspection required");

  let query = supabase
    .from("reservations")
    .select("id")
    .eq("hotel_id", input.hotelId)
    .eq("room_id", input.roomId)
    .in("status", [...blockingStatuses])
    .lt("check_in", input.checkOut)
    .gt("check_out", input.checkIn)
    .limit(1);
  if (input.reservationId) query = query.neq("id", input.reservationId);
  const { data, error } = await query;
  if (error) await actionErrorLogged(errorPath, error.message, "Reservation availability overlap lookup");
  if (data?.length)
    await actionErrorLogged(errorPath, "Room is not available for these dates.", "Reservation availability overlap");
}

async function ensureDefaultRoomStay(input: {
  hotelId: string;
  reservationId: string;
  roomId: string | null;
  primaryGuestId: string;
  checkIn: string;
  checkOut: string;
  status: string;
}) {
  if (!shouldHaveDefaultRoomStay(input.roomId)) return;
  const supabase = await createClient();
  const roomStayStatus = roomStayStatusForReservation(input.status);
  const { data: existingStay } = await (
    supabase.from("room_stays" as never) as any
  )
    .select("id")
    .eq("hotel_id", input.hotelId)
    .eq("reservation_id", input.reservationId)
    .order("sort_order")
    .limit(1)
    .maybeSingle();
  const stayPayload = {
    hotel_id: input.hotelId,
    reservation_id: input.reservationId,
    room_id: input.roomId,
    check_in: input.checkIn,
    check_out: input.checkOut,
    status: roomStayStatus,
  };
  const { data: roomStay, error } = existingStay?.id
    ? await (supabase.from("room_stays" as never) as any)
        .update(stayPayload)
        .eq("id", existingStay.id)
        .eq("hotel_id", input.hotelId)
        .select("id")
        .single()
    : await (supabase.from("room_stays" as never) as any)
        .insert(stayPayload)
        .select("id")
        .single();
  if (error) throw new Error(error.message);
  const occupantStatus = stayGuestStatusForReservation(input.status);
  const { data: existingGuest } = await (
    supabase.from("stay_guests" as never) as any
  )
    .select("id")
    .eq("room_stay_id", roomStay.id)
    .eq("guest_id", input.primaryGuestId)
    .neq("occupant_status", "REMOVED")
    .maybeSingle();
  if (existingGuest?.id) {
    await (supabase.from("stay_guests" as never) as any)
      .update({
        role: "PRIMARY",
        occupant_status: occupantStatus,
        arrival_date: input.checkIn,
        departure_date: input.checkOut,
        folio_window: "main",
        is_payer: true,
      })
      .eq("id", existingGuest.id);
  } else {
    await (supabase.from("stay_guests" as never) as any).insert({
      hotel_id: input.hotelId,
      reservation_id: input.reservationId,
      room_stay_id: roomStay.id,
      guest_id: input.primaryGuestId,
      role: "PRIMARY",
      occupant_status: occupantStatus,
      arrival_date: input.checkIn,
      departure_date: input.checkOut,
      folio_window: "main",
      is_payer: true,
    });
  }
}

async function syncLegacyAdditionalGuestsToStayGuests(input: {
  hotelId: string;
  reservationId: string;
}) {
  const supabase = await createClient();
  const { data: roomStay } = await (supabase.from("room_stays" as never) as any)
    .select("id, check_in, check_out, status")
    .eq("hotel_id", input.hotelId)
    .eq("reservation_id", input.reservationId)
    .order("sort_order")
    .limit(1)
    .maybeSingle();
  if (!roomStay?.id) return;
  const { data: legacyGuests, error } = await supabase
    .from("reservation_guests")
    .select("guest_id")
    .eq("hotel_id", input.hotelId)
    .eq("reservation_id", input.reservationId);
  if (error) throw new Error(error.message);
  const occupantStatus =
    roomStay.status === "in_house"
      ? "IN_HOUSE"
      : roomStay.status === "departed"
        ? "DEPARTED"
        : roomStay.status === "no_show"
          ? "NO_SHOW"
          : "EXPECTED";
  for (const legacy of legacyGuests ?? []) {
    const { data: existing } = await (
      supabase.from("stay_guests" as never) as any
    )
      .select("id")
      .eq("room_stay_id", roomStay.id)
      .eq("guest_id", legacy.guest_id)
      .neq("occupant_status", "REMOVED")
      .maybeSingle();
    if (!existing?.id) {
      const { error: insertError } = await (
        supabase.from("stay_guests" as never) as any
      ).insert({
        hotel_id: input.hotelId,
        reservation_id: input.reservationId,
        room_stay_id: roomStay.id,
        guest_id: legacy.guest_id,
        role: "ACCOMPANYING",
        occupant_status: occupantStatus,
        arrival_date: roomStay.check_in,
        departure_date: roomStay.check_out,
        folio_window: "main",
      });
      if (insertError) throw new Error(insertError.message);
    }
  }
}

async function createPrimaryGuestCardIfMissing(input: {
  hotelId: string;
  reservationId: string;
}) {
  const supabase = await createClient();
  const { data: primary } = await (supabase.from("stay_guests" as never) as any)
    .select("id, guest_cards(id)")
    .eq("hotel_id", input.hotelId)
    .eq("reservation_id", input.reservationId)
    .eq("role", "PRIMARY")
    .neq("occupant_status", "REMOVED")
    .limit(2);
  if ((primary ?? []).length !== 1)
    throw new Error("Check-in requires exactly one primary room occupant.");
  const card = primary[0]?.guest_cards?.[0];
  if (!card?.id) await createGuestCardForStayGuest(primary[0].id, path);
}

async function setStayStateForReservation(input: {
  hotelId: string;
  reservationId: string;
  reservationStatus: string;
}) {
  const supabase = await createClient();
  const roomStayStatus = roomStayStatusForReservation(input.reservationStatus);
  const occupantStatus = stayGuestStatusForReservation(input.reservationStatus);
  const { error: stayError } = await (
    supabase.from("room_stays" as never) as any
  )
    .update({ status: roomStayStatus })
    .eq("hotel_id", input.hotelId)
    .eq("reservation_id", input.reservationId);
  if (stayError) throw new Error(stayError.message);
  const { error: guestError } = await (
    supabase.from("stay_guests" as never) as any
  )
    .update({ occupant_status: occupantStatus })
    .eq("hotel_id", input.hotelId)
    .eq("reservation_id", input.reservationId)
    .neq("occupant_status", "REMOVED");
  if (guestError) throw new Error(guestError.message);
}

async function ensureGuestInHotel(
  hotelId: string,
  guestId: string,
  errorPath = path,
) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("guests")
    .select("id")
    .eq("id", guestId)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (error) actionError(errorPath, error.message);
  if (!data) actionError(errorPath, "Select a valid guest for this hotel.");
}

async function findOrCreateGuest(
  hotelId: string,
  firstName: string,
  lastName: string,
  fields: NewGuestFields,
  errorPath = path,
  dupChecks: GuestDuplicateChecks = EMPTY_GUEST_DUPLICATE_CHECKS,
): Promise<string> {
  const first = firstName.trim();
  const last = lastName.trim();
  if (!first && !last)
    actionError(errorPath, "Enter a guest name or pick an existing guest.");
  const supabase = await createClient();
  // Match exactly what we would insert below ("Guest" / "" fallbacks) so a
  // last-name-only entry never silently attaches to an unrelated guest who
  // happens to share that surname.
  const { data: existing } = await supabase
    .from("guests")
    .select("id")
    .eq("hotel_id", hotelId)
    .ilike("first_name", first || "Guest")
    .ilike("last_name", last || "")
    .limit(1)
    .maybeSingle();
  if (existing?.id) return existing.id as string;
  // Duplicate control (Settings → Guest): block a second guest with the same
  // phone / e-mail / ID number before inserting.
  const dupError = await findGuestDuplicateError(supabase, hotelId, dupChecks, {
    email: fields.email,
    phone: fields.phone,
    documentNumber: fields.document_number,
  });
  if (dupError) actionError(errorPath, dupError);
  const guestRow: Record<string, unknown> = { hotel_id: hotelId, first_name: first || "Guest", last_name: last };
  for (const [key, value] of Object.entries(fields)) if (value != null) guestRow[key] = value;
  const { data, error } = await (supabase.from("guests") as any)
    .insert(guestRow)
    .select("id")
    .single();
  if (error) actionError(errorPath, error.message);
  return data.id as string;
}

/**
 * A reservation can be opened from anywhere with only a name. Prefer an
 * explicitly chosen guest id; otherwise resolve (find-or-create) a guest from a
 * typed "Ad Soyad" / first+last name so the booking never blocks on a room or a
 * pre-existing guest record.
 */
async function resolvePrimaryGuestId(
  hotelId: string,
  formData: FormData,
  req: GuestRequirements = EMPTY_GUEST_REQUIREMENTS,
  errorPath = path,
  dupChecks: GuestDuplicateChecks = EMPTY_GUEST_DUPLICATE_CHECKS,
): Promise<string> {
  const explicit = formString(formData, "primary_guest_id");
  if (explicit) return explicit;
  // A new guest is being typed in — enforce the hotel's required guest fields
  // (Settings → Reservation → Guest) and capture them onto the new guest.
  const collected = collectNewGuestFields((key) => formString(formData, key), req);
  if ("error" in collected) actionError(errorPath, collected.error);
  const parsed = parseGuestName(formString(formData, "guest_full_name"));
  const first = formString(formData, "guest_first_name") || parsed.firstName;
  const last = formString(formData, "guest_last_name") || parsed.lastName;
  return findOrCreateGuest(hotelId, first, last, collected.fields, errorPath, dupChecks);
}

/**
 * Remove the room-stay rows (and, via ON DELETE CASCADE, their stay_guests and
 * guest_cards) for a reservation when its room is cleared back to "floating".
 * room_stays.room_id is NOT NULL, so the stay cannot simply be detached — it
 * must be deleted, otherwise the room keeps showing as occupied in the rack and
 * housekeeping views. Occupants are rebuilt from reservation_guests when a room
 * is assigned again.
 */
async function clearRoomStaysForReservation(
  hotelId: string,
  reservationId: string,
) {
  const supabase = await createClient();
  const { error } = await (supabase.from("room_stays" as never) as any)
    .delete()
    .eq("hotel_id", hotelId)
    .eq("reservation_id", reservationId);
  if (error) throw new Error(error.message);
}

export async function createReservation(formData: FormData) {
  const origin = safeRedirectPath(formString(formData, "redirect_to"), path);
  const hotelId = await currentHotelId(origin);
  const rawValues = values(formData);
  const settings = await readHotelSettings(hotelId);
  rawValues.primary_guest_id = await resolvePrimaryGuestId(
    hotelId,
    formData,
    readGuestRequirements(settings),
    origin,
    readGuestDuplicateChecks(settings),
  );
  if (!rawValues.status) {
    rawValues.status =
      settings.default_reservation_status === "inquiry"
        ? "inquiry"
        : "confirmed";
  }
  const parsed = createReservationSchema.safeParse(rawValues);
  if (!parsed.success) {
    await actionErrorLogged(
      origin,
      parsed.error.issues[0]?.message ?? "Invalid reservation data.",
      "Create reservation validation",
    );
    throw new Error("Invalid reservation data.");
  }
  const parsedReservation = parsed.data;
  // Enforce the hotel's "required on reservation" classification settings
  // (Settings → Reservation → Required: market / segment / source). A missing
  // value only blocks when the hotel actually has active definitions to pick
  // from — otherwise a switched-on requirement with an empty definition list
  // would make creating any reservation impossible.
  const requirements = readReservationRequirements(settings);
  if (requirements.market && !parsedReservation.market_id && (await hasActiveDefinitions("markets", hotelId)))
    await actionErrorLogged(origin, "Market is required for a reservation.", "Create reservation requirement");
  if (requirements.segment && !parsedReservation.segment_id && (await hasActiveDefinitions("segments", hotelId)))
    await actionErrorLogged(origin, "Segment is required for a reservation.", "Create reservation requirement");
  if (requirements.source && !parsedReservation.source_id && (await hasActiveDefinitions("source_codes", hotelId)))
    await actionErrorLogged(origin, "Source is required for a reservation.", "Create reservation requirement");
  await ensureGuestInHotel(hotelId, parsedReservation.primary_guest_id, origin);
  // Duplicate catch (Settings → Reservation → Other rules → resCatchDuplicate):
  // the same guest cannot hold two open reservations on overlapping dates.
  if (readReservationRules(settings).catchDuplicate) {
    const duplicate = await guestHasOverlappingReservation({
      hotelId,
      guestId: parsedReservation.primary_guest_id,
      checkIn: parsedReservation.check_in,
      checkOut: parsedReservation.check_out,
    });
    if (duplicate)
      await actionErrorLogged(
        origin,
        "This guest already has a reservation in this date range (duplicate catch is on in the hotel settings).",
        "Create reservation duplicate catch",
      );
  }
  // A room is optional at creation — an unassigned ("floating") reservation can
  // be confirmed now and given a room later from anywhere. Availability is only
  // enforced once a room is actually attached.
  if (
    parsedReservation.room_id &&
    blockingStatuses.includes(
      parsedReservation.status as (typeof blockingStatuses)[number],
    )
  ) {
    await ensureAvailable(
      {
        hotelId,
        roomId: parsedReservation.room_id,
        checkIn: parsedReservation.check_in,
        checkOut: parsedReservation.check_out,
      },
      origin,
    );
  }
  const supabase = await createClient();
  let { data: createdReservation, error } = await (
    supabase.from("reservations") as any
  )
    .insert({ ...parsed.data, hotel_id: hotelId })
    .select("id, room_id, primary_guest_id, check_in, check_out, status")
    .single();
  if (error && isMissingClassificationColumnError(error.message)) {
    // The classification migration hasn't been applied yet — retry without the
    // new columns instead of hard-failing every reservation.
    ({ data: createdReservation, error } = await (
      supabase.from("reservations") as any
    )
      .insert({ ...stripClassificationColumns(parsed.data), hotel_id: hotelId })
      .select("id, room_id, primary_guest_id, check_in, check_out, status")
      .single());
  }
  if (error) reservationDbError(error.message, origin);
  try {
    await ensureDefaultRoomStay({
      hotelId,
      reservationId: createdReservation.id,
      roomId: createdReservation.room_id,
      primaryGuestId: createdReservation.primary_guest_id,
      checkIn: createdReservation.check_in,
      checkOut: createdReservation.check_out,
      status: createdReservation.status,
    });
    await syncLegacyAdditionalGuestsToStayGuests({
      hotelId,
      reservationId: createdReservation.id,
    });
  } catch (roomStayError) {
    reservationDbError(
      roomStayError instanceof Error
        ? roomStayError.message
        : "Could not create room stay.",
      origin,
    );
  }
  revalidateFrontOffice();
  redirect(origin);
}

export async function updateReservation(formData: FormData) {
  const hotelId = await currentHotelId();
  const rawUpdate = updateValues(formData);
  rawUpdate.primary_guest_id = await resolvePrimaryGuestId(hotelId, formData);
  const parsed = updateReservationSchema.safeParse(rawUpdate);
  if (!parsed.success) {
    await actionErrorLogged(
      path,
      parsed.error.issues[0]?.message ?? "Invalid reservation data.",
      "Update reservation validation",
    );
    throw new Error("Invalid reservation data.");
  }
  const parsedUpdate = parsed.data;
  await ensureGuestInHotel(hotelId, parsedUpdate.primary_guest_id);
  const supabase = await createClient();
  const { data: reservation, error: fetchError } = await supabase
    .from("reservations")
    .select("id, status")
    .eq("id", parsed.data.id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (fetchError) actionError(path, fetchError.message);
  if (!reservation) actionError(path, "Reservation not found.");
  // Editing is always allowed, including clearing the room (back to floating).
  // Availability is only checked when a room is attached and the reservation
  // actually blocks inventory.
  if (
    parsedUpdate.room_id &&
    blockingStatuses.includes(
      reservation.status as (typeof blockingStatuses)[number],
    )
  ) {
    await ensureAvailable({
      hotelId,
      roomId: parsedUpdate.room_id,
      checkIn: parsedUpdate.check_in,
      checkOut: parsedUpdate.check_out,
      reservationId: parsedUpdate.id,
    });
  }
  const { id, ...data } = parsedUpdate;
  let { data: updatedReservation, error } = await (
    supabase.from("reservations") as any
  )
    .update(data)
    .eq("id", id)
    .eq("hotel_id", hotelId)
    .select("id, room_id, primary_guest_id, check_in, check_out, status")
    .single();
  if (error && isMissingClassificationColumnError(error.message)) {
    ({ data: updatedReservation, error } = await (
      supabase.from("reservations") as any
    )
      .update(stripClassificationColumns(data))
      .eq("id", id)
      .eq("hotel_id", hotelId)
      .select("id, room_id, primary_guest_id, check_in, check_out, status")
      .single());
  }
  if (error) reservationDbError(error.message);
  try {
    if (updatedReservation.room_id) {
      await ensureDefaultRoomStay({
        hotelId,
        reservationId: updatedReservation.id,
        roomId: updatedReservation.room_id,
        primaryGuestId: updatedReservation.primary_guest_id,
        checkIn: updatedReservation.check_in,
        checkOut: updatedReservation.check_out,
        status: updatedReservation.status,
      });
      await syncLegacyAdditionalGuestsToStayGuests({
        hotelId,
        reservationId: updatedReservation.id,
      });
    } else {
      // Room cleared → drop the now-orphaned room stay / occupants.
      await clearRoomStaysForReservation(hotelId, updatedReservation.id);
    }
  } catch (roomStayError) {
    reservationDbError(
      roomStayError instanceof Error
        ? roomStayError.message
        : "Could not update room stay.",
    );
  }
  revalidateFrontOffice();
  redirect(path);
}

export async function deleteReservation(formData: FormData) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const parsed = updateReservationSchema.pick({ id: true }).safeParse({ id });
  if (!parsed.success) actionError(path, "Invalid reservation id.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("reservations")
    .delete()
    .eq("id", id)
    .eq("hotel_id", hotelId);
  if (error)
    actionError(
      path,
      describeDbError(error, "Could not delete this reservation."),
    );
  revalidateFrontOffice();
}

export async function changeReservationStatus(formData: FormData) {
  const hotelId = await currentHotelId();
  const parsed = reservationStatusChangeSchema.safeParse({
    id: formString(formData, "id"),
    status: formString(formData, "status"),
  });
  if (!parsed.success) actionError(path, "Invalid status change.");
  const supabase = await createClient();
  const { data: reservation, error } = await supabase
    .from("reservations")
    .select("*")
    .eq("id", parsed.data.id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (error) actionError(path, error.message);
  if (!reservation) actionError(path, "Reservation not found.");
  const currentStatus = reservation.status as ReservationStatus;
  if (!transitions[currentStatus].includes(parsed.data.status))
    actionError(path, "This status change is not allowed.");
  if (
    blockingStatuses.includes(
      parsed.data.status as (typeof blockingStatuses)[number],
    )
  ) {
    if (!reservation.room_id)
      actionError(
        path,
        "Assign a room before check-in. Open Available Rooms and select a room.",
      );
    await ensureAvailable({
      hotelId,
      roomId: reservation.room_id,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      reservationId: reservation.id,
    });
  }
  // Cancellation reason (Settings → Definitions → Reasons + the
  // resDefaultCancelReasonRequired toggle). Captured for no-shows too.
  const isCancellation =
    parsed.data.status === "cancelled" || parsed.data.status === "no_show";
  let cancellationFields: Record<string, unknown> = {};
  let cancellationPolicy = EMPTY_CANCELLATION_POLICY;
  if (isCancellation) {
    cancellationPolicy = readCancellationPolicy(await readHotelSettings(hotelId));
    const reasonId = formString(formData, "cancel_reason_id");
    const note = formString(formData, "cancel_note").trim();
    if (reasonId) {
      const { data: reason } = await (supabase.from("reasons" as never) as any)
        .select("id")
        .eq("hotel_id", hotelId)
        .eq("id", reasonId)
        .maybeSingle();
      if (!reason) actionError(path, "Select a valid cancellation reason.");
    } else if (
      parsed.data.status === "cancelled" &&
      cancellationPolicy.reasonRequired &&
      (await hasActiveCancellationReasons(hotelId))
    ) {
      actionError(
        path,
        "A cancellation reason is required (hotel settings). Open the reservation and cancel it with a reason.",
      );
    }
    cancellationFields = {
      cancellation_reason_id: reasonId || null,
      cancellation_note: note || null,
      cancelled_at: new Date().toISOString(),
    };
  }
  const timestamp =
    parsed.data.status === "checked_in"
      ? { checked_in_at: new Date().toISOString() }
      : parsed.data.status === "checked_out"
        ? { checked_out_at: new Date().toISOString() }
        : {};
  let { error: updateError } = await (supabase.from("reservations") as any)
    .update({ status: parsed.data.status, ...timestamp, ...cancellationFields })
    .eq("id", reservation.id)
    .eq("hotel_id", hotelId);
  if (updateError && isMissingCancellationColumnError(updateError.message)) {
    // Cancellation migration not applied yet — the status change must still work.
    ({ error: updateError } = await (supabase.from("reservations") as any)
      .update({ status: parsed.data.status, ...timestamp })
      .eq("id", reservation.id)
      .eq("hotel_id", hotelId));
  }
  if (updateError) reservationDbError(updateError.message);
  // Housekeeping status of the freed room (resRoomStatusAfterCancel).
  if (
    parsed.data.status === "cancelled" &&
    reservation.room_id &&
    cancellationPolicy.roomStatusAfterCancel !== "keep"
  ) {
    await supabase
      .from("rooms")
      .update({ housekeeping_status: cancellationPolicy.roomStatusAfterCancel })
      .eq("id", reservation.room_id)
      .eq("hotel_id", hotelId);
  }
  try {
    await ensureDefaultRoomStay({
      hotelId,
      reservationId: reservation.id,
      roomId: reservation.room_id,
      primaryGuestId: reservation.primary_guest_id,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      status: parsed.data.status,
    });
    await syncLegacyAdditionalGuestsToStayGuests({
      hotelId,
      reservationId: reservation.id,
    });
    if (parsed.data.status === "checked_in") {
      await createPrimaryGuestCardIfMissing({
        hotelId,
        reservationId: reservation.id,
      });
      // Register the second person and every other occupant too (Meldezettel).
      await createGuestCardsForReservation(reservation.id, path);
    }
    await setStayStateForReservation({
      hotelId,
      reservationId: reservation.id,
      reservationStatus: parsed.data.status,
    });
  } catch (roomStayError) {
    reservationDbError(
      roomStayError instanceof Error
        ? roomStayError.message
        : "Could not update room stay status.",
    );
  }
  if (parsed.data.status === "checked_out") {
    const { data: hotelSettings } = await supabase
      .from("hotels")
      .select("settings")
      .eq("id", hotelId)
      .maybeSingle();
    const settings =
      hotelSettings?.settings &&
      typeof hotelSettings.settings === "object" &&
      !Array.isArray(hotelSettings.settings)
        ? (hotelSettings.settings as Record<string, unknown>)
        : {};
    if (settings.auto_dirty_on_checkout !== false) {
      if (!reservation.room_id)
        actionError(path, "Cannot mark an unassigned room dirty.");
      const { error: roomError } = await supabase
        .from("rooms")
        .update({ housekeeping_status: "dirty" })
        .eq("id", reservation.room_id)
        .eq("hotel_id", hotelId);
      if (roomError) actionError(path, roomError.message);
    }
  }
  revalidateFrontOffice();
}

export async function addReservationGuest(formData: FormData) {
  const hotelId = await currentHotelId();
  const parsed = reservationGuestSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    guest_id: formString(formData, "guest_id"),
  });
  if (!parsed.success) actionError(path, "Invalid reservation guest.");
  await ensureGuestInHotel(hotelId, parsed.data.guest_id);
  const supabase = await createClient();
  const { data: reservation, error: reservationError } = await supabase
    .from("reservations")
    .select("id, primary_guest_id")
    .eq("id", parsed.data.reservation_id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (reservationError) actionError(path, reservationError.message);
  if (!reservation) actionError(path, "Reservation not found.");
  if (reservation.primary_guest_id === parsed.data.guest_id)
    actionError(path, "Primary guest cannot be added as an additional guest.");
  const { error } = await supabase
    .from("reservation_guests")
    .insert({ ...parsed.data, hotel_id: hotelId });
  if (error) actionError(path, error.message);
  try {
    await syncLegacyAdditionalGuestsToStayGuests({
      hotelId,
      reservationId: parsed.data.reservation_id,
    });
  } catch (syncError) {
    actionError(
      path,
      syncError instanceof Error
        ? syncError.message
        : "Could not sync room occupant.",
    );
  }
  revalidateFrontOffice();
}

export async function removeReservationGuest(formData: FormData) {
  const hotelId = await currentHotelId();
  const parsed = reservationGuestSchema.safeParse({
    reservation_id: formString(formData, "reservation_id"),
    guest_id: formString(formData, "guest_id"),
  });
  if (!parsed.success) actionError(path, "Invalid reservation guest.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("reservation_guests")
    .delete()
    .eq("reservation_id", parsed.data.reservation_id)
    .eq("guest_id", parsed.data.guest_id)
    .eq("hotel_id", hotelId);
  if (error) actionError(path, error.message);
  revalidateFrontOffice();
}

export async function assignReservationRoom(formData: FormData) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const roomId = formString(formData, "room_id");
  const returnTo = safeRedirectPath(formString(formData, "return_to"), path);
  const parsed = updateReservationSchema
    .pick({ id: true, room_id: true })
    .safeParse({ id, room_id: roomId });
  if (!parsed.success || !parsed.data.room_id)
    actionError(returnTo, "Select an available room.");
  const supabase = await createClient();
  const { data: reservation, error } = await supabase
    .from("reservations")
    .select("id, check_in, check_out, status")
    .eq("id", id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (error) actionError(returnTo, error.message);
  if (!reservation) actionError(returnTo, "Reservation not found.");
  await ensureAvailable(
    {
      hotelId,
      roomId: parsed.data.room_id,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      reservationId: reservation.id,
    },
    returnTo,
  );
  const { data: updatedReservation, error: updateError } = await supabase
    .from("reservations")
    .update({ room_id: parsed.data.room_id })
    .eq("id", id)
    .eq("hotel_id", hotelId)
    .select("id, room_id, primary_guest_id, check_in, check_out, status")
    .single();
  if (updateError) reservationDbError(updateError.message, returnTo);
  try {
    await ensureDefaultRoomStay({
      hotelId,
      reservationId: updatedReservation.id,
      roomId: updatedReservation.room_id,
      primaryGuestId: updatedReservation.primary_guest_id,
      checkIn: updatedReservation.check_in,
      checkOut: updatedReservation.check_out,
      status: updatedReservation.status,
    });
  } catch (roomStayError) {
    reservationDbError(
      roomStayError instanceof Error
        ? roomStayError.message
        : "Could not create room stay.",
      returnTo,
    );
  }
  revalidateFrontOffice();
  redirect(returnTo);
}

export async function assignRoomAuto(formData: FormData) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const supabase = await createClient();
  const { data: reservation, error: fetchError } = await supabase
    .from("reservations")
    .select("id, room_id, primary_guest_id, check_in, check_out, status")
    .eq("id", id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (fetchError) actionError(path, fetchError.message);
  if (!reservation) actionError(path, "Reservation not found.");
  const { data: rooms, error: roomsError } = await (
    supabase.from("rooms") as any
  )
    .select("id, housekeeping_status")
    .eq("hotel_id", hotelId)
    .neq("housekeeping_status", "out_of_order")
    .order("number");
  if (roomsError) actionError(path, roomsError.message);
  const { data: blocked } = await supabase
    .from("reservations")
    .select("room_id")
    .eq("hotel_id", hotelId)
    .in("status", [...blockingStatuses])
    .lt("check_in", reservation.check_out)
    .gt("check_out", reservation.check_in)
    .neq("id", id);
  const blockedRoomIds = new Set(
    (blocked ?? [])
      .map((r: { room_id: string | null }) => r.room_id)
      .filter(Boolean),
  );
  const available = (rooms ?? []).find(
    (r: { id: string }) => !blockedRoomIds.has(r.id),
  );
  if (!available) actionError(path, "No available rooms for these dates.");
  const { error: updateError } = await supabase
    .from("reservations")
    .update({ room_id: available.id })
    .eq("id", id)
    .eq("hotel_id", hotelId);
  if (updateError) actionError(path, updateError.message);
  try {
    await ensureDefaultRoomStay({
      hotelId,
      reservationId: reservation.id,
      roomId: available.id,
      primaryGuestId: (reservation as any).primary_guest_id,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      status: reservation.status,
    });
    await syncLegacyAdditionalGuestsToStayGuests({
      hotelId,
      reservationId: reservation.id,
    });
  } catch (roomStayError) {
    reservationDbError(
      roomStayError instanceof Error
        ? roomStayError.message
        : "Could not create room stay.",
    );
  }
  revalidateFrontOffice();
}

export async function clearRoomAssignment(formData: FormData) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const supabase = await createClient();
  const { data: reservation, error: fetchError } = await supabase
    .from("reservations")
    .select("id, status")
    .eq("id", id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (fetchError) actionError(path, fetchError.message);
  if (!reservation) actionError(path, "Reservation not found.");
  if (
    reservation.status === "checked_in" ||
    reservation.status === "checked_out"
  ) {
    actionError(path, "Cannot remove room from an active or departed stay.");
  }
  const { error: updateError } = await supabase
    .from("reservations")
    .update({ room_id: null })
    .eq("id", id)
    .eq("hotel_id", hotelId);
  if (updateError) actionError(path, updateError.message);
  // Drop the orphaned room stay / occupants so the room frees up everywhere.
  try {
    await clearRoomStaysForReservation(hotelId, id);
  } catch (stayError) {
    actionError(
      path,
      stayError instanceof Error
        ? stayError.message
        : "Could not clear room stay.",
    );
  }
  revalidateFrontOffice();
}

export async function moveReservationDates(formData: FormData) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const check_in = formString(formData, "check_in");
  const check_out = formString(formData, "check_out");
  if (!check_in || !check_out)
    actionError(path, "Check-in and check-out dates are required.");
  if (check_in >= check_out)
    actionError(path, "Check-out must be after check-in.");
  const supabase = await createClient();
  const { data: reservation, error: fetchError } = await supabase
    .from("reservations")
    .select("id, room_id, primary_guest_id, status")
    .eq("id", id)
    .eq("hotel_id", hotelId)
    .maybeSingle();
  if (fetchError) actionError(path, fetchError.message);
  if (!reservation) actionError(path, "Reservation not found.");
  if (
    blockingStatuses.includes(
      reservation.status as (typeof blockingStatuses)[number],
    ) &&
    reservation.room_id
  ) {
    await ensureAvailable({
      hotelId,
      roomId: reservation.room_id,
      checkIn: check_in,
      checkOut: check_out,
      reservationId: id,
    });
  }
  const { error: updateError } = await (supabase.from("reservations") as any)
    .update({ check_in, check_out })
    .eq("id", id)
    .eq("hotel_id", hotelId);
  if (updateError) reservationDbError(updateError.message);
  try {
    if (reservation.room_id)
      await ensureDefaultRoomStay({
        hotelId,
        reservationId: id,
        roomId: reservation.room_id,
        primaryGuestId: (reservation as any).primary_guest_id,
        checkIn: check_in,
        checkOut: check_out,
        status: reservation.status,
      });
  } catch (roomStayError) {
    reservationDbError(
      roomStayError instanceof Error
        ? roomStayError.message
        : "Could not update room stay dates.",
    );
  }
  revalidateFrontOffice();
  redirect(path);
}

export async function lockFolio(formData: FormData) {
  await setFolioLocked(formData, true);
}

export async function unlockFolio(formData: FormData) {
  await setFolioLocked(formData, false);
}

async function setFolioLocked(formData: FormData, folioLocked: boolean) {
  const hotelId = await currentHotelId();
  const id = formString(formData, "id");
  const returnTo = safeRedirectPath(
    formString(formData, "return_to"),
    `${path}?selected=${id}&tab=folio`,
  );
  if (!id) actionError(returnTo, "Reservation not found.");
  const supabase = await createClient();
  const { error } = await (supabase.from("reservations") as any)
    .update({ folio_locked: folioLocked })
    .eq("id", id)
    .eq("hotel_id", hotelId);
  if (error)
    actionError(
      returnTo,
      describeDbError(error, "Could not update folio lock."),
    );
  revalidateFrontOffice();
  redirect(returnTo);
}

/**
 * Bulk check-in: move every selected confirmed reservation that already has a
 * room into "checked_in", creating room stays + registration cards just like a
 * single check-in. Reservations without a room or in a non-confirmed status are
 * skipped. Returns how many actually changed.
 */
export async function bulkCheckInReservations(
  ids: string[],
): Promise<{ ok: boolean; count: number; skipped: number; error?: string }> {
  try {
    const hotelId = await currentHotelId();
    const supabase = await createClient();
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (!unique.length) return { ok: true, count: 0, skipped: 0 };
    const { data: rows, error } = await supabase
      .from("reservations")
      .select("id, room_id, primary_guest_id, status, check_in, check_out")
      .eq("hotel_id", hotelId)
      .in("id", unique);
    if (error) return { ok: false, count: 0, skipped: 0, error: error.message };
    let count = 0;
    let skipped = 0;
    for (const r of rows ?? []) {
      if (r.status !== "confirmed" || !r.room_id) {
        skipped += 1;
        continue;
      }
      try {
        await ensureAvailable({
          hotelId,
          roomId: r.room_id,
          checkIn: r.check_in,
          checkOut: r.check_out,
          reservationId: r.id,
        });
        const { error: updErr } = await (supabase.from("reservations") as any)
          .update({
            status: "checked_in",
            checked_in_at: new Date().toISOString(),
          })
          .eq("id", r.id)
          .eq("hotel_id", hotelId);
        if (updErr) throw new Error(updErr.message);
        await ensureDefaultRoomStay({
          hotelId,
          reservationId: r.id,
          roomId: r.room_id,
          primaryGuestId: r.primary_guest_id ?? "",
          checkIn: r.check_in,
          checkOut: r.check_out,
          status: "checked_in",
        });
        await syncLegacyAdditionalGuestsToStayGuests({
          hotelId,
          reservationId: r.id,
        });
        await createPrimaryGuestCardIfMissing({ hotelId, reservationId: r.id });
        await createGuestCardsForReservation(r.id, path);
        await setStayStateForReservation({
          hotelId,
          reservationId: r.id,
          reservationStatus: "checked_in",
        });
        count += 1;
      } catch {
        skipped += 1;
      }
    }
    revalidateFrontOffice();
    return { ok: true, count, skipped };
  } catch (e) {
    return {
      ok: false,
      count: 0,
      skipped: 0,
      error: e instanceof Error ? e.message : "Bulk check-in failed.",
    };
  }
}

/**
 * Bulk housekeeping: mark every room behind the selected reservations as clean.
 */
export async function bulkMarkRoomsCleanForReservations(
  ids: string[],
): Promise<{ ok: boolean; count: number; error?: string }> {
  try {
    const hotelId = await currentHotelId();
    const supabase = await createClient();
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (!unique.length) return { ok: true, count: 0 };
    const { data: rows, error } = await supabase
      .from("reservations")
      .select("room_id")
      .eq("hotel_id", hotelId)
      .in("id", unique);
    if (error) return { ok: false, count: 0, error: error.message };
    const roomIds = Array.from(
      new Set((rows ?? []).map((r) => r.room_id).filter(Boolean)),
    ) as string[];
    if (!roomIds.length) return { ok: true, count: 0 };
    const { error: updErr } = await supabase
      .from("rooms")
      .update({ housekeeping_status: "clean" })
      .eq("hotel_id", hotelId)
      .in("id", roomIds);
    if (updErr) return { ok: false, count: 0, error: updErr.message };
    revalidateFrontOffice();
    return { ok: true, count: roomIds.length };
  } catch (e) {
    return {
      ok: false,
      count: 0,
      error: e instanceof Error ? e.message : "Bulk housekeeping update failed.",
    };
  }
}
