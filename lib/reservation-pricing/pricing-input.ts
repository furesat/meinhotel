// The ONE canonical reservation → commercial-pricing input builder.
//
// Every automatic pricing path (quick-create, existing-reservation edit, preview)
// derives its `CommercialResolverInput` HERE, so the resolver is always fed the
// same facts computed the same way. Child ages come from the persisted occupant
// context (reservation_occupants: kind='child' + age_at_checkin / date_of_birth),
// NEVER from the bare children count — a child is never silently priced as free.
//
// Pure and DB-agnostic: the server loads the reservation + occupants and hands
// this builder plain facts; it returns either a ready resolver input or a typed,
// slot-named reason the caller surfaces (child_age_missing / room_type_required).

import { ageFromDateOfBirth } from "@/lib/reservation-pricing/child-ages";
import type { CommercialPricingErrorDetail } from "@/lib/commercial-pricing/errors";
import type { CommercialResolverInput } from "@/lib/commercial-pricing/types";

/** One persisted occupant slot as it matters to pricing (kind + resolvable age). */
export type PricingOccupant = {
  slotKey: string;
  kind: "adult" | "child";
  ageAtCheckin: number | null;
  dateOfBirth: string | null;
};

/** The reservation facts (server-loaded) that drive automatic pricing. */
export type ReservationPricingIntent = {
  hotelId: string;
  hotelCurrency: string;
  /** Booking/quote date → sales validity + booking-date exchange rate. */
  requestDate: string;
  businessDate?: string | null;
  checkIn: string;
  checkOut: string;
  /** room_categories.room_type_id of the reservation's room/category. */
  roomTypeId: string | null;
  adults: number;
  children: number;
  /** Persisted occupant context (reservation_occupants), the ONLY child-age source. */
  occupants: PricingOccupant[];
  agencyId?: string | null;
  /** Explicitly selected price code (rate_plans.id) — authoritative override. */
  ratePlanId?: string | null;
  boardTypeId?: string | null;
  rateTypeId?: string | null;
  marketId?: string | null;
  segmentId?: string | null;
  source?: string | null;
  nationality?: string | null;
  /** Explicitly selected contract — fails closed in the resolver if inapplicable. */
  contractId?: string | null;
  allowPublicFallback?: boolean;
  /** Configured fallback child age; only used when the config defines one. */
  fallbackChildAge?: number | null;
};

export type BuiltPricingInput = {
  input: CommercialResolverInput;
  /** Ages in stable slot order (child-0, child-1, …) → ordinal = index + 1. */
  childAges: number[];
  /** Per-slot resolved age, for the snapshot's occupant-age facts + UI. */
  childAgeBySlot: { slotKey: string; age: number }[];
};

export type BuildPricingInputResult =
  | { ok: true; built: BuiltPricingInput }
  | { ok: false; code: "room_type_required" | "child_age_missing"; detail: CommercialPricingErrorDetail };

function validChildAge(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 130;
}

/** Resolve one child slot's age: explicit age → DOB→age → configured fallback. */
function resolveChildAge(occ: PricingOccupant | undefined, checkIn: string, fallback: number | null | undefined): number | null {
  if (occ) {
    if (validChildAge(occ.ageAtCheckin)) return occ.ageAtCheckin as number;
    const fromDob = ageFromDateOfBirth(occ.dateOfBirth, checkIn);
    if (fromDob != null) return fromDob;
  }
  return validChildAge(fallback) ? (fallback as number) : null;
}

/**
 * Build the canonical resolver input, requiring an age for EVERY declared child
 * slot (child-0 … child-{children-1}). A slot without a determinable age blocks
 * with a typed `child_age_missing` naming exactly which slots need an age.
 */
export function buildReservationPricingInput(intent: ReservationPricingIntent): BuildPricingInputResult {
  const roomTypeId = (intent.roomTypeId ?? "").trim();
  if (!roomTypeId) return { ok: false, code: "room_type_required", detail: {} };

  const childCount = Math.max(0, Math.floor(intent.children) || 0);
  const childBySlot = new Map<string, PricingOccupant>();
  for (const occ of intent.occupants) {
    if (occ.kind === "child") childBySlot.set(occ.slotKey, occ);
  }

  const childAges: number[] = [];
  const childAgeBySlot: { slotKey: string; age: number }[] = [];
  const missingChildSlots: string[] = [];
  for (let i = 0; i < childCount; i += 1) {
    const slotKey = `child-${i}`;
    const age = resolveChildAge(childBySlot.get(slotKey), intent.checkIn, intent.fallbackChildAge);
    if (age == null) {
      missingChildSlots.push(slotKey);
      continue;
    }
    childAges.push(age);
    childAgeBySlot.push({ slotKey, age });
  }
  if (missingChildSlots.length > 0) {
    return {
      ok: false,
      code: "child_age_missing",
      detail: { missingChildSlots, missingChildAges: missingChildSlots.length },
    };
  }

  const input: CommercialResolverInput = {
    hotelId: intent.hotelId,
    requestDate: intent.requestDate,
    businessDate: intent.businessDate ?? null,
    checkIn: intent.checkIn,
    checkOut: intent.checkOut,
    roomTypeId,
    boardTypeId: intent.boardTypeId ?? null,
    rateTypeId: intent.rateTypeId ?? null,
    adults: Math.max(1, Math.floor(intent.adults) || 1),
    childAges,
    nationality: intent.nationality ?? null,
    agencyId: intent.agencyId ?? null,
    marketId: intent.marketId ?? null,
    segmentId: intent.segmentId ?? null,
    source: intent.source ?? null,
    explicitContractId: intent.contractId ?? null,
    explicitRatePlanId: intent.ratePlanId ?? null,
    hotelCurrency: intent.hotelCurrency,
    allowPublicFallback: intent.allowPublicFallback,
  };
  return { ok: true, built: { input, childAges, childAgeBySlot } };
}
