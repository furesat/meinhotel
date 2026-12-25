/* eslint-disable @typescript-eslint/no-explicit-any */
// Quick-create pricing: resolve the commercial quote for a reservation that does
// not exist yet, then create the reservation, its occupant context AND the
// pricing snapshot in ONE transaction via
// pms_create_reservation_with_pricing_internal. A pricing rejection rolls the
// reservation back — there is no half-created, unpriced stay.
//
// The occupant ages used for the quote are the ones the same call persists, so
// the internal commit's "child ages must come from reservation_occupants" check
// closes the loop: the price and the stored occupants can never disagree.

import { createServiceClient } from "@/lib/supabase/service";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildReservationPricingInput, type PricingOccupant } from "@/lib/reservation-pricing/pricing-input";
import { loadCommercialResolverData } from "@/server/reservation-pricing/commercial-data";
import { calculateCommercialQuote, onlyLacksPrice } from "@/lib/commercial-pricing/night-calc";
import { buildCommercialPricingSave, type CommercialSavePayload } from "@/lib/reservation-pricing/commercial-save";
import { summarizePricingPreview, type PricingPreview } from "@/lib/reservation-pricing/preview";
import { resolvePrimaryStayNationality } from "@/lib/front-office/pricing-policy";
import { CommercialPricingError, type CommercialPricingErrorCode } from "@/lib/commercial-pricing/errors";

/** The pricing-relevant intent of a NOT-YET-CREATED reservation. */
export type NewReservationPricingIntent = {
  checkIn: string;
  checkOut: string;
  roomId: string | null;
  adults: number;
  children: number;
  /** Occupant slots exactly as they will be persisted (kind + age + nationality). */
  occupants: (PricingOccupant & { nationality?: string | null })[];
  /** Primary (adult-0) stay nationality as submitted on the quick form. */
  primaryNationality: string | null;
  agencyId: string | null;
  ratePlanId: string | null;
  contractId: string | null;
  boardTypeId: string | null;
  rateTypeId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
};

export type NewReservationQuote = {
  preview: PricingPreview;
  payload: CommercialSavePayload;
};

async function resolveRoomTypeId(supabase: any, hotelId: string, roomId: string | null): Promise<string | null> {
  if (!roomId) return null;
  const { data } = await (supabase.from("rooms" as never) as any)
    .select("room_categories(room_type_id)")
    .eq("hotel_id", hotelId)
    .eq("id", roomId)
    .maybeSingle();
  const cat = Array.isArray(data?.room_categories) ? data?.room_categories[0] : data?.room_categories;
  return cat?.room_type_id ?? null;
}

/**
 * Resolve the authoritative quote for a new reservation. Throws a typed
 * CommercialPricingError; returns null when the hotel has no commercial pricing
 * configured for these inputs (the caller then uses the plain create path).
 */
export async function resolveQuoteForNewReservation(
  supabase: any,
  hotel: { id: string; currency: string; timezone?: string | null },
  intent: NewReservationPricingIntent,
): Promise<NewReservationQuote | null> {
  const roomTypeId = await resolveRoomTypeId(supabase, hotel.id, intent.roomId);
  if (!roomTypeId) return null; // no room type → nothing commercial to price

  const built = buildReservationPricingInput({
    hotelId: hotel.id,
    hotelCurrency: hotel.currency,
    requestDate: hotelToday(hotel.timezone ?? "UTC"),
    checkIn: intent.checkIn,
    checkOut: intent.checkOut,
    roomTypeId,
    adults: intent.adults,
    children: intent.children,
    occupants: intent.occupants,
    agencyId: intent.agencyId,
    ratePlanId: intent.ratePlanId,
    contractId: intent.contractId,
    boardTypeId: intent.boardTypeId,
    rateTypeId: intent.rateTypeId,
    marketId: intent.marketId,
    segmentId: intent.segmentId,
    source: intent.sourceId,
    // adult-0 stay nationality drives contract scoping (same rule as the edit path).
    nationality: resolvePrimaryStayNationality(
      [
        { slotKey: "adult-0", nationality: intent.primaryNationality },
        ...intent.occupants.map((o) => ({ slotKey: o.slotKey, nationality: o.nationality ?? null })),
      ],
      null,
    ),
    fallbackChildAge: null,
  });
  if (!built.ok) throw new CommercialPricingError(built.code, built.detail);

  const data = await loadCommercialResolverData(supabase, hotel.id, intent.agencyId, built.built.input);
  const quote = calculateCommercialQuote(built.built.input, data);
  // No commercial price configured → the caller falls back to the plain create.
  if (quote.trace.reason === "no_price" || onlyLacksPrice(quote)) return null;
  if (!quote.available) {
    throw new CommercialPricingError("quote_unavailable", { restrictions: quote.restrictions.map((r) => r.code) });
  }
  return {
    preview: summarizePricingPreview(quote),
    payload: buildCommercialPricingSave(quote, {
      hotelCurrency: hotel.currency,
      childAgeBySlot: built.built.childAgeBySlot,
      adults: built.built.input.adults,
    }),
  };
}

