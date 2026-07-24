// Shared types for the deterministic commercial pricing resolver.
//
// All money is integer cents. Percentages/exchange rates are bounded numbers.
// Stay semantics are check-in inclusive / check-out exclusive; contract and
// period date ranges are inclusive [start, end] over stay NIGHT dates.

import type {
  AgeBand,
  ChildPricingRule,
  OccupancyPricingRule,
  PromotionRule,
  RateCalendarRow,
  RatePlan,
  RoomType,
  TaxRule,
} from "@/lib/rate-engine/types";

export type ContractStatus = "draft" | "approved" | "active" | "inactive" | "archived";
export type CommissionType = "percent" | "fixed" | "none";
export type ExchangeRateType = "booking_date" | "check_in_date" | "business_date" | "fixed";
export type ChildPricingKind =
  | "free"
  | "fixed"
  | "percent_of_base"
  | "percent_of_adult"
  | "meal_only";

/** Price Code / Rate Code (the evolved rate_plans row — see ADR-001).
 *  Reuses the canonical rate_plans columns (is_refundable etc.); no duplicate
 *  commercial copies exist. */
export type CommercialRatePlan = {
  id: string;
  hotelId: string;
  code: string;
  currency: string;
  priceSource: "hotel_daily" | "contract_daily" | "derived";
  active: boolean;
  b2cVisible: boolean;
  b2bVisible: boolean;
  /** Canonical refundable flag (rate_plans.is_refundable) — not a commercial copy. */
  isRefundable?: boolean | null;
  /** Exchange-rate policy for stays priced on this code. */
  exchangeRateType?: ExchangeRateType | null;
  fixedExchangeRate?: number | string | null;
  /** Legacy single-agency link (deprecated resolver input — kept for shadow). */
  agencyId?: string | null;
};

/** rate_plan_agencies link row. */
export type RatePlanAgencyLink = {
  ratePlanId: string;
  agencyId: string;
  isDefault: boolean;
  priority: number;
  validFrom?: string | null;
  validTo?: string | null;
  active: boolean;
};

/** agency_commercial_profiles defaults consulted by the reservation UI. */
export type AgencyDefaults = {
  agencyId: string;
  defaultRatePlanId?: string | null;
  defaultContractId?: string | null;
  defaultRoomTypeId?: string | null;
  defaultBoardTypeId?: string | null;
  defaultRateTypeId?: string | null;
  defaultMarketId?: string | null;
  defaultSegmentId?: string | null;
  defaultSourceId?: string | null;
  defaultNationality?: string | null;
  defaultCurrency?: string | null;
  allowPublicFallback?: boolean | null;
};

export type CommercialContract = {
  id: string;
  hotelId: string;
  agencyId: string;
  contractCode: string;
  ratePlanId: string;
  rateTypeId?: string | null;
  defaultBoardTypeId?: string | null;
  defaultRoomTypeId?: string | null;
  currency: string;
  marketId?: string | null;
  nationality?: string | null;
  stayStart: string;
  stayEnd: string;
  salesStart?: string | null;
  salesEnd?: string | null;
  status: ContractStatus;
  priority: number;
  commissionType?: CommissionType | null;
  commissionValue?: number | null;
  commissionIncluded?: boolean | null;
  maxCommissionCents?: number | null;
  taxIncluded?: boolean | null;
  fixedPrice?: boolean | null;
  // Contract restrictions (review item 14) — enforced by the resolver, never
  // stored-but-ignored. Weekday masks: bit (ISO dow 1=Mon..7=Sun) minus 1 set =
  // allowed; null/0 = unrestricted.
  stopSell?: boolean | null;
  closedToArrival?: boolean | null;
  closedToDeparture?: boolean | null;
  arrivalWeekdays?: number | null;
  departureWeekdays?: number | null;
  stayWeekdays?: number | null;
  minPersons?: number | null;
  maxPersons?: number | null;
  minStay?: number | null;
  maxStay?: number | null;
  minAdvanceDays?: number | null;
  maxAdvanceDays?: number | null;
  releaseDays?: number | null;
};

export type ContractRatePeriod = {
  id: string;
  contractId: string;
  ratePlanId: string;
  roomTypeId: string;
  boardTypeId?: string | null;
  marketId?: string | null;
  nationality?: string | null;
  salesStart?: string | null;
  salesEnd?: string | null;
  stayStart: string;
  stayEnd: string;
  currency: string;
  priority: number;
  baseOccupancy?: number | null;
  /** Occupancy amounts are NULLABLE: null = not configured (missing). A real 0
   *  is only a legitimate free price when `allowZeroPrice` is true. */
  singleCents: number | null;
  doubleCents: number | null;
  tripleCents: number | null;
  quadCents: number | null;
  extraBedCents: number | null;
  extraAdultCents: number | null;
  allowZeroPrice?: boolean | null;
  isFixed?: boolean | null;
  /** Only 'approved' / 'active' periods may be selected for automatic pricing. */
  approvalStatus?: string | null;
};

export type ContractChildRule = {
  id: string;
  contractId: string;
  ratePlanId?: string | null;
  roomTypeId?: string | null;
  boardTypeId?: string | null;
  ageBandId: string;
  /** 1-based ordinal window this rule covers; null = any ordinal. */
  childOrdinalFrom?: number | null;
  childOrdinalTo?: number | null;
  /** When true the rule only applies with exactly one accompanying adult. */
  singleAdultContext?: boolean | null;
  pricingKind: ChildPricingKind;
  valueCents: number;
  percentage: number;
  appliesPer: "night" | "stay";
  boardIncluded?: boolean | null;
  priority: number;
  active: boolean;
};

