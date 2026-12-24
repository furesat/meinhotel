/* eslint-disable @typescript-eslint/no-explicit-any */
// The trusted server layer that loads ALL commercial pricing configuration for a
// hotel and hands it to the pure resolver (lib/commercial-pricing). The browser
// never loads this and never computes price from it — a preview/save action calls
// this loader, then `calculateCommercialQuote`, so the selection + maths are
// always server-owned (docs/commercial-pricing-architecture.md §4).
//
// Every commercial table is newer than the generated Supabase types, so rows are
// read through the untyped `(from("x" as never) as any)` escape and mapped to the
// resolver's camelCase types here — one place, one mapping. Missing tables (a
// hotel on an older migration) degrade to empty configuration (→ no_price / public
// plan) rather than throwing.

import { fetchAllRows } from "@/lib/supabase/fetch-all";
import type {
  AgencyContractScope,
  AgencyDefaults,
  BoardSupplement,
  CommercialContract,
  CommercialRatePlan,
  CommercialResolverData,
  ContractChildRule,
  ContractRatePeriod,
  RateEngineData,
  RatePlanAgencyLink,
} from "@/lib/commercial-pricing/types";
import type { AgeBand, TaxRule } from "@/lib/rate-engine/types";

type Supabase = any;

async function safeSelect<T>(query: Promise<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  try {
    const { data } = await query;
    return (data ?? []) as T[];
  } catch {
    return [];
  }
}

function mapContract(r: any): CommercialContract {
  return {
    id: r.id,
    hotelId: r.hotel_id,
    agencyId: r.agency_id,
    contractCode: r.contract_code,
    ratePlanId: r.contract_rate_plan_id,
    rateTypeId: r.rate_type_id ?? null,
    defaultBoardTypeId: r.default_board_type_id ?? null,
    defaultRoomTypeId: r.default_room_type_id ?? null,
    currency: r.currency,
    marketId: r.market_id ?? null,
    nationality: r.nationality ?? null,
    stayStart: r.stay_start,
    stayEnd: r.stay_end,
    salesStart: r.sales_start ?? null,
    salesEnd: r.sales_end ?? null,
    status: r.status,
    priority: r.priority ?? 100,
    commissionType: r.commission_type ?? null,
    commissionValue: r.commission_value ?? null,
    commissionIncluded: r.commission_included ?? null,
    maxCommissionCents: r.max_commission_cents ?? null,
    taxIncluded: r.tax_included ?? null,
    fixedPrice: r.fixed_price ?? null,
    stopSell: r.stop_sell ?? null,
    closedToArrival: r.closed_to_arrival ?? null,
    closedToDeparture: r.closed_to_departure ?? null,
    arrivalWeekdays: r.arrival_weekdays ?? null,
    departureWeekdays: r.departure_weekdays ?? null,
    stayWeekdays: r.stay_weekdays ?? null,
    minPersons: r.min_persons ?? null,
    maxPersons: r.max_persons ?? null,
    minStay: r.min_stay ?? null,
    maxStay: r.max_stay ?? null,
    minAdvanceDays: r.min_advance_days ?? null,
    maxAdvanceDays: r.max_advance_days ?? null,
    releaseDays: r.release_days ?? null,
  };
}

function mapPeriod(r: any): ContractRatePeriod {
  return {
    id: r.id,
    contractId: r.contract_id,
    ratePlanId: r.rate_plan_id,
    roomTypeId: r.room_type_id,
    boardTypeId: r.board_type_id ?? null,
    marketId: r.market_id ?? null,
    nationality: r.nationality ?? null,
    salesStart: r.sales_start ?? null,
    salesEnd: r.sales_end ?? null,
    stayStart: r.stay_start,
    stayEnd: r.stay_end,
    currency: r.currency,
    priority: r.priority ?? 100,
    baseOccupancy: r.base_occupancy ?? null,
    singleCents: r.single_cents ?? null,
    doubleCents: r.double_cents ?? null,
    tripleCents: r.triple_cents ?? null,
    quadCents: r.quad_cents ?? null,
    extraBedCents: r.extra_bed_cents ?? null,
    extraAdultCents: r.extra_adult_cents ?? null,
    allowZeroPrice: r.allow_zero_price ?? null,
    isFixed: r.is_fixed ?? null,
    approvalStatus: r.approval_status ?? null,
  };
}

