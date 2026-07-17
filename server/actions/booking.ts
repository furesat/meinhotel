"use server";

import { redirect } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/service";
import { bookingWindowIssue, readOnlineBookingSettings } from "@/lib/booking/settings";
import { searchBookingOptions, planAvailableForAgency } from "@/lib/booking/search";
import { publicBookingSchema } from "@/lib/booking/booking-input";
import { resolveBookingHotel } from "@/lib/booking/resolve-hotel";
import { readReservationDefaults } from "@/lib/front-office/reservation-defaults";
import { hotelToday } from "@/lib/front-office/metrics";
import { formatMoneyCents } from "@/lib/invoices/money";
import { sendMail } from "@/lib/mail/send";
import {
  buildGuestConfirmation,
  buildHotelNotification,
  resolveHotelRecipient,
  type BookingEmailData,
} from "@/lib/mail/booking-confirmation";

function backToBooking(slug: string, params: Record<string, string>): never {
  const query = new URLSearchParams(params).toString();
  redirect(`/book/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`);
}

// The atomic booking RPC is missing only when the inventory migration has not
// been applied yet — then we fall back to the legacy (non-atomic) insert path.
function isMissingBookingRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  return /could not find the function|schema cache|create_public_booking.*(?:does not exist|not found)/i.test(
    error.message ?? "",
  );
}

// The RPC raises this when the room type sells out between search and insert
// (concurrent booking of the final unit).
function isSoldOut(error: { message?: string } | null): boolean {
  return Boolean(error?.message && /booking_sold_out/i.test(error.message));
}

/**
 * Guest-facing booking submit. Runs WITHOUT auth via the service-role client.
 *
 * Tenant safety: the hotel is resolved ONLY from the slug — the form never
 * carries a hotel id, and the room type / rate plan are validated against that
 * one hotel (through the server-recomputed search options and again inside the
 * atomic RPC). Price and availability are recomputed server-side; the client's
 * numbers are never trusted.
 *
 * Inventory + concurrency: the reservation is created by the `create_public_booking`
 * database function, which takes a transaction advisory lock, rechecks
 * availability, find-or-creates the guest and inserts the reservation in ONE
 * transaction. That makes selling the final unit twice impossible and never
 * leaves an orphan guest behind. The reservation stays floating (no physical
 * room) but consumes one unit of the selected room type via reservations.room_type_id.
 */
