/* eslint-disable @typescript-eslint/no-explicit-any */
// THE canonical pricing-commit command. Everything it prices is RELOADED from the
// database here — reservation, room type, occupants + child ages, agency /
// contract / rate plan / board, and the full commercial configuration. The quote
// runs on the server, the save payload is built on the server, and the result is
// persisted through the service-role-only internal RPC.
//
// The browser therefore never submits nights, a snapshot or any monetary amount:
// it submits at most an intent (which reservation, which contract/price code the
// operator explicitly chose, and an approval reason for a free stay). Anything it
// did send about money is simply not read.

import { createServiceClient } from "@/lib/supabase/service";
import { hotelToday } from "@/lib/front-office/metrics";
import { buildReservationPricingInput, type PricingOccupant } from "@/lib/reservation-pricing/pricing-input";
import { loadCommercialResolverData } from "@/server/reservation-pricing/commercial-data";
import { calculateCommercialQuote } from "@/lib/commercial-pricing/night-calc";
import { buildCommercialPricingSave } from "@/lib/reservation-pricing/commercial-save";
import { summarizePricingPreview, type PricingPreview } from "@/lib/reservation-pricing/preview";
import { CommercialPricingError, type CommercialPricingErrorCode } from "@/lib/commercial-pricing/errors";
import { resolvePrimaryStayNationality } from "@/lib/front-office/pricing-policy";

/** Reservation + occupant facts, reloaded from the database (never from a form). */
export type ReloadedReservationPricingFacts = {
  reservationId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  roomTypeId: string | null;
  agencyId: string | null;
  ratePlanId: string | null;
  boardTypeId: string | null;
  rateTypeId: string | null;
  marketId: string | null;
  segmentId: string | null;
  sourceId: string | null;
  nationality: string | null;
  occupants: PricingOccupant[];
  snapshotVersion: number;
};

const RESERVATION_COLS =
  "id, hotel_id, room_id, check_in, check_out, adults, children, agency_id, rate_plan_id, board_type_id, rate_type_id, market_id, segment_id, source_id, primary_guest_id";

/** Reload every pricing-relevant fact for one reservation from the database. */
export async function reloadReservationPricingFacts(
  supabase: any,
  hotelId: string,
  reservationId: string,
): Promise<ReloadedReservationPricingFacts | null> {
  const { data: reservation } = await (supabase.from("reservations" as never) as any)
    .select(RESERVATION_COLS)
    .eq("hotel_id", hotelId)
    .eq("id", reservationId)
    .maybeSingle();
  if (!reservation) return null;

  // Room type via the room's category bridge (room_categories.room_type_id).
  let roomTypeId: string | null = null;
  if (reservation.room_id) {
    const { data: room } = await (supabase.from("rooms" as never) as any)
      .select("room_categories(room_type_id)")
      .eq("hotel_id", hotelId)
      .eq("id", reservation.room_id)
      .maybeSingle();
    const cat = Array.isArray(room?.room_categories) ? room?.room_categories[0] : room?.room_categories;
    roomTypeId = cat?.room_type_id ?? null;
  }

  // Authoritative occupant context — the ONLY child-age source.
  const { data: occRows } = await (supabase.from("reservation_occupants" as never) as any)
    .select("slot_key, kind, role, age_at_checkin, date_of_birth, nationality")
    .eq("hotel_id", hotelId)
    .eq("reservation_id", reservationId);
  const occRowList = (occRows ?? []) as any[];
  const occupants: PricingOccupant[] = occRowList.map((o) => ({
    slotKey: o.slot_key,
    kind: o.kind,
    ageAtCheckin: o.age_at_checkin ?? null,
    dateOfBirth: o.date_of_birth ?? null,
  }));

  // Contract scoping uses the STAY nationality from reservation_occupants
  // (adult-0). The guest profile is consulted only as a legacy fallback for
  // reservations that predate occupant context.
  let profileNationality: string | null = null;
  if (reservation.primary_guest_id) {
    const { data: guest } = await (supabase.from("guests" as never) as any)
      .select("nationality")
      .eq("hotel_id", hotelId)
      .eq("id", reservation.primary_guest_id)
      .maybeSingle();
    profileNationality = guest?.nationality ?? null;
  }
  const nationality = resolvePrimaryStayNationality(
    occRowList.map((o) => ({ slotKey: o.slot_key, role: o.role ?? null, nationality: o.nationality ?? null })),
    profileNationality,
  );

  const { data: pricingRow } = await (supabase.from("reservation_pricing" as never) as any)
    .select("snapshot_version")
    .eq("hotel_id", hotelId)
    .eq("reservation_id", reservationId)
    .maybeSingle();

  return {
    reservationId,
    checkIn: reservation.check_in,
    checkOut: reservation.check_out,
    adults: Number(reservation.adults) || 1,
    children: Number(reservation.children) || 0,
    roomTypeId,
    agencyId: reservation.agency_id ?? null,
    ratePlanId: reservation.rate_plan_id ?? null,
    boardTypeId: reservation.board_type_id ?? null,
    rateTypeId: reservation.rate_type_id ?? null,
    marketId: reservation.market_id ?? null,
    segmentId: reservation.segment_id ?? null,
    sourceId: reservation.source_id ?? null,
    nationality,
    occupants,
    snapshotVersion: Number(pricingRow?.snapshot_version ?? 0),
  };
}

