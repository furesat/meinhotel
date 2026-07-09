"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { bookingWindowIssue, readOnlineBookingSettings } from "@/lib/booking/settings";
import { searchBookingOptions } from "@/lib/booking/search";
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

const bookingSchema = z.object({
  hotel_id: z.string().uuid(),
  slug: z.string().min(1),
  room_type_id: z.string().uuid(),
  rate_plan_id: z.string().uuid(),
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.coerce.number().int().min(1).max(12),
  child_ages: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(/[,;\s]+/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map(Number)
        .filter((age) => Number.isInteger(age) && age >= 0 && age <= 17),
    ),
  first_name: z.string().trim().min(1).max(120),
  last_name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(5).max(40),
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  note: z.string().trim().max(1000).optional(),
});

function backToBooking(slug: string, params: Record<string, string>): never {
  const query = new URLSearchParams(params).toString();
  redirect(`/book/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`);
}

/**
 * Guest-facing booking submit. Runs WITHOUT auth via the service-role client:
 * every read/write below is scoped to the one hotel resolved from the form,
 * and price/availability are re-computed server-side — the client's numbers
 * are never trusted.
 */
export async function createPublicBooking(formData: FormData) {
  const raw = Object.fromEntries(formData);
  const slug = typeof raw.slug === "string" && raw.slug ? raw.slug : "";
  const parsed = bookingSchema.safeParse(raw);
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

  const { data: hotel } = await db
    .from("hotels")
    .select("id, name, currency, timezone, settings, contact_email")
    .eq("id", input.hotel_id)
    .maybeSingle();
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

  // Find-or-create the guest by e-mail so repeat bookers keep one profile.
  const { data: existingGuest } = await db
    .from("guests")
    .select("id")
    .eq("hotel_id", hotel.id)
    .ilike("email", input.email)
    .limit(1)
    .maybeSingle();
  let guestId = existingGuest?.id as string | undefined;
  if (!guestId) {
    const { data: createdGuest, error: guestError } = await db
      .from("guests")
      .insert({
        hotel_id: hotel.id,
        first_name: input.first_name,
        last_name: input.last_name,
        email: input.email,
        phone: input.phone,
        ...(input.birth_date ? { date_of_birth: input.birth_date } : {}),
      })
      .select("id")
      .single();
    if (guestError || !createdGuest)
      backToBooking(input.slug, { ...searchQuery, error: "Rezervasyon kaydedilemedi, lütfen tekrar deneyin." });
    guestId = createdGuest.id as string;
  }

  const { data: plan } = await db
    .from("rate_plans")
    .select("id, board_type_id, rate_type_id")
    .eq("hotel_id", hotel.id)
    .eq("id", input.rate_plan_id)
    .maybeSingle();
  const defaults = readReservationDefaults(hotel.settings);
  const settings = (hotel.settings ?? {}) as Record<string, unknown>;
  const status = settings.default_reservation_status === "inquiry" ? "inquiry" : "confirmed";
  const noteLines = [
    `Online rezervasyon · ${option.roomTypeName} · ${option.ratePlanCode} (${option.mealPlan})`,
    `Toplam: ${formatMoneyCents(option.totalCents, option.currency)} · ${option.nights} gece`,
    input.child_ages.length ? `Çocuk yaşları: ${input.child_ages.join(", ")}` : "",
    input.note ? `Misafir notu: ${input.note}` : "",
  ].filter(Boolean);

  const reservationRow: Record<string, unknown> = {
    hotel_id: hotel.id,
    primary_guest_id: guestId,
    status,
    check_in: input.check_in,
    check_out: input.check_out,
    adults: input.adults,
    children: input.child_ages.length,
    notes: noteLines.join("\n"),
    reservation_type: "overnight",
    rate_plan_id: input.rate_plan_id,
    board_type_id: plan?.board_type_id ?? null,
    rate_type_id: plan?.rate_type_id ?? null,
    agency_id: online.onlineAgencyId,
    market_id: defaults.marketId,
    segment_id: defaults.segmentId,
    source_id: defaults.sourceId,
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
  if (error || !reservation)
    backToBooking(input.slug, { ...searchQuery, error: "Rezervasyon kaydedilemedi, lütfen tekrar deneyin." });

  const reference = reservation.id.slice(0, 8).toUpperCase();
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