export async function createPublicBooking(formData: FormData) {
  const raw = Object.fromEntries(formData);
  const slug = typeof raw.slug === "string" && raw.slug ? raw.slug : "";
  const parsed = publicBookingSchema.safeParse(raw);
  if (!parsed.success)
    backToBooking(slug || "unknown", { error: "Lütfen tüm zorunlu alanları doğru doldurun." });
  const input = parsed.data;
  const searchQuery = {
    check_in: input.check_in,
    check_out: input.check_out,
    adults: String(input.adults),
    children: input.child_ages.join(","),
  };

  const db = createServiceClient();
  if (!db) backToBooking(input.slug, { error: "Online rezervasyon şu anda kullanılamıyor." });

  // Resolve the tenant from the slug — NEVER from client input.
  const hotel = await resolveBookingHotel(db, input.slug);
  if (!hotel) backToBooking(input.slug, { error: "Otel bulunamadı." });

  const online = readOnlineBookingSettings(hotel.settings);
  const today = hotelToday(hotel.timezone);
  const windowIssue = bookingWindowIssue(online, {
    checkIn: input.check_in,
    checkOut: input.check_out,
    adults: input.adults,
    childCount: input.child_ages.length,
    today,
  });
  if (windowIssue) backToBooking(input.slug, { ...searchQuery, error: windowIssue });

  // Recompute availability + price server-side and require the exact option.
  // searchBookingOptions is scoped to THIS hotel and already filters plans by
  // the online agency, so a room type / rate plan from another hotel (or a
  // private plan of another agency) can never match here.
  const options = await searchBookingOptions(db, hotel, online, {
    checkIn: input.check_in,
    checkOut: input.check_out,
    adults: input.adults,
    childAges: input.child_ages,
  });
  const option = options.find(
    (o) => o.roomTypeId === input.room_type_id && o.ratePlanId === input.rate_plan_id,
  );
  if (!option)
    backToBooking(input.slug, { ...searchQuery, error: "Seçilen oda bu tarihler için artık müsait değil." });

  // Load the plan for its board / rate type + a defense-in-depth tenant + agency
  // check (the search gate already enforces this; this makes it explicit).
  const { data: plan } = await db
    .from("rate_plans")
    .select("id, board_type_id, rate_type_id, agency_id")
    .eq("hotel_id", hotel.id)
    .eq("id", input.rate_plan_id)
    .maybeSingle();
  if (!plan || !planAvailableForAgency(plan.agency_id ?? null, online.onlineAgencyId))
    backToBooking(input.slug, { ...searchQuery, error: "Seçilen oda bu tarihler için artık müsait değil." });

  const defaults = readReservationDefaults(hotel.settings);
  const settings = (hotel.settings ?? {}) as Record<string, unknown>;
  const status = settings.default_reservation_status === "inquiry" ? "inquiry" : "confirmed";
  const noteLines = [
    `Online rezervasyon · ${option.roomTypeName} · ${option.ratePlanCode} (${option.mealPlan})`,
    `Toplam: ${formatMoneyCents(option.totalCents, option.currency)} · ${option.nights} gece`,
    input.child_ages.length ? `Çocuk yaşları: ${input.child_ages.join(", ")}` : "",
    input.note ? `Misafir notu: ${input.note}` : "",
  ].filter(Boolean);
  const notes = noteLines.join("\n");

  const reservationId = await createReservationAtomically(db, {
    hotelId: hotel.id,
    roomTypeId: input.room_type_id,
    ratePlanId: input.rate_plan_id,
    boardTypeId: plan.board_type_id ?? null,
    rateTypeId: plan.rate_type_id ?? null,
    agencyId: online.onlineAgencyId,
    marketId: defaults.marketId,
    segmentId: defaults.segmentId,
    sourceId: defaults.sourceId,
    status,
    checkIn: input.check_in,
    checkOut: input.check_out,
    adults: input.adults,
    children: input.child_ages.length,
    notes,
    guest: {
      firstName: input.first_name,
      lastName: input.last_name,
      email: input.email,
      phone: input.phone,
      birthDate: input.birth_date || null,
    },
    onSoldOut: () =>
      backToBooking(input.slug, { ...searchQuery, error: "Seçilen oda bu tarihler için artık müsait değil." }),
    onError: () =>
      backToBooking(input.slug, { ...searchQuery, error: "Rezervasyon kaydedilemedi, lütfen tekrar deneyin." }),
  });

  const reference = reservationId.slice(0, 8).toUpperCase();
  // Confirmation to the guest + notification to the hotel's reservation inbox
  // (Settings → General → reservation e-mail, falling back to contact e-mail).
  // Mail failures never fail the booking — the reservation is already saved.
  try {
    const emailData: BookingEmailData = {
      hotelName: hotel.name,
      guestFirstName: input.first_name,
      guestLastName: input.last_name,
      guestEmail: input.email,
      guestPhone: input.phone,
      checkIn: input.check_in,
      checkOut: input.check_out,
      nights: option.nights,
      adults: input.adults,
      childAges: input.child_ages,
      roomTypeName: option.roomTypeName,
      planLabel: `${option.ratePlanName} (${option.boardName ?? option.mealPlan})`,
      totalCents: option.totalCents,
      currency: option.currency,
      reference,
      status: status as "inquiry" | "confirmed",
      note: input.note || null,
    };
    const hotelRecipient = resolveHotelRecipient(hotel.settings, hotel.contact_email);
    const guestMessage = buildGuestConfirmation(emailData);
    await sendMail({ to: input.email, ...guestMessage, replyTo: hotelRecipient });
    if (hotelRecipient) {
      const hotelMessage = buildHotelNotification(emailData);
      await sendMail({ to: hotelRecipient, ...hotelMessage, replyTo: input.email });
    }
  } catch {
    // Intentionally swallowed: see above.
  }

  backToBooking(input.slug, { done: "1", ref: reference });
}