const SQLSTATE_MAP: Record<string, CommercialPricingErrorCode> = {
  PT403: "contract_invalid",
  PT404: "pricing_not_found",
  PT422: "invalid_night_payload",
  PT428: "pricing_update_conflict",
  PT429: "zero_price_approval_required",
  PT432: "pricing_posted_locked",
  PT433: "data_source_error",
};

export type AtomicCreateInput = {
  actorId: string;
  hotelId: string;
  roomId: string | null;
  status: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  notes: string | null;
  reservationType: string;
  boardTypeId: string | null;
  rateTypeId: string | null;
  agencyId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
  ratePlanId: string | null;
  primaryGuestId: string;
  guest: unknown;
  additionalGuests: unknown;
  contractId: string | null;
  pricingStatus: "draft" | "confirmed";
  zeroPriceReason: string | null;
  payload: CommercialSavePayload;
};

export type AtomicCreateResult =
  | { ok: true; reservationId: string; totalCents: number; snapshotId: string; version: number }
  | { ok: false; code: CommercialPricingErrorCode | "pms_error"; detail?: string };

/** Create reservation + occupants + pricing in ONE transaction (service role). */
export async function createReservationWithPricing(input: AtomicCreateInput): Promise<AtomicCreateResult> {
  const service = createServiceClient();
  if (!service) return { ok: false, code: "pricing_commit_unavailable" };
  const p = input.payload;
  const { data, error } = await (service as any).rpc("pms_create_reservation_with_pricing_internal", {
    p_actor_id: input.actorId,
    p_hotel_id: input.hotelId,
    p_room_id: input.roomId,
    p_status: input.status,
    p_check_in: input.checkIn,
    p_check_out: input.checkOut,
    p_adults: input.adults,
    p_children: input.children,
    p_notes: input.notes,
    p_reservation_type: input.reservationType,
    p_board_type_id: input.boardTypeId,
    p_rate_type_id: input.rateTypeId,
    p_agency_id: input.agencyId,
    p_market_id: input.marketId,
    p_segment_id: input.segmentId,
    p_source_id: input.sourceId,
    p_rate_plan_id: input.ratePlanId,
    p_primary_guest_id: input.primaryGuestId,
    p_guest: input.guest,
    p_additional_guests: input.additionalGuests,
    p_contract_id: input.contractId,
    p_currency: p.currency,
    p_foreign_currency: p.foreignCurrency,
    p_exchange_rate: p.exchangeRate,
    p_exchange_rate_type: p.exchangeRateType,
    p_exchange_rate_date: p.exchangeRateDate,
    p_resolver_version: p.resolverVersion,
    p_pricing_status: input.pricingStatus,
    p_zero_price_reason: input.zeroPriceReason,
    p_snapshot: p.snapshot,
    p_nights: p.nights,
  });
  if (error) {
    const mapped = SQLSTATE_MAP[error.code as string];
    return mapped ? { ok: false, code: mapped } : { ok: false, code: "pms_error", detail: error.code };
  }
  return {
    ok: true,
    reservationId: data.reservation_id,
    totalCents: data.pricing?.total_cents ?? 0,
    snapshotId: data.pricing?.snapshot_id,
    version: data.pricing?.version ?? 1,
  };
}