function mapChildRule(r: any): ContractChildRule {
  return {
    id: r.id,
    contractId: r.contract_id,
    ratePlanId: r.rate_plan_id ?? null,
    roomTypeId: r.room_type_id ?? null,
    boardTypeId: r.board_type_id ?? null,
    ageBandId: r.age_band_id,
    childOrdinalFrom: r.child_ordinal_from ?? null,
    childOrdinalTo: r.child_ordinal_to ?? null,
    singleAdultContext: r.single_adult_context ?? null,
    pricingKind: r.pricing_kind,
    valueCents: r.value_cents ?? 0,
    percentage: Number(r.percentage ?? 0),
    appliesPer: r.applies_per ?? "night",
    boardIncluded: r.board_included ?? null,
    priority: r.priority ?? 100,
    active: r.active ?? true,
  };
}

function mapRatePlan(r: any): CommercialRatePlan {
  return {
    id: r.id,
    hotelId: r.hotel_id,
    code: r.code,
    currency: r.currency ?? "EUR",
    priceSource: r.price_source ?? "hotel_daily",
    active: r.active ?? true,
    b2cVisible: r.b2c_visible ?? true,
    b2bVisible: r.b2b_visible ?? true,
    isRefundable: r.is_refundable ?? null,
    exchangeRateType: r.exchange_rate_type ?? null,
    fixedExchangeRate: r.fixed_exchange_rate ?? null,
    agencyId: r.agency_id ?? null,
  };
}

function mapAgeBand(r: any): AgeBand {
  return {
    id: r.id,
    name: r.name,
    min_age: r.min_age,
    max_age: r.max_age,
    guest_type: r.guest_type,
    counts_as_occupant: r.counts_as_occupant ?? true,
    counts_as_adult: r.counts_as_adult ?? false,
    sort_order: r.sort_order ?? null,
  };
}

function mapTaxRule(r: any): TaxRule {
  return {
    id: r.id,
    name: r.name,
    tax_type: r.tax_type,
    value: r.value,
    applies_to: r.applies_to ?? "TOTAL",
    min_age: r.min_age ?? null,
    max_age: r.max_age ?? null,
    included_in_price: r.included_in_price ?? true,
    active: r.active ?? true,
  };
}

/** The stay to be priced; its nights select the hotel's own daily rates. */
export type PricedStay = { roomTypeId: string; checkIn: string; checkOut: string };

/**
 * The hotel's own daily rates per rate plan. Most hotels have no agency
 * contract at all, so without these no ordinary reservation gets a price.
 */
async function loadDailyRates(
  supabase: Supabase,
  hotelId: string,
  stay: PricedStay,
  ratePlans: any[],
): Promise<Record<string, RateEngineData>> {
  const [roomTypes, calendar, childRules, occupancyRules, promotions] = await Promise.all([
    safeSelect<any>((supabase.from("room_types" as never) as any).select("*").eq("hotel_id", hotelId).eq("id", stay.roomTypeId)),
    safeSelect<any>(fetchAllRows((from, to) => (supabase.from("rate_calendar" as never) as any).select("*").eq("hotel_id", hotelId).eq("room_type_id", stay.roomTypeId).gte("date", stay.checkIn).lt("date", stay.checkOut).order("id").range(from, to))),
    safeSelect<any>(fetchAllRows((from, to) => (supabase.from("child_pricing_rules" as never) as any).select("*").eq("hotel_id", hotelId).eq("active", true).order("id").range(from, to))),
    safeSelect<any>((supabase.from("occupancy_pricing_rules" as never) as any).select("*").eq("hotel_id", hotelId).eq("room_type_id", stay.roomTypeId).eq("active", true)),
    safeSelect<any>((supabase.from("promotion_rules" as never) as any).select("*").eq("hotel_id", hotelId).eq("active", true)),
  ]);
  const roomType = roomTypes[0];
  if (!roomType) return {};
  const ofPlan = (rows: any[], planId: string) => rows.filter((row) => row.rate_plan_id === planId);
  return Object.fromEntries(ratePlans.map((plan) => [plan.id, {
    roomType,
    ratePlan: plan,
    rateCalendar: ofPlan(calendar, plan.id),
    childPricingRules: ofPlan(childRules, plan.id),
    occupancyPricingRules: ofPlan(occupancyRules, plan.id),
    promotionRules: promotions,
  }]));
}

