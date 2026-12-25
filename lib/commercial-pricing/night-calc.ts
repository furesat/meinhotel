// Per-night commercial calculation + top-level quote orchestration. Given a
// resolved contract, each stay date is priced from an APPROVED contract-rate
// period: occupancy scenario, extra adult, child matrix, board supplement, tax,
// commission and currency — emitting an explainable trace. Missing prices and
// missing child rates are surfaced as typed restrictions (never silent zeros),
// and equal-priority overlaps/rule-ties are surfaced as pricing conflicts.

import { daysBetween, listStayNights } from "@/lib/rate-engine/date-utils";
import { calculateQuote } from "@/lib/rate-engine/calculateQuote";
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
  CandidateReasonCode,
  ClassifiedCommercialChild,
  CommercialContract,
  CommercialQuoteResult,
  CommercialRatePlan,
  CommercialResolverData,
  CommercialResolverInput,
  ContractRatePeriod,
  NightTrace,
} from "@/lib/commercial-pricing/types";

const n = (v: number | null | undefined) => Number(v ?? 0);
const pct = (cents: number, percent: number) => Math.round((cents * percent) / 100);
const APPROVED_PERIOD = new Set(["approved", "active"]);

function withinRange(date: string, start?: string | null, end?: string | null): boolean {
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

function isoDow(date: string): number {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay(); // 0=Sun..6=Sat
  return day === 0 ? 7 : day;
}

function weekdayAllowed(mask: number | null | undefined, dow: number): boolean {
  if (mask == null || mask === 0) return true; // unrestricted
  return (mask & (1 << (dow - 1))) !== 0;
}

/**
 * Choose the contract-rate period covering `date`. Only APPROVED/active periods
 * are eligible. Hard scope: a period scoped to a board/market/nationality does
 * NOT match when the request omits or mismatches that dimension. A period whose
 * rate_plan or currency is inconsistent with the contract is rejected. Two
 * survivors that tie on specificity AND priority genuinely overlap → conflict.
 */
export function selectPeriodForDate(
  periods: ContractRatePeriod[],
  contract: CommercialContract,
  date: string,
  input: CommercialResolverInput,
): ContractRatePeriod | null {
  const eligible = periods.filter((p) => {
    if (p.contractId !== contract.id) return false;
    if (!APPROVED_PERIOD.has(p.approvalStatus ?? "draft")) return false; // review item 7
    if (p.roomTypeId !== input.roomTypeId) return false;
    // Hard scope (review item 8): scoped dimension must match the request exactly.
    if (p.boardTypeId != null && p.boardTypeId !== (input.boardTypeId ?? null)) return false;
    if (p.marketId != null && p.marketId !== (input.marketId ?? null)) return false;
    if (p.nationality != null && p.nationality !== (input.nationality ?? null)) return false;
    // Rate-plan + currency consistency with the parent contract.
    if (p.ratePlanId != null && p.ratePlanId !== contract.ratePlanId) return false;
    if (p.currency !== contract.currency) return false;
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

/**
 * Resolve the occupancy amount for `adults`. Amounts are nullable: null (or an
 * unauthorised 0) means "not configured" — the caller must surface a typed
 * occupancy_rate_missing, never generate a zero. Extra adults require a
 * configured extra-adult price.
 */
export function resolveOccupancyPrice(
  period: ContractRatePeriod,
  adults: number,
): { baseCents: number | null; extraAdultCents: number | null; extraAdults: number; scenario: string } {
  const a = Math.floor(adults);
  const allowZero = period.allowZeroPrice === true;
  const norm = (v: number | null | undefined): number | null => {
    if (v == null) return null;
    if (v === 0 && !allowZero) return null; // unauthorised 0 == not configured
    return v;
  };
  const tier = a <= 1 ? period.singleCents : a === 2 ? period.doubleCents : a === 3 ? period.tripleCents : period.quadCents;
  const scenario = a <= 1 ? "single" : a === 2 ? "double" : a === 3 ? "triple" : a === 4 ? "quad" : `quad+${a - 4}`;
  const extraAdults = Math.max(0, a - 4);
  const baseCents = norm(tier);
  let extraAdultCents: number | null = 0;
  if (extraAdults > 0) {
    const unit = period.extraAdultCents;
    extraAdultCents = unit == null ? null : extraAdults * unit;
  }
  return { baseCents, extraAdultCents, extraAdults, scenario };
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
  if (type === "percent") return Math.max(0, pct(accommodationCents, n(contract.commissionValue)));
  if (type === "fixed") return Math.max(0, Math.round(n(contract.commissionValue)));
  return 0;
}

/** Price a single stay night from a contract period. Pure + fully traced.
 *  `stayChargedKeys` carries per-stay child charges across nights so an
 *  `applies_per='stay'` rule is charged exactly once (on the first night). */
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
  exchangeRate: number | string;
  stayChargedKeys?: Set<string>;
}): NightTrace {
  const { period, adults, contract } = config;
  const restrictions: NightTrace["restrictions"] = [];
  const rejectedRules: NightTrace["rejectedRules"] = [];
  const stayChargedKeys = config.stayChargedKeys ?? new Set<string>();

  if (adults < 1) restrictions.push({ code: "INVALID_OCCUPANCY", message: "At least one adult is required." });

  const occ = resolveOccupancyPrice(period, Math.max(0, adults));
  if (occ.baseCents == null) {
    restrictions.push({ code: "OCCUPANCY_RATE_MISSING", message: `No ${occ.scenario} rate for ${config.date}.` });
  }
  if (occ.extraAdults > 0 && occ.extraAdultCents == null) {
    restrictions.push({ code: "EXTRA_ADULT_RATE_MISSING", message: `No extra-adult rate for ${config.date}.` });
  }
  const baseCents = occ.baseCents ?? 0;
  const extraAdultCents = occ.extraAdultCents ?? 0;
  const adultUnit = period.extraAdultCents ?? (adults > 0 ? Math.round(baseCents / Math.max(1, Math.min(adults, 4))) : 0);

  const childClassifications: NightTrace["childClassifications"] = [];
  let childCents = 0;
  for (const child of config.children) {
    const resolution = resolveChildRule(config.childRules, child, {
      contractId: contract.id,
      adults,
      ratePlanId: contract.ratePlanId,
      roomTypeId: period.roomTypeId,
      boardTypeId: period.boardTypeId ?? config.input.boardTypeId ?? null,
    });
    if (resolution.status === "conflict") {
      throw new CommercialPricingError("pricing_conflict", { reason: `child_rule_conflict:${child.ordinal}` });
    }
    if (resolution.status === "none") {
      restrictions.push({ code: "CHILD_RATE_MISSING", message: `No price rule for child #${child.ordinal} (${child.ageBand.name}).` });
      childClassifications.push({ age: child.age, ordinal: child.ordinal, ageBand: child.ageBand.name, ruleId: null, pricingKind: null, chargeCents: 0, boardIncluded: false });
      continue;
    }
    const rule = resolution.rule;
    // applies_per='stay' → charge once per stay on the first night it appears.
    const stayKey = `${child.ordinal}:${rule.id}`;
    const alreadyCharged = rule.appliesPer === "stay" && stayChargedKeys.has(stayKey);
    const charge = alreadyCharged ? 0 : childChargeCents(rule, { baseCents, adultUnitCents: adultUnit });
    if (rule.appliesPer === "stay") stayChargedKeys.add(stayKey);
    childCents += charge;
    childClassifications.push({
      age: child.age,
      ordinal: child.ordinal,
      ageBand: child.ageBand.name,
      ruleId: rule.id,
      pricingKind: rule.pricingKind,
      chargeCents: charge,
      boardIncluded: rule.boardIncluded === true,
    });
  }

  const supplement = (config.boardSupplements ?? []).find(
    (b) => b.boardTypeId === (period.boardTypeId ?? config.input.boardTypeId),
  );
  let boardCents = 0;
  if (supplement && !supplement.includedInPrice) {
    const boardChildren = childClassifications.filter((c) => !c.boardIncluded && c.ageBand.toLowerCase() !== "infant").length;
    boardCents = supplement.adultCents * adults + supplement.childCents * boardChildren;
  }

  const accommodation = baseCents + extraAdultCents + childCents + boardCents;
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
    baseCents,
    extraAdultCents,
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
      { id: period.id, kind: "CONTRACT_RATE", amountCents: baseCents },
      ...(extraAdultCents ? [{ id: period.id, kind: "EXTRA_ADULT", amountCents: extraAdultCents }] : []),
      ...(childCents ? [{ id: contract.id, kind: "CHILD_MATRIX", amountCents: childCents }] : []),
      ...(boardCents ? [{ id: supplement?.boardTypeId ?? "board", kind: "BOARD", amountCents: boardCents }] : []),
      ...(taxCents ? [{ id: "tax", kind: "TAX", amountCents: taxCents }] : []),
    ],
    rejectedRules,
    restrictions,
  };
}

