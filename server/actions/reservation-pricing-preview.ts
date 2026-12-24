/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Authoritative pricing PREVIEW for both reservation flows (quick-create + the
// existing-reservation edit panel). The browser sends only intent (dates, room,
// occupancy + per-slot child ages, agency/contract/price-code/board/market…); the
// server resolves the room type, builds the canonical resolver input, loads ALL
// commercial config, runs the pure resolver and returns a safe, typed preview.
// It never trusts a browser-sent total — the numbers here are computed here.

import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { hotelToday } from "@/lib/front-office/metrics";
import {
  buildReservationPricingInput,
  type PricingOccupant,
} from "@/lib/reservation-pricing/pricing-input";
import { loadCommercialResolverData } from "@/server/reservation-pricing/commercial-data";
import { resolvePrimaryStayNationality } from "@/lib/front-office/pricing-policy";
import { calculateCommercialQuote } from "@/lib/commercial-pricing/night-calc";
import { summarizePricingPreview, type PricingPreview } from "@/lib/reservation-pricing/preview";
import {
  isCommercialPricingError,
  commercialPricingMessage,
  safeCommercialMessage,
  type CommercialPricingErrorCode,
} from "@/lib/commercial-pricing/errors";

export type PreviewOccupant = {
  slotKey: string;
  kind: "adult" | "child";
  ageAtCheckin: number | null;
  dateOfBirth: string | null;
  /** Stay nationality of this slot; adult-0 drives contract scoping. */
  nationality?: string | null;
};

export type PreviewPricingInput = {
  checkIn: string;
  checkOut: string;
  roomId?: string | null;
  roomTypeId?: string | null;
  adults: number;
  children: number;
  occupants: PreviewOccupant[];
  agencyId?: string | null;
  ratePlanId?: string | null;
  contractId?: string | null;
  boardTypeId?: string | null;
  rateTypeId?: string | null;
  marketId?: string | null;
  segmentId?: string | null;
  source?: string | null;
  nationality?: string | null;
};

export type PreviewPricingResult =
  | { ok: true; preview: PricingPreview }
  | { ok: false; code: CommercialPricingErrorCode | "no_hotel" | "error"; message: string; missingChildSlots?: string[] };

async function resolveRoomTypeId(
  supabase: any,
  hotelId: string,
  input: PreviewPricingInput,
): Promise<string | null> {
  if (input.roomTypeId) return input.roomTypeId;
  const roomId = (input.roomId ?? "").trim();
  if (!roomId) return null;
  const { data } = await (supabase.from("rooms" as never) as any)
    .select("room_categories(room_type_id)")
    .eq("hotel_id", hotelId)
    .eq("id", roomId)
    .maybeSingle();
  const cat = Array.isArray(data?.room_categories) ? data?.room_categories[0] : data?.room_categories;
  return cat?.room_type_id ?? null;
}

export async function previewReservationPricing(input: PreviewPricingInput): Promise<PreviewPricingResult> {
  const lang = await getAppLanguage();
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, code: "no_hotel", message: commercialPricingMessage("data_source_error", lang) };
    const supabase = await createClient();

    const roomTypeId = await resolveRoomTypeId(supabase, hotel.id, input);
    const occupants: PricingOccupant[] = input.occupants.map((o) => ({
      slotKey: o.slotKey,
      kind: o.kind,
      ageAtCheckin: o.ageAtCheckin,
      dateOfBirth: o.dateOfBirth,
    }));

    const built = buildReservationPricingInput({
      hotelId: hotel.id,
      hotelCurrency: hotel.currency,
      requestDate: hotelToday(hotel.timezone),
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      roomTypeId,
      adults: input.adults,
      children: input.children,
      occupants,
      agencyId: input.agencyId ?? null,
      ratePlanId: input.ratePlanId ?? null,
      contractId: input.contractId ?? null,
      boardTypeId: input.boardTypeId ?? null,
      rateTypeId: input.rateTypeId ?? null,
      marketId: input.marketId ?? null,
      segmentId: input.segmentId ?? null,
      source: input.source ?? null,
      // The primary occupant's STAY nationality wins; `input.nationality` is the
      // legacy guest-profile fallback.
      nationality: resolvePrimaryStayNationality(
        input.occupants.map((o) => ({ slotKey: o.slotKey, nationality: o.nationality ?? null })),
        input.nationality ?? null,
      ),
    });
    if (!built.ok) {
      return {
        ok: false,
        code: built.code,
        message: commercialPricingMessage(built.code, lang, built.detail),
        missingChildSlots: built.detail.missingChildSlots,
      };
    }

    const data = await loadCommercialResolverData(supabase, hotel.id, input.agencyId ?? null, built.built.input);
    const quote = calculateCommercialQuote(built.built.input, data);
    return { ok: true, preview: summarizePricingPreview(quote) };
  } catch (error) {
    if (isCommercialPricingError(error)) {
      return { ok: false, code: error.code, message: safeCommercialMessage(error, lang) };
    }
    console.error("pms:reservation-pricing-preview-crashed", error);
    return { ok: false, code: "error", message: commercialPricingMessage("data_source_error", lang) };
  }
}