/** One exchange-rate observation (contract/foreign currency → hotel currency).
 *  `rate` may be a decimal string (numeric(18,8) from the DB) to stay lossless. */
export type ExchangeRateSnapshot = {
  fromCurrency: string;
  toCurrency: string;
  rate: number | string;
  rateDate: string;
};

/** Normalized contract applicability scope row (review item 10). */
export type AgencyContractScope = {
  contractId: string;
  scopeType: "agency" | "market" | "nationality" | "room_type" | "board" | "rate_type" | "source";
  refId?: string | null;
  refText?: string | null;
  include: boolean;
};

export type BoardSupplement = {
  boardTypeId: string;
  adultCents: number;
  childCents: number;
  includedInPrice: boolean;
};

export type CommercialResolverInput = {
  hotelId: string;
  /** Booking/quote date — drives sales validity + booking-date exchange rate. */
  requestDate: string;
  businessDate?: string | null;
  checkIn: string;
  checkOut: string;
  roomTypeId: string;
  boardTypeId?: string | null;
  rateTypeId?: string | null;
  adults: number;
  childAges: number[];
  nationality?: string | null;
  agencyId?: string | null;
  marketId?: string | null;
  segmentId?: string | null;
  source?: string | null;
  explicitContractId?: string | null;
  explicitRatePlanId?: string | null;
  hotelCurrency: string;
  /** When an agency is present, may generic public plans still be used? */
  allowPublicFallback?: boolean;
};

/** Rate-engine inputs used to price a hotel-daily rate-plan candidate through
 *  the existing `calculateQuote` (review item 10 — no fake zero quote). */
export type RateEngineData = {
  roomType: RoomType;
  ratePlan: RatePlan;
  rateCalendar: RateCalendarRow[];
  ageBands?: AgeBand[];
  childPricingRules?: ChildPricingRule[];
  occupancyPricingRules?: OccupancyPricingRule[];
  promotionRules?: PromotionRule[];
  taxRules?: TaxRule[];
};

export type CommercialResolverData = {
  contracts: CommercialContract[];
  periods: ContractRatePeriod[];
  childRules: ContractChildRule[];
  /** Normalized include/exclude applicability scopes per contract (item 10). */
  contractScopes?: AgencyContractScope[];
  ageBands: AgeBand[];
  ratePlans: CommercialRatePlan[];
  ratePlanAgencies: RatePlanAgencyLink[];
  agencyDefaults?: AgencyDefaults | null;
  boardSupplements?: BoardSupplement[];
  taxRules?: TaxRule[];
  exchangeRates?: ExchangeRateSnapshot[];
  childrenSortedByAge?: boolean;
  /** Optional rate-engine bag keyed by rate_plan id, for hotel-daily pricing. */
  rateEngineByPlanId?: Record<string, RateEngineData>;
};

export type CandidateReasonCode =
  | "explicit_contract"
  | "explicit_rate_plan"
  | "agency_default_contract"
  | "agency_linked_contract"
  | "agency_linked_rate_plan"
  | "generic_public_plan";

export type ResolvedCandidate =
  | { kind: "contract"; tier: number; reason: CandidateReasonCode; contract: CommercialContract }
  | { kind: "rate_plan"; tier: number; reason: CandidateReasonCode; ratePlan: CommercialRatePlan }
  | { kind: "conflict"; contracts: CommercialContract[] }
  | { kind: "invalid_selection"; selection: "contract" | "rate_plan"; reason: string }
  | { kind: "no_price" };

export type RejectedRule = { id: string; kind: string; reason: string };

export type ClassifiedCommercialChild = {
  age: number;
  ordinal: number;
  ageBand: AgeBand;
};

export type NightTrace = {
  date: string;
  periodId: string | null;
  occupancyScenario: string;
  baseCents: number;
  extraAdultCents: number;
  extraBedCents: number;
  childCents: number;
  boardCents: number;
  discountCents: number;
  taxCents: number;
  commissionCents: number;
  foreignFinalCents: number;
  localFinalCents: number;
  childClassifications: {
    age: number;
    ordinal: number;
    ageBand: string;
    ruleId: string | null;
    pricingKind: string | null;
    chargeCents: number;
    boardIncluded: boolean;
  }[];
  appliedRules: { id: string; kind: string; amountCents: number }[];
  rejectedRules: RejectedRule[];
  /** Per-night blocking reasons (missing occupancy/child rate, etc.). */
  restrictions: { code: string; message: string }[];
};

export type CommercialQuoteResult = {
  available: boolean;
  candidate: ResolvedCandidate;
  currency: string;
  hotelCurrency: string;
  exchangeRate: number;
  exchangeRateType: ExchangeRateType;
  exchangeRateDate: string;
  subtotalForeignCents: number;
  discountForeignCents: number;
  taxForeignCents: number;
  commissionForeignCents: number;
  totalForeignCents: number;
  totalLocalCents: number;
  nights: NightTrace[];
  restrictions: { code: string; message: string; date?: string }[];
  trace: {
    agencyId: string | null;
    contractId: string | null;
    ratePlanId: string | null;
    reason: CandidateReasonCode | "no_price" | "conflict" | "invalid_selection";
  };
};