/** Contract-level restrictions (review item 14) — explainable, never ignored. */
export function evaluateContractRestrictions(
  contract: CommercialContract,
  input: CommercialResolverInput,
): { code: string; message: string; date?: string }[] {
  const out: { code: string; message: string; date?: string }[] = [];
  const nights = listStayNights(input.checkIn, input.checkOut);
  const stayLen = nights.length;
  const persons = input.adults + input.childAges.length;
  const advance = daysBetween(input.requestDate, input.checkIn);

  if (contract.stopSell) out.push({ code: "STOP_SELL", message: "Contract stop-sell is active." });
  if (contract.closedToArrival) out.push({ code: "CLOSED_TO_ARRIVAL", message: "Arrival is closed.", date: input.checkIn });
  if (!weekdayAllowed(contract.arrivalWeekdays, isoDow(input.checkIn)))
    out.push({ code: "ARRIVAL_WEEKDAY", message: "Arrival weekday not allowed.", date: input.checkIn });
  if (contract.closedToDeparture) out.push({ code: "CLOSED_TO_DEPARTURE", message: "Departure is closed.", date: input.checkOut });
  if (!weekdayAllowed(contract.departureWeekdays, isoDow(input.checkOut)))
    out.push({ code: "DEPARTURE_WEEKDAY", message: "Departure weekday not allowed.", date: input.checkOut });
  for (const night of nights) {
    if (!weekdayAllowed(contract.stayWeekdays, isoDow(night)))
      out.push({ code: "STAY_WEEKDAY", message: "Stay weekday not allowed.", date: night });
  }
  if (contract.minPersons != null && persons < contract.minPersons) out.push({ code: "MIN_PERSONS", message: `Minimum ${contract.minPersons} persons.` });
  if (contract.maxPersons != null && persons > contract.maxPersons) out.push({ code: "MAX_PERSONS", message: `Maximum ${contract.maxPersons} persons.` });
  if (contract.minStay != null && stayLen < contract.minStay) out.push({ code: "MIN_STAY", message: `Minimum stay ${contract.minStay} nights.` });
  if (contract.maxStay != null && stayLen > contract.maxStay) out.push({ code: "MAX_STAY", message: `Maximum stay ${contract.maxStay} nights.` });
  if (contract.minAdvanceDays != null && advance < contract.minAdvanceDays) out.push({ code: "MIN_ADVANCE", message: `Minimum ${contract.minAdvanceDays} days advance.` });
  if (contract.maxAdvanceDays != null && advance > contract.maxAdvanceDays) out.push({ code: "MAX_ADVANCE", message: `Maximum ${contract.maxAdvanceDays} days advance.` });
  if (contract.releaseDays != null && advance < contract.releaseDays) out.push({ code: "RELEASE", message: `Booking inside the ${contract.releaseDays}-day release window.` });
  return out;
}

