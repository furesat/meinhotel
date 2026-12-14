import { daysBetween, differenceInNights, listStayNights } from "./date-utils";
import { classifyGuests, validateRoomCapacity } from "./guest-utils";
import type { AppliedRule, CalculateQuoteConfig, ChildPricingRule, NightBreakdown, PromotionRule, QuoteResult, RateCalendarRow, TaxRule } from "./types";

const n = (v: number | string | null | undefined) => Number(v ?? 0);
const pct = (cents: number, percent: number | string) => Math.round((cents * n(percent)) / 100);

function bestRateForDate(rows: RateCalendarRow[], date: string) { return rows.filter((r) => r.date === date).sort((a, b) => b.priority - a.priority)[0]; }
function childCharge(rule: ChildPricingRule | undefined, base: number, adultExtra: number, childIndexForRule: number) { if (!rule || childIndexForRule <= rule.free_child_limit) return 0; switch (rule.pricing_type) { case "FREE": return 0; case "FIXED": case "MEAL_ONLY": return rule.value_cents; case "PERCENTAGE_OF_ADULT_EXTRA": return pct(adultExtra, rule.percentage); case "PERCENTAGE_OF_BASE_RATE": return pct(base, rule.percentage); default: return 0; } }
function promotionMatches(p: PromotionRule, nights: string[], input: CalculateQuoteConfig["input"]) { if (!p.active) return false; if (p.code && p.code.toLowerCase() !== (input.promoCode ?? "").toLowerCase()) return false; if (p.min_nights && nights.length < p.min_nights) return false; if (p.max_nights && nights.length > p.max_nights) return false; if (p.stay_date_from && nights.every((d) => d < p.stay_date_from!)) return false; if (p.stay_date_to && nights.every((d) => d > p.stay_date_to!)) return false; if (p.booking_window_min_days || p.booking_window_max_days) { const bookingDate = input.bookingDate ?? new Date().toISOString().slice(0, 10); const windowDays = daysBetween(bookingDate, input.checkIn); if (p.booking_window_min_days && windowDays < p.booking_window_min_days) return false; if (p.booking_window_max_days && windowDays > p.booking_window_max_days) return false; } return true; }
function promotionDiscount(p: PromotionRule, subtotal: number, nights: NightBreakdown[]) { if (p.promotion_type === "PERCENTAGE") return pct(subtotal, p.value); if (p.promotion_type === "FIXED") return Math.min(subtotal, Math.round(n(p.value))); if (p.promotion_type === "STAY_PAY") { const pay = Math.floor(n(p.value)); if (pay <= 0 || nights.length <= pay) return 0; const cheapest = [...nights].map((x) => x.baseCents + x.adultExtraCents + x.childCents + x.mealCents).sort((a,b)=>a-b); return cheapest.slice(0, nights.length - pay).reduce((a,b)=>a+b,0); } return 0; }
function taxForRule(rule: TaxRule, nightNet: number, guests: ReturnType<typeof classifyGuests>, nightsCount: number, nightIndex: number) { if (!rule.active || rule.included_in_price) return 0; const eligibleChildren = guests.children.filter((c) => (rule.min_age == null || c.age >= rule.min_age) && (rule.max_age == null || c.age <= rule.max_age)).length; const persons = guests.adults + eligibleChildren; switch (rule.tax_type) { case "PERCENTAGE": return pct(nightNet, rule.value); case "FIXED_PER_ROOM_PER_NIGHT": return Math.round(n(rule.value)); case "FIXED_PER_PERSON_PER_NIGHT": return Math.round(n(rule.value)) * persons; case "FIXED_PER_STAY": return nightIndex === 0 ? Math.round(n(rule.value)) : 0; default: return 0; } }

