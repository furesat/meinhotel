/* eslint-disable @typescript-eslint/no-explicit-any */
// Thin trusted-save wrapper over save_reservation_commercial_pricing. The RPC
// recomputes the authoritative total from the server-built nights and freezes the
// snapshot; here we just marshal the payload and map the typed SQLSTATE outcomes
// to safe CommercialPricingErrorCode values (never a raw DB message).

import type { CommercialPricingErrorCode } from "@/lib/commercial-pricing/errors";
import type { CommercialSavePayload } from "@/lib/reservation-pricing/commercial-save";

const SQLSTATE_MAP: Record<string, CommercialPricingErrorCode> = {
  PT428: "pricing_update_conflict",
  PT429: "zero_price_approval_required",
  PT404: "pricing_not_found",
  PT422: "invalid_night_payload",
};

export type SaveCommercialPricingInput = {
  hotelId: string;
  reservationId: string;
  /** reservation_pricing.updated_at the caller loaded (null on the first save). */
  expectedUpdatedAt: string | null;
  pricingStatus: "draft" | "confirmed";
  /** Non-empty authorizes a legitimate zero-total (free) price. */
  zeroPriceReason?: string | null;
  payload: CommercialSavePayload;
};

export type SaveCommercialPricingResult =
  | { ok: true; reservationPricingId: string; totalCents: number; updatedAt: string; fingerprint: string; zeroPrice: boolean }
  | { ok: false; code: CommercialPricingErrorCode };

export async function saveReservationCommercialPricing(
  supabase: any,
  input: SaveCommercialPricingInput,
): Promise<SaveCommercialPricingResult> {
  const p = input.payload;
  const { data, error } = await supabase.rpc("save_reservation_commercial_pricing", {
    p_hotel_id: input.hotelId,
    p_reservation_id: input.reservationId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_agency_id: p.agencyId,
    p_contract_id: p.contractId,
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
  if (error) {
    return { ok: false, code: SQLSTATE_MAP[error.code as string] ?? "data_source_error" };
  }
  return {
    ok: true,
    reservationPricingId: data.reservation_pricing_id,
    totalCents: data.total_cents,
    updatedAt: data.updated_at,
    fingerprint: data.calculation_fingerprint,
    zeroPrice: Boolean(data.zero_price),
  };
}