function emptyResult(
  input: CommercialResolverInput,
  candidate: CommercialQuoteResult["candidate"],
  reason: CommercialQuoteResult["trace"]["reason"],
  restrictions: CommercialQuoteResult["restrictions"],
  ratePlanId: string | null = null,
): CommercialQuoteResult {
  return {
    available: false,
    candidate,
    currency: input.hotelCurrency,
    hotelCurrency: input.hotelCurrency,
    exchangeRate: 1,
    exchangeRateType: "booking_date",
    exchangeRateDate: input.requestDate,
    subtotalForeignCents: 0,
    discountForeignCents: 0,
    taxForeignCents: 0,
    commissionForeignCents: 0,
    totalForeignCents: 0,
    totalLocalCents: 0,
    nights: [],
    restrictions,
    trace: { agencyId: input.agencyId ?? null, contractId: null, ratePlanId, reason },
  };
}

/** Price a hotel-daily rate-plan candidate through the existing rate engine
 *  (review item 10 — a rate-plan candidate is never a fake zero quote). Returns
 *  null when no rate-engine data is supplied, so the caller can delegate. */
function priceRatePlanCandidate(
  candidate: { kind: "rate_plan"; tier: number; reason: CandidateReasonCode; ratePlan: CommercialRatePlan },
  input: CommercialResolverInput,
  data: CommercialResolverData,
): CommercialQuoteResult | null {
  const plan = candidate.ratePlan;
  const re = data.rateEngineByPlanId?.[plan.id];
  if (!re) return null;
  const fx = resolveExchangeRate(input, {
    foreignCurrency: plan.currency,
    rateType: plan.exchangeRateType ?? "booking_date",
    fixedRate: plan.fixedExchangeRate,
    rates: data.exchangeRates,
  });
  if (!fx) throw new CommercialPricingError("currency_invalid", { source: `${plan.currency}->${input.hotelCurrency}` });

  const quote = calculateQuote({
    input: {
      hotelId: input.hotelId,
      roomTypeId: re.roomType.id,
      ratePlanId: plan.id,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      adults: input.adults,
      children: input.childAges.map((age) => ({ age })),
    },
    roomType: re.roomType,
    ratePlan: re.ratePlan,
    ageBands: re.ageBands ?? data.ageBands,
    rateCalendar: re.rateCalendar,
    childPricingRules: re.childPricingRules ?? [],
    occupancyPricingRules: re.occupancyPricingRules ?? [],
    promotionRules: re.promotionRules ?? [],
    taxRules: re.taxRules ?? data.taxRules ?? [],
  });

  const nights: NightTrace[] = quote.nights.map((nn) => ({
    date: nn.date,
    periodId: null,
    occupancyScenario: "hotel_daily",
    baseCents: nn.baseCents,
    extraAdultCents: nn.adultExtraCents,
    extraBedCents: 0,
    childCents: nn.childCents,
    boardCents: nn.mealCents,
    discountCents: Math.max(0, -nn.discountCents),
    taxCents: nn.taxCents,
    commissionCents: 0,
    foreignFinalCents: nn.totalCents,
    localFinalCents: convertCents(nn.totalCents, fx.rate),
    childClassifications: [],
    appliedRules: [],
    rejectedRules: [],
    restrictions: [],
  }));
  const totalForeign = nights.reduce((s, x) => s + x.foreignFinalCents, 0);
  const covered = nights.length === listStayNights(input.checkIn, input.checkOut).length;
  return {
    available: quote.available && covered,
    // Preserve the ACTUAL resolved tier/reason (explicit / agency-linked /
    // generic public) so the candidate and trace agree (review item 8).
    candidate: { kind: "rate_plan", tier: candidate.tier, reason: candidate.reason, ratePlan: plan },
    currency: plan.currency,
    hotelCurrency: input.hotelCurrency,
    exchangeRate: Number(fx.rate),
    exchangeRateType: fx.rateType,
    exchangeRateDate: fx.rateDate,
    subtotalForeignCents: nights.reduce((s, x) => s + x.baseCents + x.extraAdultCents + x.childCents + x.boardCents, 0),
    discountForeignCents: nights.reduce((s, x) => s + x.discountCents, 0),
    taxForeignCents: nights.reduce((s, x) => s + x.taxCents, 0),
    commissionForeignCents: 0,
    totalForeignCents: totalForeign,
    totalLocalCents: convertCents(totalForeign, fx.rate),
    nights,
    restrictions: quote.restrictions.map((r) => ({ code: r.code, message: r.message, date: r.date })),
    trace: { agencyId: input.agencyId ?? null, contractId: null, ratePlanId: plan.id, reason: candidate.reason },
  };
}