export function calculateQuote(config: CalculateQuoteConfig): QuoteResult {
  const { input, roomType, ratePlan } = config;
  const nights = listStayNights(input.checkIn, input.checkOut);
  const stayLength = differenceInNights(input.checkIn, input.checkOut);
  const restrictions: QuoteResult["restrictions"] = [];
  const appliedRules: AppliedRule[] = [];
  const currencies = new Set<string>();
  const guests = classifyGuests(config.ageBands, input.adults, input.children ?? []);
  validateRoomCapacity(roomType, guests);
  if (ratePlan.pricing_model !== "PER_ROOM") throw new Error(`${ratePlan.pricing_model} is modeled but not yet implemented in the MVP rate engine.`);

  const breakdown = nights.map((date, index): NightBreakdown => {
    const rate = bestRateForDate(config.rateCalendar, date);
    if (rate) currencies.add(rate.currency);
    if (!rate) restrictions.push({ code: "NO_RATE", message: `No daily rate is configured for ${date}.`, date });
    if (rate?.stop_sell) restrictions.push({ code: "STOP_SELL", message: `Stop sell is active for ${date}.`, date });
    if (index === 0 && rate?.closed_to_arrival) restrictions.push({ code: "CLOSED_TO_ARRIVAL", message: `Arrival is closed on ${date}.`, date });
    if (index === nights.length - 1 && rate?.closed_to_departure) restrictions.push({ code: "CLOSED_TO_DEPARTURE", message: `Departure is closed on ${input.checkOut}.`, date: input.checkOut });
    if (rate?.min_stay && stayLength < rate.min_stay) restrictions.push({ code: "MIN_STAY", message: `Minimum stay is ${rate.min_stay} nights for ${date}.`, date });
    if (rate?.max_stay && stayLength > rate.max_stay) restrictions.push({ code: "MAX_STAY", message: `Maximum stay is ${rate.max_stay} nights for ${date}.`, date });
    const base = rate?.base_price_cents ?? 0;
    const extraAdults = Math.max(0, input.adults - roomType.standard_occupancy);
    const adultExtra = extraAdults * roomType.extra_bed_price_cents;
    const ruleCounters = new Map<string, number>();
    const childCents = guests.children.reduce((sum, child) => { const rule = (config.childPricingRules ?? []).find((r) => r.active && r.age_band_id === child.ageBand.id && (!r.room_type_id || r.room_type_id === roomType.id) && r.rate_plan_id === ratePlan.id); const key = rule?.id ?? child.ageBand.id; const count = (ruleCounters.get(key) ?? 0) + 1; ruleCounters.set(key, count); const amount = childCharge(rule, base, roomType.extra_bed_price_cents, count); if (rule) appliedRules.push({ type: "CHILD_PRICING", id: rule.id, name: rule.pricing_type, amountCents: amount, date }); return sum + amount; }, 0);
    // Board (meal) supplement per night: adults + occupant-counting children pay
    // the plan's supplement; infants (not occupants) eat free.
    const mealChildren = guests.children.filter((c) => c.ageBand.counts_as_occupant).length;
    const mealCents = n(ratePlan.adult_meal_cents) * input.adults + n(ratePlan.child_meal_cents) * mealChildren;
    if (mealCents > 0) appliedRules.push({ type: "MEAL_SUPPLEMENT", name: ratePlan.meal_plan, amountCents: mealCents, date });
    if (rate) appliedRules.push({ type: "RATE_CALENDAR", id: rate.id, name: rate.source ?? "daily_rate", amountCents: base, date, details: { priority: rate.priority } });
    return { date, baseCents: base, adultExtraCents: adultExtra, childCents, mealCents, discountCents: 0, taxCents: 0, totalCents: base + adultExtra + childCents + mealCents, appliedRules: [] };
  });
  if (currencies.size > 1) restrictions.push({ code: "MIXED_CURRENCY", message: "Selected nightly rates use different currencies." });
  const subtotal = breakdown.reduce((sum, x) => sum + x.totalCents, 0);
  const matchingPromos = (config.promotionRules ?? []).filter((p) => promotionMatches(p, nights, input)).map((p) => ({ p, discount: promotionDiscount(p, subtotal, breakdown) })).filter((x) => x.discount > 0).sort((a,b)=> b.discount - a.discount || b.p.priority - a.p.priority);
  const selectedPromos = matchingPromos.some((x) => !x.p.stackable) ? matchingPromos.slice(0,1) : matchingPromos;
  // Cap the effective discount and record only the amount actually granted.
  let discount = 0;
  for (const { p, discount: requested } of selectedPromos) {
    const granted = Math.max(0, Math.min(requested, subtotal - discount));
    if (granted === 0) continue;
    discount += granted;
    appliedRules.push({ type: "PROMOTION", id: p.id, name: p.name, amountCents: -granted });
  }
  const net = subtotal - discount;
  let tax = 0;
  let cumulativeGross = 0;
  let cumulativeDiscount = 0;
  breakdown.forEach((night, index) => {
    const nightGrossBeforeDiscount = night.baseCents + night.adultExtraCents + night.childCents + night.mealCents;
    cumulativeGross += nightGrossBeforeDiscount;
    // Round cumulative shares, not each night independently. The final share
    // consumes the exact remaining cents, including for a one-cent promotion.
    const targetDiscount = subtotal > 0
      ? (index === breakdown.length - 1 ? discount : Math.round((discount * cumulativeGross) / subtotal))
      : 0;
    const allocatedDiscount = targetDiscount - cumulativeDiscount;
    cumulativeDiscount = targetDiscount;
    night.discountCents = allocatedDiscount === 0 ? 0 : -allocatedDiscount;
    const nightNet = nightGrossBeforeDiscount - allocatedDiscount;
    const nightTax = (config.taxRules ?? []).reduce((sum, rule) => sum + taxForRule(rule, nightNet, guests, nights.length, index), 0);
    night.taxCents = nightTax;
    night.totalCents = nightNet + nightTax;
    tax += nightTax;
  });
  return { available: restrictions.length === 0, currency: currencies.values().next().value ?? config.rateCalendar[0]?.currency ?? "EUR", subtotalCents: subtotal, discountCents: -discount, taxCents: tax, totalCents: net + tax, nights: breakdown, restrictions, appliedRules };
}
