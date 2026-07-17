"use server";

import { redirect } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/service";
import { bookingWindowIssue, readOnlineBookingSettings } from "@/lib/booking/settings";
import { searchBookingOptions, planAvailableForAgency } from "@/lib/booking/search";
import { publicBookingSchema } from "@/lib/booking/booking-input";
import { resolveBookingHotel } from "@/lib/booking/resolve-hotel";
import { createReservationViaRpc } from "@/lib/booking/create-reservation";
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

/**
 * Guest-facing booking submit. Runs WITHOUT auth via the service-role client.
 *
 * Tenant safety: the hotel is resolved ONLY from the slug — the form never
 * carries a hotel id, and the room type / rate plan are validated against that
 * one hotel (through the server-recomputed search options and again inside the
 * atomic RPC). Price and availability are recomputed server-side; the client's
 * numbers are never trusted.
 *
 * Inventory + concurrency: the reservation is created ONLY by the
 * `create_public_booking` database function, which takes a transaction advisory
 * lock, rechecks availability, find-or-creates the guest and inserts the
 * reservation in ONE transaction. That makes selling the final unit twice
 * impossible and never leaves an orphan guest behind. The reservation stays
 * floating (no physical room) but consumes one unit of the selected room type
 * via reservations.room_type_id.
 *
 * Fail closed: if that function (or the room_type_id column it depends on) is
 * unavailable, the booking is refused — there is no non-atomic fallback, so a
 * guest or reservation is never written outside the transaction.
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

  const outcome = await createReservationViaRpc(db, {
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
  });
  if (!outcome.ok) {
    // Fail closed — no guest / reservation was written outside the RPC.
    const message =
      outcome.reason === "sold_out"
        ? "Seçilen oda bu tarihler için artık müsait değil."
        : outcome.reason === "unavailable"
          ? "Online rezervasyon geçici olarak kullanılamıyor. Lütfen otelle iletişime geçin."
          : "Rezervasyon kaydedilemedi, lütfen tekrar deneyin.";
    backToBooking(input.slug, { ...searchQuery, error: message });
  }

  const reference = outcome.reservationId.slice(0, 8).toUpperCase();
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
