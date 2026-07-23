import { listStayNights } from "@/lib/rate-engine/date-utils";
import type { NightBreakdown } from "@/lib/rate-engine/types";

export const reservationPriceModes = ["automatic", "manual_nightly", "manual_total"] as const;
export type ReservationPriceMode = (typeof reservationPriceModes)[number];
export const reservationNightSources = ["rate_engine", "manual_nightly", "manual_total", "manual_night_override"] as const;
export type ReservationNightSource = (typeof reservationNightSources)[number];

export type AutomaticNightInput = { date: string; baseCents: number; discountCents?: number; taxCents?: number; finalCents?: number };
export type ReservationNightSnapshot = {
  stayDate: string;
  source: ReservationNightSource;
  originalBaseCents: number;
  manualBaseCents: number | null;
  discountCents: number;
  taxCents: number;
  finalCents: number;
};

function assertCents(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer cents value.`);
}

function automaticWeight(night: AutomaticNightInput | undefined) {
  if (!night) return 0;
  if (night.finalCents != null) return Math.max(0, night.finalCents);
  return Math.max(0, night.baseCents + (night.taxCents ?? 0) - (night.discountCents ?? 0));
}

export function rateEngineNightToAutomaticInput(night: NightBreakdown): AutomaticNightInput {
  const gross = night.baseCents + night.adultExtraCents + night.childCents + night.mealCents;
  const tax = Math.max(0, night.taxCents);
  const final = Math.max(0, night.totalCents);
  const discount = Math.max(0, gross + tax - final);
  return { date: night.date, baseCents: gross, discountCents: discount, taxCents: tax, finalCents: final };
}

export function distributeTotalCents(totalCents: number, nights: string[], automatic?: AutomaticNightInput[]) {
  assertCents(totalCents, "totalCents");
  if (!nights.length) return [];
  const byDate = new Map((automatic ?? []).map((night) => [night.date, automaticWeight(night)]));
  const weights = nights.map((date) => byDate.get(date) ?? 0);
  const weightTotal = weights.reduce((sum, value) => sum + value, 0);
  if (weightTotal <= 0) {
    const base = Math.floor(totalCents / nights.length);
    let remainder = totalCents - base * nights.length;
    return nights.map(() => base + (remainder-- > 0 ? 1 : 0));
  }
  const exact = weights.map((weight) => (totalCents * weight) / weightTotal);
  const roundedDown = exact.map(Math.floor);
  let remainder = totalCents - roundedDown.reduce((sum, value) => sum + value, 0);
  const order = exact.map((value, index) => ({ index, fraction: value - Math.floor(value) })).sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const item of order) {
    if (remainder <= 0) break;
    roundedDown[item.index] += 1;
    remainder -= 1;
  }
  return roundedDown;
}

export function buildReservationNightSnapshots(input: {
  checkIn: string;
  checkOut: string;
  mode: ReservationPriceMode;
  automaticNights?: AutomaticNightInput[];
  manualNightlyCents?: number | null;
  manualTotalCents?: number | null;
}): ReservationNightSnapshot[] {
  const nights = listStayNights(input.checkIn, input.checkOut);
  const automaticByDate = new Map((input.automaticNights ?? []).map((night) => [night.date, night]));
  const totalDistribution = input.mode === "manual_total" ? distributeTotalCents(input.manualTotalCents ?? 0, nights, input.automaticNights) : [];
  if (input.mode === "manual_nightly") assertCents(input.manualNightlyCents ?? 0, "manualNightlyCents");
  return nights.map((date, index) => {
    const automatic = automaticByDate.get(date);
    const original = automatic?.baseCents ?? 0;
    const discount = Math.max(0, automatic?.discountCents ?? 0);
    const tax = Math.max(0, automatic?.taxCents ?? 0);
    let manual: number | null = null;
    let source: ReservationNightSource = "rate_engine";
    let final = automatic?.finalCents ?? Math.max(0, original + tax - discount);
    if (input.mode === "manual_nightly") {
      manual = input.manualNightlyCents ?? 0;
      source = "manual_nightly";
      final = manual;
    } else if (input.mode === "manual_total") {
      manual = totalDistribution[index] ?? 0;
      source = "manual_total";
      final = manual;
    }
    return { stayDate: date, source, originalBaseCents: original, manualBaseCents: manual, discountCents: input.mode === "automatic" ? discount : 0, taxCents: input.mode === "automatic" ? tax : 0, finalCents: final };
  });
}

export function applyPercentageDiscount(nights: ReservationNightSnapshot[], percent: number, selectedDates?: string[]) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error("Discount percent must be between 0 and 100.");
  const selected = selectedDates?.length ? new Set(selectedDates) : null;
  return nights.map((night) => {
    if (selected && !selected.has(night.stayDate)) return night;
    const discount = Math.min(night.finalCents, Math.round((night.finalCents * percent) / 100));
    return { ...night, discountCents: night.discountCents + discount, finalCents: night.finalCents - discount };
  });
}

export function applyFixedDiscount(nights: ReservationNightSnapshot[], discountCents: number, selectedDates?: string[]) {
  assertCents(discountCents, "discountCents");
  const selected = selectedDates?.length ? nights.filter((night) => selectedDates.includes(night.stayDate)) : nights;
  const distribution = distributeTotalCents(discountCents, selected.map((night) => night.stayDate), selected.map((night) => ({ date: night.stayDate, baseCents: night.finalCents })));
  const byDate = new Map(selected.map((night, index) => [night.stayDate, distribution[index] ?? 0]));
  return nights.map((night) => {
    const discount = Math.min(night.finalCents, byDate.get(night.stayDate) ?? 0);
    return discount ? { ...night, discountCents: night.discountCents + discount, finalCents: night.finalCents - discount } : night;
  });
}

export function makeFreeNight(nights: ReservationNightSnapshot[], stayDate: string) {
  return nights.map((night) => night.stayDate === stayDate ? { ...night, discountCents: night.discountCents + night.finalCents, finalCents: 0 } : night);
}