export type ResolvedServerQuote = {
  preview: PricingPreview;
  payload: ReturnType<typeof buildCommercialPricingSave>;
};

/**
 * Resolve the authoritative quote for already-reloaded facts. Throws a typed
 * CommercialPricingError the caller maps to a safe TR/DE/EN message.
 */
export async function resolveServerQuote(
  supabase: any,
  hotel: { id: string; currency: string; timezone?: string | null },
  facts: ReloadedReservationPricingFacts,
  explicitContractId: string | null,
): Promise<ResolvedServerQuote> {
  const built = buildReservationPricingInput({
    hotelId: hotel.id,
    hotelCurrency: hotel.currency,
    requestDate: hotelToday(hotel.timezone ?? "UTC"),
    checkIn: facts.checkIn,
    checkOut: facts.checkOut,
    roomTypeId: facts.roomTypeId,
    adults: facts.adults,
    children: facts.children,
    occupants: facts.occupants,
    agencyId: facts.agencyId,
    ratePlanId: facts.ratePlanId,
    contractId: explicitContractId,
    boardTypeId: facts.boardTypeId,
    rateTypeId: facts.rateTypeId,
    marketId: facts.marketId,
    segmentId: facts.segmentId,
    source: facts.sourceId,
    nationality: facts.nationality,
    // No fallback age on the trusted path: an age must come from the occupants.
    fallbackChildAge: null,
  });
  if (!built.ok) throw new CommercialPricingError(built.code, built.detail);

  const data = await loadCommercialResolverData(supabase, hotel.id, facts.agencyId, built.built.input);
  const quote = calculateCommercialQuote(built.built.input, data);
  if (!quote.available) {
    throw new CommercialPricingError("quote_unavailable", {
      restrictions: quote.restrictions.map((r) => r.code),
    });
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
  PT401: "data_source_error",
  PT403: "contract_invalid",
  PT404: "pricing_not_found",
  PT422: "invalid_night_payload",
  PT423: "pricing_posted_locked",
  PT428: "pricing_update_conflict",
  PT429: "zero_price_approval_required",
  PT432: "pricing_posted_locked",
};

export type CommitPricingResult =
  | { ok: true; reservationPricingId: string; snapshotId: string; version: number; totalCents: number; fingerprint: string }
  | { ok: false; code: CommercialPricingErrorCode };

/**
 * Persist a server-resolved quote through the service-role-only internal RPC.
 * Requires SUPABASE_SERVICE_ROLE_KEY: the trusted path is deliberately NOT
 * reachable with an ordinary authenticated session, so a browser cannot call it.
 */
export async function commitServerQuote(input: {
  actorId: string;
  hotelId: string;
  reservationId: string;
  expectedVersion: number;
  contractId: string | null;
  pricingStatus: "draft" | "confirmed";
  zeroPriceReason?: string | null;
  payload: ResolvedServerQuote["payload"];
}): Promise<CommitPricingResult> {
  const service = createServiceClient();
  if (!service) return { ok: false, code: "pricing_commit_unavailable" };
  const p = input.payload;
  const { data, error } = await (service as any).rpc("pms_commit_reservation_pricing_internal", {
    p_actor_id: input.actorId,
    p_hotel_id: input.hotelId,
    p_reservation_id: input.reservationId,
    p_expected_version: input.expectedVersion,
    p_agency_id: p.agencyId,
    p_contract_id: input.contractId,
    p_rate_plan_id: p.ratePlanId,
    p_currency: p.currency,
    p_foreign_currency: p.foreignCurrency,
    p_exchange_rate: p.exchangeRate,
    p_exchange_rate_type: p.exchangeRateType,
    p_exchange_rate_date: p.exchangeRateDate,
    p_resolver_version: p.resolverVersion,
    p_pricing_status: input.pricingStatus,
    p_zero_price_reason: input.zeroPriceReason ?? null,
    p_snapshot: p.snapshot,
    p_nights: p.nights,
  });
  if (error) return { ok: false, code: SQLSTATE_MAP[error.code as string] ?? "data_source_error" };
  return {
    ok: true,
    reservationPricingId: data.reservation_pricing_id,
    snapshotId: data.snapshot_id,
    version: data.version,
    totalCents: data.total_cents,
    fingerprint: data.calculation_fingerprint,
  };
}