/**
 * Load the full commercial configuration for one hotel (+ the agency's defaults
 * when an agency is in play). Hotel-scoped via the RLS client; every source
 * degrades to empty on a missing table so an un-migrated hotel prices via public
 * plans instead of erroring.
 */
export async function loadCommercialResolverData(
  supabase: Supabase,
  hotelId: string,
  agencyId: string | null,
  stay: PricedStay,
): Promise<CommercialResolverData> {
  const [contracts, periods, childRules, scopes, ageBands, ratePlans, ratePlanAgencies, boardTypes, taxRules] =
    await Promise.all([
      safeSelect<any>((supabase.from("agency_contracts" as never) as any).select("*").eq("hotel_id", hotelId)),
      safeSelect<any>(fetchAllRows((from, to) => (supabase.from("contract_rate_periods" as never) as any).select("*").eq("hotel_id", hotelId).order("id").range(from, to))),
      safeSelect<any>(fetchAllRows((from, to) => (supabase.from("contract_child_price_rules" as never) as any).select("*").eq("hotel_id", hotelId).order("id").range(from, to))),
      safeSelect<any>((supabase.from("agency_contract_scopes" as never) as any).select("*").eq("hotel_id", hotelId)),
      safeSelect<any>((supabase.from("age_bands" as never) as any).select("*").eq("hotel_id", hotelId)),
      safeSelect<any>((supabase.from("rate_plans" as never) as any).select("*").eq("hotel_id", hotelId)),
      safeSelect<any>((supabase.from("rate_plan_agencies" as never) as any).select("*").eq("hotel_id", hotelId)),
      safeSelect<any>((supabase.from("board_types" as never) as any).select("id, adult_extra_price_cents, child_extra_price_cents").eq("hotel_id", hotelId)),
      safeSelect<any>((supabase.from("tax_rules" as never) as any).select("*").eq("hotel_id", hotelId).eq("active", true)),
    ]);

  const rateEngineByPlanId = await loadDailyRates(supabase, hotelId, stay, ratePlans);

  let agencyDefaults: AgencyDefaults | null = null;
  if (agencyId) {
    const rows = await safeSelect<any>(
      (supabase.from("agency_commercial_profiles" as never) as any).select("*").eq("hotel_id", hotelId).eq("agency_id", agencyId),
    );
    const p = rows[0];
    if (p) {
      agencyDefaults = {
        agencyId,
        defaultRatePlanId: p.default_rate_plan_id ?? null,
        defaultContractId: p.default_contract_id ?? null,
        defaultRoomTypeId: p.default_room_type_id ?? null,
        defaultBoardTypeId: p.default_board_type_id ?? null,
        defaultRateTypeId: p.default_rate_type_id ?? null,
        defaultMarketId: p.default_market_id ?? null,
        defaultSegmentId: p.default_segment_id ?? null,
        defaultSourceId: p.default_source_id ?? null,
        defaultNationality: p.default_nationality ?? null,
        defaultCurrency: p.default_currency ?? null,
        allowPublicFallback: p.allow_public_fallback ?? null,
      };
    }
  }

  const boardSupplements: BoardSupplement[] = boardTypes.map((b) => ({
    boardTypeId: b.id,
    adultCents: b.adult_extra_price_cents ?? 0,
    childCents: b.child_extra_price_cents ?? 0,
    includedInPrice: false,
  }));

  return {
    contracts: contracts.map(mapContract),
    periods: periods.map(mapPeriod),
    childRules: childRules.map(mapChildRule),
    contractScopes: (scopes as any[]).map((s) => ({
      contractId: s.contract_id,
      scopeType: s.scope_type,
      refId: s.ref_id ?? null,
      refText: s.ref_text ?? null,
      include: s.include ?? true,
    })) as AgencyContractScope[],
    ageBands: ageBands.map(mapAgeBand),
    ratePlans: ratePlans.map(mapRatePlan),
    ratePlanAgencies: (ratePlanAgencies as any[]).map(
      (l): RatePlanAgencyLink => ({
        ratePlanId: l.rate_plan_id,
        agencyId: l.agency_id,
        isDefault: l.is_default ?? false,
        priority: l.priority ?? 100,
        validFrom: l.valid_from ?? null,
        validTo: l.valid_to ?? null,
        active: l.active ?? true,
      }),
    ),
    agencyDefaults,
    boardSupplements,
    taxRules: taxRules.map(mapTaxRule),
    exchangeRates: [],
    rateEngineByPlanId,
    childrenSortedByAge: false,
  };
}