/**
 * True when nothing forbids the stay and only the daily price is missing. A
 * hotel that has not entered prices yet must still be able to take a booking;
 * a sales stop or a minimum stay keeps blocking it.
 */
export function onlyLacksPrice(quote: Pick<CommercialQuoteResult, "available" | "restrictions">): boolean {
  return !quote.available && quote.restrictions.length > 0 &&
    quote.restrictions.every((restriction) => restriction.code === "NO_RATE" || restriction.code === "RATE_ENGINE_UNAVAILABLE");
}

/**
 * End-to-end commercial quote. An invalid explicit selection STOPS pricing with
 * a typed error; a conflict or no-price returns an unavailable result; a
 * rate-plan candidate is priced through the hotel rate engine (or delegated);
 * a contract candidate is priced night-by-night with real restrictions, exact
 * currency conversion and a full trace.
 */
export function calculateCommercialQuote(
  input: CommercialResolverInput,
  data: CommercialResolverData,
): CommercialQuoteResult {
  const candidate = resolveCommercialCandidate(input, data);

  if (candidate.kind === "invalid_selection") {
    throw new CommercialPricingError(
      candidate.selection === "contract" ? "explicit_contract_invalid" : "explicit_rate_plan_invalid",
      { reason: candidate.reason },
    );
  }
  if (candidate.kind === "conflict") {
    return emptyResult(input, candidate, "conflict", [{ code: "PRICING_CONFLICT", message: "Multiple equal candidates." }]);
  }
  if (candidate.kind === "no_price") {
    return emptyResult(input, candidate, "no_price", [{ code: "NO_PRICE", message: "No valid commercial price." }]);
  }
  if (candidate.kind === "rate_plan") {
    const priced = priceRatePlanCandidate(candidate, input, data);
    if (priced) return priced;
    // No rate-engine data → delegation result that cannot be treated as a quote.
    return emptyResult(
      input,
      candidate,
      candidate.reason,
      [{ code: "RATE_ENGINE_UNAVAILABLE", message: "Priced via hotel daily rates (not loaded here)." }],
      candidate.ratePlan.id,
    );
  }

  // Contract candidate — full nightly pricing.
  const contract = candidate.contract;
  const plan = data.ratePlans.find((p) => p.id === contract.ratePlanId) ?? null;
  const fx = resolveExchangeRate(input, {
    foreignCurrency: contract.currency,
    rateType: plan?.exchangeRateType ?? "booking_date",
    fixedRate: plan?.fixedExchangeRate,
    rates: data.exchangeRates,
  });
  if (!fx) throw new CommercialPricingError("currency_invalid", { source: `${contract.currency}->${input.hotelCurrency}` });

  const children = classifyContractChildren(data.ageBands, input.childAges, {
    sortByAge: data.childrenSortedByAge === true,
  });

  const restrictions: CommercialQuoteResult["restrictions"] = evaluateContractRestrictions(contract, input);
  const nightsDates = listStayNights(input.checkIn, input.checkOut);
  const stayChargedKeys = new Set<string>();
  const nights: NightTrace[] = [];
  for (let i = 0; i < nightsDates.length; i += 1) {
    const date = nightsDates[i];
    const period = selectPeriodForDate(data.periods, contract, date, input);
    if (!period) {
      restrictions.push({ code: "NO_CONTRACT_RATE", message: `No approved contract rate for ${date}.`, date });
      continue;
    }
    const night = calculateContractNight({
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
      stayChargedKeys,
    });
    for (const r of night.restrictions) restrictions.push({ code: r.code, message: r.message, date });
    nights.push(night);
  }

  const sum = (pick: (t: NightTrace) => number) => nights.reduce((acc, t) => acc + pick(t), 0);
  const totalForeign = sum((t) => t.foreignFinalCents);
  const available = restrictions.length === 0 && nights.length === nightsDates.length;

  return {
    available,
    candidate,
    currency: contract.currency,
    hotelCurrency: input.hotelCurrency,
    exchangeRate: Number(fx.rate),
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
