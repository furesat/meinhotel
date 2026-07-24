// Per-night commercial calculation + top-level quote orchestration. Given a
// resolved contract, each stay date is priced from its contract-rate period:
// occupancy scenario, extra adult/bed, child matrix, board supplement, tax,
// commission and currency — emitting an explainable trace.

import { listStayNights } from "@/lib/rate-engine/date-utils";
import type { TaxRule } from "@/lib/rate-engine/types";
import {
  classifyContractChildren,
  childChargeCents,
  resolveChildRule,
} from "@/lib/commercial-pricing/child-matrix";
import { convertCents, resolveExchangeRate } from "@/lib/commercial-pricing/currency";
import { CommercialPricingError } from "@/lib/commercial-pricing/errors";
import { resolveCommercialCandidate } from "@/lib/commercial-pricing/resolver";
import type {
  ClassifiedCommercialChild,
  CommercialContract,
  CommercialQuoteResult,
  CommercialResolverData,
  CommercialResolverInput,
  ContractRatePeriod,
  ExchangeRateType,
  NightTrace,
} from "@/lib/commercial-pricing/types";

const n = (v: number | null | undefined) => Number(v ?? 0);
const pct = (cents: number, percent: number) => Math.round((cents * percent) / 100);

function withinRange(date: string, start?: string | null, end?: string | null): boolean {
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

/**
 * Choose the contract-rate period covering `date` for the requested room/board/
 * market/nationality. Deterministic: filter by hard scope, then most specific
 * (board/market/nationality exact) wins, then priority, then a stable id. When
 * two survivors tie on specificity AND priority the rows genuinely overlap —
 * surfaced as a `pricing_conflict` rather than an arbitrary pick.
 */
export function selectPeriodForDate(
  periods: ContractRatePeriod[],
  contract: CommercialContract,
  date: string,
  input: CommercialResolverInput,
): ContractRatePeriod | null {
  const eligible = periods.filter((p) => {
    if (p.contractId !== contract.id) return false;
    if (p.roomTypeId !== input.roomTypeId) return false;
    if (p.boardTypeId && input.boardTypeId && p.boardTypeId !== input.boardTypeId) return false;
    if (p.marketId && input.marketId && p.marketId !== input.marketId) return false;
    if (p.nationality && input.nationality && p.nationality !== input.nationality) return false;
    if (!withinRange(date, p.stayStart, p.stayEnd)) return false;
    if (!withinRange(input.requestDate, p.salesStart, p.salesEnd)) return false;
    return true;
  });
  if (eligible.length === 0) return null;
  const specificity = (p: ContractRatePeriod) =>
    (p.boardTypeId ? 1 : 0) + (p.marketId ? 1 : 0) + (p.nationality ? 1 : 0);
  const ranked = [...eligible].sort(
    (a, b) => specificity(b) - specificity(a) || b.priority - a.priority || a.id.localeCompare(b.id),
  );
  const top = ranked[0];
  const tie = ranked.filter((p) => specificity(p) === specificity(top) && p.priority === top.priority);
  if (tie.length > 1) {
    throw new CommercialPricingError("pricing_conflict", { reason: `period_overlap:${date}` });
  }
  return top;
}

export function occupancyBase(period: ContractRatePeriod, adults: number): {
  baseCents: number;
  extraAdultCents: number;
  scenario: string;
} {
  const a = Math.max(0, Math.floor(adults));
  if (a <= 1) return { baseCents: period.singleCents, extraAdultCents: 0, scenario: "single" };
  if (a === 2) return { baseCents: period.doubleCents, extraAdultCents: 0, scenario: "double" };
  if (a === 3) return { baseCents: period.tripleCents, extraAdultCents: 0, scenario: "triple" };
  if (a === 4) return { baseCents: period.quadCents, extraAdultCents: 0, scenario: "quad" };
  return { baseCents: period.quadCents, extraAdultCents: (a - 4) * period.extraAdultCents, scenario: `quad+${a - 4}` };
}

function taxForNight(taxRules: TaxRule[], nightNet: number, persons: number, isFirstNight: boolean): number {
  return taxRules.reduce((sum, rule) => {
    if (!rule.active || rule.included_in_price) return sum;
    switch (rule.tax_type) {
      case "PERCENTAGE":
        return sum + pct(nightNet, Number(rule.value));
      case "FIXED_PER_ROOM_PER_NIGHT":
        return sum + Math.round(Number(rule.value));
      case "FIXED_PER_PERSON_PER_NIGHT":
        return sum + Math.round(Number(rule.value)) * persons;
      case "FIXED_PER_STAY":
        return sum + (isFirstNight ? Math.round(Number(rule.value)) : 0);
      default:
        return sum;
    }
  }, 0);
}

function commissionForNight(contract: CommercialContract, accommodationCents: number): number {
  const type = contract.commissionType ?? "none";
  if (type === "none") return 0;
  if (type === "percent") return Math.max(0, pct(accommodationCents, n(contract.commissionValue)));
  if (type === "fixed") return Math.max(0, Math.round(n(contract.commissionValue)));
  return 0;
}

/** Price a single stay night from a contract period. Pure + fully traced. */
export function calculateContractNight(config: {
  date: string;
  isFirstNight: boolean;
  contract: CommercialContract;
  period: ContractRatePeriod;
  adults: number;
  children: ClassifiedCommercialChild[];
  childRules: CommercialResolverData["childRules"];
  input: CommercialResolverInput;
  boardSupplements?: CommercialResolverData["boardSupplements"];
  taxRules?: TaxRule[];
  exchangeRate: number;
}): NightTrace {
  const { period, adults, contract } = config;
  const occ = occupancyBase(period, adults);
  const adultUnit = period.extraAdultCents || (adults > 0 ? Math.round(occ.baseCents / Math.max(1, Math.min(adults, 4))) : 0);

  const childClassifications: NightTrace["childClassifications"] = [];
  let childCents = 0;
  for (const child of config.children) {
    const rule = resolveChildRule(config.childRules, child, {
      adults,
      ratePlanId: contract.ratePlanId,
      roomTypeId: period.roomTypeId,
      boardTypeId: period.boardTypeId ?? config.input.boardTypeId ?? null,
    });
    const charge = childChargeCents(rule, { baseCents: occ.baseCents, adultUnitCents: adultUnit });
    childCents += charge;
    childClassifications.push({
      age: child.age,
      ordinal: child.ordinal,
      ageBand: child.ageBand.name,
      ruleId: rule?.id ?? null,
      pricingKind: rule?.pricingKind ?? null,
      chargeCents: charge,
      boardIncluded: rule?.boardIncluded === true,
    });
  }

  // Board supplement (added only when a supplement exists and is not included).
  const supplement = (config.boardSupplements ?? []).find(
    (b) => b.boardTypeId === (period.boardTypeId ?? config.input.boardTypeId),
  );
  let boardCents = 0;
  if (supplement && !supplement.includedInPrice) {
    const boardChildren = childClassifications.filter((c) => !c.boardIncluded && c.ageBand.toLowerCase() !== "infant").length;
    boardCents = supplement.adultCents * adults + supplement.childCents * boardChildren;
  }

  const accommodation = occ.baseCents + occ.extraAdultCents + childCents + boardCents;
  const discountCents = 0; // Phase 4 adjustments not yet wired.
  const net = Math.max(0, accommodation - discountCents);
  const persons = adults + config.children.length;
  const taxCents = taxForNight(config.taxRules ?? [], net, persons, config.isFirstNight);
  const commissionCents = commissionForNight(contract, accommodation);
  const foreignFinal = net + taxCents;
  const localFinal = convertCents(foreignFinal, config.exchangeRate);

  return {
    date: config.date,
    periodId: period.id,
    occupancyScenario: occ.scenario,
    baseCents: occ.baseCents,
    extraAdultCents: occ.extraAdultCents,
    extraBedCents: 0,
    childCents,
    boardCents,
    discountCents,
    taxCents,
    commissionCents,
    foreignFinalCents: foreignFinal,
    localFinalCents: localFinal,
    childClassifications,
    appliedRules: [
      { id: period.id, kind: "CONTRACT_RATE", amountCents: occ.baseCents },
      ...(occ.extraAdultCents ? [{ id: period.id, kind: "EXTRA_ADULT", amountCents: occ.extraAdultCents }] : []),
      ...(childCents ? [{ id: contract.id, kind: "CHILD_MATRIX", amountCents: childCents }] : []),
      ...(boardCents ? [{ id: supplement?.boardTypeId ?? "board", kind: "BOARD", amountCents: boardCents }] : []),
      ...(taxCents ? [{ id: "tax", kind: "TAX", amountCents: taxCents }] : []),
    ],
    rejectedRules: [],
  };
}

/**
 * End-to-end commercial quote: resolve the candidate, then (for a contract
 * candidate) price every night with currency conversion + a full trace. Rate-
 * plan tiers return the candidate with `available=true` and delegate nightly
 * pricing to the hotel-daily rate engine (out of this function's scope);
 * conflict / no-price return `available=false` with the reason.
 */
export function calculateCommercialQuote(
  input: CommercialResolverInput,
  data: CommercialResolverData,
): CommercialQuoteResult {
  const candidate = resolveCommercialCandidate(input, data);

  const emptyRates = { exchangeRate: 1, exchangeRateType: "booking_date" as ExchangeRateType, exchangeRateDate: input.requestDate };

  if (candidate.kind === "conflict") {
    return {
      available: false,
      candidate,
      currency: input.hotelCurrency,
      hotelCurrency: input.hotelCurrency,
      ...emptyRates,
      subtotalForeignCents: 0,
      discountForeignCents: 0,
      taxForeignCents: 0,
      commissionForeignCents: 0,
      totalForeignCents: 0,
      totalLocalCents: 0,
      nights: [],
      restrictions: [{ code: "PRICING_CONFLICT", message: "Multiple equal candidates." }],
      trace: { agencyId: input.agencyId ?? null, contractId: null, ratePlanId: null, reason: "conflict" },
    };
  }

  if (candidate.kind === "no_price") {
    return {
      available: false,
      candidate,
      currency: input.hotelCurrency,
      hotelCurrency: input.hotelCurrency,
      ...emptyRates,
      subtotalForeignCents: 0,
      discountForeignCents: 0,
      taxForeignCents: 0,
      commissionForeignCents: 0,
      totalForeignCents: 0,
      totalLocalCents: 0,
      nights: [],
      restrictions: [{ code: "NO_PRICE", message: "No valid commercial price." }],
      trace: { agencyId: input.agencyId ?? null, contractId: null, ratePlanId: null, reason: "no_price" },
    };
  }

  if (candidate.kind === "rate_plan") {
    return {
      available: true,
      candidate,
      currency: candidate.ratePlan.currency,
      hotelCurrency: input.hotelCurrency,
      ...emptyRates,
      subtotalForeignCents: 0,
      discountForeignCents: 0,
      taxForeignCents: 0,
      commissionForeignCents: 0,
      totalForeignCents: 0,
      totalLocalCents: 0,
      nights: [],
      restrictions: [{ code: "USE_HOTEL_RATE_ENGINE", message: "Priced via hotel daily rates." }],
      trace: { agencyId: input.agencyId ?? null, contractId: null, ratePlanId: candidate.ratePlan.id, reason: candidate.reason },
    };
  }

  // Contract candidate — full nightly pricing.
  const contract = candidate.contract;
  const rateType: ExchangeRateType = "booking_date";
  const fx = resolveExchangeRate(input, {
    foreignCurrency: contract.currency,
    rateType,
    rates: data.exchangeRates,
  });
  if (!fx) throw new CommercialPricingError("currency_invalid", { source: `${contract.currency}->${input.hotelCurrency}` });

  const children = classifyContractChildren(data.ageBands, input.childAges, {
    sortByAge: data.childrenSortedByAge === true,
  });

  const nightsDates = listStayNights(input.checkIn, input.checkOut);
  const restrictions: CommercialQuoteResult["restrictions"] = [];
  const nights: NightTrace[] = [];
  for (let i = 0; i < nightsDates.length; i += 1) {
    const date = nightsDates[i];
    const period = selectPeriodForDate(data.periods, contract, date, input);
    if (!period) {
      restrictions.push({ code: "NO_CONTRACT_RATE", message: `No contract rate for ${date}.`, date });
      continue;
    }
    nights.push(
      calculateContractNight({
        date,
        isFirstNight: i === 0,
        contract,
        period,
        adults: input.adults,
        children,
        childRules: data.childRules,
        input,
        boardSupplements: data.boardSupplements,
        taxRules: data.taxRules,
        exchangeRate: fx.rate,
      }),
    );
  }

  const sum = (pick: (t: NightTrace) => number) => nights.reduce((acc, t) => acc + pick(t), 0);
  const totalForeign = sum((t) => t.foreignFinalCents);

  return {
    available: restrictions.length === 0 && nights.length === nightsDates.length,
    candidate,
    currency: contract.currency,
    hotelCurrency: input.hotelCurrency,
    exchangeRate: fx.rate,
    exchangeRateType: fx.rateType,
    exchangeRateDate: fx.rateDate,
    subtotalForeignCents: sum((t) => t.baseCents + t.extraAdultCents + t.childCents + t.boardCents),
    discountForeignCents: sum((t) => t.discountCents),
    taxForeignCents: sum((t) => t.taxCents),
    commissionForeignCents: sum((t) => t.commissionCents),
    totalForeignCents: totalForeign,
    totalLocalCents: convertCents(totalForeign, fx.rate),
    nights,
    restrictions,
    trace: {
      agencyId: input.agencyId ?? null,
      contractId: contract.id,
      ratePlanId: contract.ratePlanId,
      reason: candidate.reason,
    },
  };
}
