/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Public booking actions for the tenant websites.
//
// These are the ONLY entry points a visitor's browser can reach, and they follow
// four non-negotiable rules:
//
//   1. TENANT — the hotel is resolved server-side from the routing key. No
//      payload carries a hotel id, so a tampered request cannot cross tenants.
//   2. PRICE — availability and price are recomputed from the PMS rate engine on
//      every call, including immediately before the reservation is written. The
//      browser's numbers are never read.
//   3. INVENTORY — the reservation is created only by the atomic
//      `create_website_booking` RPC (advisory lock + availability recheck inside
//      one transaction). If it is unavailable we fail closed; nothing is written.
//   4. ABUSE — public calls are rate limited and every submit carries an
//      idempotency key, so a double click or a retry can never book twice.

import { localizeHotelTerm } from "@/lib/website/marketing-terms";
import { headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/service";
import { searchBookingOptions, planAvailableForAgency, type BookingOption } from "@/lib/booking/search";
import { bookingWindowIssueDetail, type BookingWindowIssue } from "@/lib/booking/settings";
import { isBookingInfraUnavailable, isSoldOut } from "@/lib/booking/create-reservation";
import { readReservationDefaults } from "@/lib/front-office/reservation-defaults";
import { formatMoneyCents } from "@/lib/invoices/money";
import { sendMail } from "@/lib/mail/send";
import {
  bookingMailLocale,
  buildGuestConfirmation,
  buildHotelNotification,
  resolveHotelRecipient,
  type BookingEmailData,
} from "@/lib/mail/booking-confirmation";
import {
  loadWebsiteExtras,
  loadWebsiteRooms,
  loadWebsiteTenant,
  type WebsiteTenant,
} from "@/server/website/service";
import { websiteBookingInput, websiteQuoteInput, websiteSearchInput } from "@/lib/website/booking-input";
import { priceExtras, type ExtraLine, type WebsiteExtra } from "@/lib/website/extras";
import { availablePaymentModes, resolvePaymentMode } from "@/lib/website/payment";
import { buildQuote, type BookingQuote } from "@/lib/website/quote";
import { clientKey, createRateLimiter } from "@/lib/website/rate-limit";
import { nightsBetween } from "@/lib/website/stay";
import type { BookingActionError } from "@/lib/website/messages";
import type { WebsiteLocale } from "@/lib/website/locale";

// Per-instance throttles. Deliberately generous for browsing, strict for writes.
const searchLimiter = createRateLimiter({ limit: 40, windowMs: 60_000 });
const quoteLimiter = createRateLimiter({ limit: 80, windowMs: 60_000 });
const bookingLimiter = createRateLimiter({ limit: 8, windowMs: 10 * 60_000 });

export type WebsiteRoomOption = {
  roomTypeId: string;
  ratePlanId: string;
  roomName: string;
  roomSlug: string | null;
  description: string;
  imageUrl: string | null;
  amenities: string[];
  maxTotal: number;
  maxAdults: number;
  availableRooms: number;
  nights: number;
  rooms: number;
  unitTotalCents: number;
  totalCents: number;
  taxCents: number;
  perNightCents: number;
  currency: string;
  rateName: string;
  boardLabel: string | null;
  refundable: boolean;
  cancellationPolicy: string | null;
};

export type WebsiteExtraOption = {
  id: string;
  code: string;
  name: string;
  description: string;
  pricingMode: string;
  priceCents: number;
  maxQuantity: number;
  imageUrl: string | null;
};

export type WebsiteSearchResult =
  | {
      ok: true;
      options: WebsiteRoomOption[];
      extras: WebsiteExtraOption[];
      nights: number;
      rooms: number;
      currency: string;
      paymentModes: string[];
    }
  | { ok: false; error: BookingActionError; issue?: BookingWindowIssue };

export type WebsiteQuoteResult =
  | { ok: true; quote: BookingQuote }
  | { ok: false; error: BookingActionError; issue?: BookingWindowIssue };

export type WebsiteBookingResult =
  | { ok: true; reference: string; token: string; duplicate: boolean; mailSent: boolean }
  | { ok: false; error: BookingActionError; issue?: BookingWindowIssue };

type PreparedSearch = {
  tenant: WebsiteTenant;
  db: any;
  options: BookingOption[];
  extras: WebsiteExtra[];
};

async function limit(limiter: ReturnType<typeof createRateLimiter>, scope: string): Promise<boolean> {
  const headerList = await headers();
  return limiter.check(clientKey(headerList, scope)).allowed;
}

async function requestOrigin(): Promise<string | null> {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  if (!host) return null;
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

/**
 * Shared server-side revalidation: resolve the tenant, re-apply the hotel's live
 * online-booking rules and recompute availability + prices for the request.
 */
async function prepare(input: {
  tenant: string;
  check_in: string;
  check_out: string;
  adults: number;
  child_ages: number[];
  rooms: number;
  locale: WebsiteLocale;
}): Promise<{ ok: true; prepared: PreparedSearch } | { ok: false; error: BookingActionError; issue?: BookingWindowIssue }> {
  const db = createServiceClient() as any;
  if (!db) return { ok: false, error: "unavailable" };

  const tenant = await loadWebsiteTenant(input.tenant);
  if (!tenant) return { ok: false, error: "not_found" };
  if (!tenant.config.published || !tenant.online.enabled) return { ok: false, error: "unavailable" };

  const issue = bookingWindowIssueDetail(tenant.online, {
    checkIn: input.check_in,
    checkOut: input.check_out,
    adults: input.adults,
    childCount: input.child_ages.length,
    today: tenant.today,
  });
  if (issue) return { ok: false, error: "invalid_input", issue };

  const [options, extras] = await Promise.all([
    searchBookingOptions(db, tenant.hotel as any, tenant.online, {
      checkIn: input.check_in,
      checkOut: input.check_out,
      adults: input.adults,
      childAges: input.child_ages,
    }),
    loadWebsiteExtras(tenant.hotel.id, input.locale, tenant.config.defaultLocale),
  ]);

  return { ok: true, prepared: { tenant, db, options, extras } };
}

/** STEP 2 — real PMS availability and prices for the requested stay. */
export async function searchWebsiteRooms(raw: unknown): Promise<WebsiteSearchResult> {
  if (!(await limit(searchLimiter, "website-search"))) return { ok: false, error: "rate_limited" };
  const parsed = websiteSearchInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const input = parsed.data;

  const prepared = await prepare(input);
  if (!prepared.ok) return prepared;
  const { tenant, options, extras } = prepared.prepared;

  const rooms = await loadWebsiteRooms(tenant.hotel.id, input.locale, tenant.config.defaultLocale);
  const roomBySlugId = new Map(rooms.map((room) => [room.roomTypeId, room]));

  const sellable = options
    // A multi-room request is only sellable when the same room type has enough
    // units on EVERY night of the stay.
    .filter((option) => option.availableRooms >= input.rooms)
    .map((option): WebsiteRoomOption => {
      const room = roomBySlugId.get(option.roomTypeId);
      const totalCents = option.totalCents * input.rooms;
      return {
        roomTypeId: option.roomTypeId,
        ratePlanId: option.ratePlanId,
        roomName: room?.name ?? option.roomTypeName,
        roomSlug: room?.slug ?? null,
        description: room?.description ?? "",
        imageUrl: room?.images[0]?.url ?? null,
        amenities: room?.amenities.slice(0, 6) ?? [],
        maxTotal: room?.maxTotal ?? input.adults + input.child_ages.length,
        maxAdults: room?.maxAdults ?? input.adults,
        availableRooms: option.availableRooms,
        nights: option.nights,
        rooms: input.rooms,
        unitTotalCents: option.totalCents,
        totalCents,
        taxCents: option.taxCents * input.rooms,
        perNightCents: Math.round(option.totalCents / Math.max(1, option.nights)),
        currency: option.currency,
        rateName: localizeHotelTerm(option.ratePlanName, input.locale),
        boardLabel: option.boardName ? localizeHotelTerm(option.boardName, input.locale) : option.mealPlan ?? null,
        refundable: option.refundable,
        cancellationPolicy: option.cancellationPolicy,
      };
    });

  return {
    ok: true,
    options: sellable,
    extras: extras.map((extra) => ({
      id: extra.id,
      code: extra.code,
      name: extra.name,
      description: extra.description,
      pricingMode: extra.pricingMode,
      priceCents: extra.priceCents,
      maxQuantity: extra.maxQuantity,
      imageUrl: extra.imageUrl,
    })),
    nights: nightsBetween(input.check_in, input.check_out),
    rooms: input.rooms,
    currency: tenant.config.currency,
    paymentModes: availablePaymentModes(tenant.config.paymentModes),
  };
}

function quoteFor({
  prepared,
  input,
  extraLines,
  paymentMode,
}: {
  prepared: PreparedSearch;
  input: { room_type_id: string; rate_plan_id: string; rooms: number; adults: number; child_ages: number[] };
  extraLines: ExtraLine[];
  paymentMode: ReturnType<typeof availablePaymentModes>[number];
}): { ok: true; quote: BookingQuote; option: BookingOption } | { ok: false; error: BookingActionError } {
  const option = prepared.options.find(
    (candidate) => candidate.roomTypeId === input.room_type_id && candidate.ratePlanId === input.rate_plan_id,
  );
  if (!option || option.availableRooms < input.rooms) return { ok: false, error: "sold_out" };
  return {
    ok: true,
    option,
    quote: buildQuote({
      option,
      rooms: input.rooms,
      adults: input.adults,
      childAges: input.child_ages,
      extras: extraLines,
      paymentMode,
      currency: prepared.tenant.config.currency,
    }),
  };
}

/** STEPS 3–6 — the authoritative price for a selection, recomputed server-side. */
export async function quoteWebsiteBooking(raw: unknown): Promise<WebsiteQuoteResult> {
  if (!(await limit(quoteLimiter, "website-quote"))) return { ok: false, error: "rate_limited" };
  const parsed = websiteQuoteInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const input = parsed.data;

  const prepared = await prepare(input);
  if (!prepared.ok) return prepared;

  const modes = availablePaymentModes(prepared.prepared.tenant.config.paymentModes);
  const mode = resolvePaymentMode(input.payment_mode, modes);
  if (!mode.ok) return { ok: false, error: "payment_unsupported" };

  const { lines } = priceExtras(
    input.extras.map((extra) => ({ extraId: extra.extra_id, quantity: extra.quantity })),
    prepared.prepared.extras,
    {
      nights: nightsBetween(input.check_in, input.check_out),
      adults: input.adults,
      children: input.child_ages.length,
      rooms: input.rooms,
    },
  );

  const quoted = quoteFor({ prepared: prepared.prepared, input, extraLines: lines, paymentMode: mode.mode });
  if (!quoted.ok) return quoted;
  return { ok: true, quote: quoted.quote };
}

/** STEP 7 — create the REAL PMS reservation(s) behind this web booking. */
export async function confirmWebsiteBooking(raw: unknown): Promise<WebsiteBookingResult> {
  if (!(await limit(bookingLimiter, "website-booking"))) return { ok: false, error: "rate_limited" };
  const parsed = websiteBookingInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const input = parsed.data;

  const prepared = await prepare(input);
  if (!prepared.ok) return prepared;
  const { tenant, db, extras } = prepared.prepared;

  const modes = availablePaymentModes(tenant.config.paymentModes);
  const mode = resolvePaymentMode(input.payment_mode, modes);
  if (!mode.ok) return { ok: false, error: "payment_unsupported" };

  const nights = nightsBetween(input.check_in, input.check_out);
  const { lines } = priceExtras(
    input.extras.map((extra) => ({ extraId: extra.extra_id, quantity: extra.quantity })),
    extras,
    { nights, adults: input.adults, children: input.child_ages.length, rooms: input.rooms },
  );

  const quoted = quoteFor({ prepared: prepared.prepared, input, extraLines: lines, paymentMode: mode.mode });
  if (!quoted.ok) return quoted;
  const { quote, option } = quoted;

  // Defense in depth: the rate plan must belong to THIS hotel and be sellable in
  // the online agency's context (the search gate already enforces both).
  const { data: plan } = await db
    .from("rate_plans")
    .select("id, board_type_id, rate_type_id, agency_id")
    .eq("hotel_id", tenant.hotel.id)
    .eq("id", input.rate_plan_id)
    .maybeSingle();
  if (!plan || !planAvailableForAgency(plan.agency_id ?? null, tenant.online.onlineAgencyId))
    return { ok: false, error: "sold_out" };

  const defaults = readReservationDefaults(tenant.hotel.settings);
  const settings = (tenant.hotel.settings ?? {}) as Record<string, unknown>;
  const status = settings.default_reservation_status === "inquiry" ? "inquiry" : "confirmed";

  const roomsPayload = Array.from({ length: input.rooms }, () => ({
    room_type_id: input.room_type_id,
    rate_plan_id: input.rate_plan_id,
    board_type_id: plan.board_type_id ?? null,
    rate_type_id: plan.rate_type_id ?? null,
    room_label: quote.room.roomLabel,
    rate_label: `${quote.room.rateLabel}${quote.room.boardLabel ? ` · ${quote.room.boardLabel}` : ""}`,
    adults: input.adults,
    child_ages: input.child_ages,
    total_cents: quote.room.unitTotalCents,
    tax_cents: Math.round(quote.room.taxCents / Math.max(1, input.rooms)),
    // The accepted price per night, stored with the reservation by the RPC.
    nights: option.nightly.map((night) => ({
      stay_date: night.date,
      original_base_cents: night.baseCents,
      discount_cents: night.discountCents ?? 0,
      tax_cents: night.taxCents ?? 0,
      final_cents: night.finalCents,
    })),
  }));

  const { data, error } = await db.rpc("create_website_booking", {
    p_hotel_id: tenant.hotel.id,
    p_idempotency_key: input.idempotency_key,
    p_locale: input.locale,
    p_check_in: input.check_in,
    p_check_out: input.check_out,
    p_adults: input.adults,
    p_child_ages: input.child_ages,
    p_rooms: roomsPayload,
    p_extras: lines.map((line) => ({
      extra_id: line.extraId,
      code: line.code,
      label: line.label,
      pricing_mode: line.pricingMode,
      quantity: line.quantity,
      unit_price_cents: line.unitPriceCents,
      total_cents: line.totalCents,
    })),
    p_guest: {
      first_name: input.first_name,
      last_name: input.last_name,
      email: input.email,
      phone: input.phone,
      country: input.country,
      address: input.address,
      birth_date: input.birth_date,
      special_requests: input.special_requests,
    },
    p_totals: {
      currency: quote.currency,
      rooms_total_cents: quote.roomsTotalCents,
      extras_total_cents: quote.extrasTotalCents,
      tax_cents: quote.taxCents,
      total_cents: quote.totalCents,
    },
    p_payment_mode: quote.payment.mode,
    p_status: status,
    p_reservation_defaults: {
      agency_id: tenant.online.onlineAgencyId,
      market_id: defaults.marketId,
      segment_id: defaults.segmentId,
      source_id: defaults.sourceId,
    },
    p_quote: quote,
  });

  if (error || !data?.reference || !data?.token) {
    // Fail closed — the RPC is transactional, so nothing was written.
    if (isSoldOut(error)) return { ok: false, error: "sold_out" };
    if (isBookingInfraUnavailable(error)) return { ok: false, error: "unavailable" };
    return { ok: false, error: "error" };
  }

  const reference = String(data.reference);
  const token = String(data.token);
  const duplicate = data.duplicate === true;
  let mailSent = false;

  if (!duplicate) {
    // Confirmation to the guest + notification to the hotel's reservation inbox.
    // Mail never fails a booking — the reservation is already committed.
    try {
      const origin = await requestOrigin();
      const emailData: BookingEmailData = {
        hotelName: tenant.hotel.name,
        guestFirstName: input.first_name,
        guestLastName: input.last_name,
        guestEmail: input.email,
        guestPhone: input.phone,
        checkIn: input.check_in,
        checkOut: input.check_out,
        nights,
        adults: input.adults,
        childAges: input.child_ages,
        roomTypeName: `${quote.room.roomLabel}${input.rooms > 1 ? ` × ${input.rooms}` : ""}`,
        planLabel: `${quote.room.rateLabel}${quote.room.boardLabel ? ` (${quote.room.boardLabel})` : ""}`,
        totalCents: quote.totalCents,
        currency: quote.currency,
        reference,
        status: status as "inquiry" | "confirmed",
        note: [
          input.special_requests,
          lines.length
            ? `Extras: ${lines
                .map((line) => `${line.label} ×${line.quantity} (${formatMoneyCents(line.totalCents, quote.currency)})`)
                .join(", ")}`
            : null,
        ]
          .filter(Boolean)
          .join(" · ") || null,
        bookingUrl: origin ? `${origin}/hotel/${tenant.config.slug}/${input.locale}/booking/${token}` : null,
      };
      const hotelRecipient = resolveHotelRecipient(tenant.hotel.settings, tenant.hotel.contact_email ?? null);
      const guestMail = await sendMail({ to: input.email, ...buildGuestConfirmation(emailData, bookingMailLocale(input.locale)), replyTo: hotelRecipient });
      mailSent = guestMail.sent;
      if (hotelRecipient) {
        await sendMail({ to: hotelRecipient, ...buildHotelNotification(emailData, bookingMailLocale(tenant.config.defaultLocale)), replyTo: input.email });
      }
    } catch {
      // Intentionally swallowed: see above.
    }
  }

  return { ok: true, reference, token, duplicate, mailSent };
}