type ReservationInput = {
  hotelId: string;
  roomTypeId: string;
  ratePlanId: string;
  boardTypeId: string | null;
  rateTypeId: string | null;
  agencyId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
  status: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  notes: string;
  guest: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    birthDate: string | null;
  };
  onSoldOut: () => never;
  onError: () => never;
};

/**
 * Create the reservation via the atomic `create_public_booking` RPC. When the
 * RPC (and its room_type_id column) has not been migrated yet, fall back to the
 * legacy insert so deploys never depend on migration order.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function createReservationAtomically(db: any, input: ReservationInput): Promise<string> {
  const { data, error } = await db.rpc("create_public_booking", {
    p_hotel_id: input.hotelId,
    p_room_type_id: input.roomTypeId,
    p_rate_plan_id: input.ratePlanId,
    p_agency_id: input.agencyId,
    p_check_in: input.checkIn,
    p_check_out: input.checkOut,
    p_adults: input.adults,
    p_children: input.children,
    p_status: input.status,
    p_board_type_id: input.boardTypeId,
    p_rate_type_id: input.rateTypeId,
    p_market_id: input.marketId,
    p_segment_id: input.segmentId,
    p_source_id: input.sourceId,
    p_notes: input.notes,
    p_guest_first_name: input.guest.firstName,
    p_guest_last_name: input.guest.lastName,
    p_guest_email: input.guest.email,
    p_guest_phone: input.guest.phone,
    p_guest_birth_date: input.guest.birthDate,
  });
  if (!error && data) return data as string;
  if (isSoldOut(error)) input.onSoldOut();
  if (!isMissingBookingRpc(error)) input.onError();
  return createReservationLegacy(db, input);
}

// Pre-migration fallback: find-or-create the guest, then insert the reservation
// without the atomic guarantees. Kept so the booking engine keeps working
// before the owner applies the inventory migration.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function createReservationLegacy(db: any, input: ReservationInput): Promise<string> {
  const { data: existingGuest } = await db
    .from("guests")
    .select("id")
    .eq("hotel_id", input.hotelId)
    .ilike("email", input.guest.email)
    .limit(1)
    .maybeSingle();
  let guestId = existingGuest?.id as string | undefined;
  if (!guestId) {
    const { data: createdGuest, error: guestError } = await db
      .from("guests")
      .insert({
        hotel_id: input.hotelId,
        first_name: input.guest.firstName,
        last_name: input.guest.lastName,
        email: input.guest.email,
        phone: input.guest.phone,
        ...(input.guest.birthDate ? { date_of_birth: input.guest.birthDate } : {}),
      })
      .select("id")
      .single();
    if (guestError || !createdGuest) input.onError();
    guestId = createdGuest.id as string;
  }

  const reservationRow: Record<string, unknown> = {
    hotel_id: input.hotelId,
    primary_guest_id: guestId,
    status: input.status,
    check_in: input.checkIn,
    check_out: input.checkOut,
    adults: input.adults,
    children: input.children,
    notes: input.notes,
    reservation_type: "overnight",
    rate_plan_id: input.ratePlanId,
    board_type_id: input.boardTypeId,
    rate_type_id: input.rateTypeId,
    agency_id: input.agencyId,
    market_id: input.marketId,
    segment_id: input.segmentId,
    source_id: input.sourceId,
  };
  let { data: reservation, error } = await db
    .from("reservations")
    .insert(reservationRow)
    .select("id")
    .single();
  if (
    error &&
    /\b(?:market_id|segment_id|source_id|rate_plan_id|board_type_id|rate_type_id)\b/i.test(error.message) &&
    /(?:does not exist|schema cache|could not find)/i.test(error.message)
  ) {
    // Older schema — keep the booking itself working.
    const { market_id: _m, segment_id: _s, source_id: _c, rate_plan_id: _rp, board_type_id: _b, rate_type_id: _rt, agency_id: _a, ...rest } = reservationRow;
    void _m; void _s; void _c; void _rp; void _b; void _rt; void _a;
    ({ data: reservation, error } = await db.from("reservations").insert(rest).select("id").single());
  }
  if (error || !reservation) input.onError();
  return reservation.id as string;
}
