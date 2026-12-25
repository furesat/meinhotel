// Pure roll-up of a commercial quote into a UI-ready pricing preview: nightly
// amounts, per-child rule lines, board/tax/commission, subtotal/discount/total in
// the contract currency plus the hotel-currency total, the selected
// agency/contract/price-code trace, and any blocking warnings. No React, no i18n
// (the component localizes labels), so the roll-up maths is unit-testable.

import type { CommercialQuoteResult, NightTrace } from "@/lib/commercial-pricing/types";

export type PreviewNight = {
  date: string;
  baseCents: number;
  extraAdultCents: number;
  extraBedCents: number;
  childCents: number;
  boardCents: number;
  discountCents: number;
  taxCents: number;
  commissionCents: number;
  /** Final amount for the night in the contract (foreign) currency. */
  finalCents: number;
};

/** One accompanying child aggregated across the stay (ordinal-stable). */
export type PreviewChildLine = {
  ordinal: number;
  age: number;
  ageBand: string;
  pricingKind: string | null;
  ruleId: string | null;
  /** Total charged for this child across all nights (contract currency). */
  chargeCents: number;
};

export type PreviewCandidate = {
  reason: CommercialQuoteResult["trace"]["reason"];
  agencyId: string | null;
  contractId: string | null;
  ratePlanId: string | null;
  /** Code of the contract or rate plan the price comes from. */
  code: string | null;
};

export type PricingPreview = {
  available: boolean;
  currency: string;
  hotelCurrency: string;
  exchangeRate: number;
  exchangeRateType: string;
  exchangeRateDate: string;
  nights: PreviewNight[];
  /** Accommodation attributable to adults (base + extra adult + extra bed). */
  adultAmountCents: number;
  childAmountCents: number;
  boardAmountCents: number;
  discountCents: number;
  taxCents: number;
  commissionCents: number;
  /** Adults + children + board, before discount/tax (contract currency). */
  subtotalCents: number;
  totalForeignCents: number;
  totalLocalCents: number;
  childLines: PreviewChildLine[];
  candidate: PreviewCandidate;
  warnings: { code: string; message: string; date?: string }[];
};

function sum(nights: NightTrace[], pick: (t: NightTrace) => number): number {
  return nights.reduce((acc, t) => acc + pick(t), 0);
}

/** Aggregate per-night child classifications into one stable line per ordinal. */
function aggregateChildLines(nights: NightTrace[]): PreviewChildLine[] {
  const byOrdinal = new Map<number, PreviewChildLine>();
  for (const night of nights) {
    for (const child of night.childClassifications) {
      const existing = byOrdinal.get(child.ordinal);
      if (existing) {
        existing.chargeCents += child.chargeCents;
      } else {
        byOrdinal.set(child.ordinal, {
          ordinal: child.ordinal,
          age: child.age,
          ageBand: child.ageBand,
          pricingKind: child.pricingKind,
          ruleId: child.ruleId,
          chargeCents: child.chargeCents,
        });
      }
    }
  }
  return [...byOrdinal.values()].sort((a, b) => a.ordinal - b.ordinal);
}

export function summarizePricingPreview(result: CommercialQuoteResult): PricingPreview {
  const nights = result.nights;
  const adultAmountCents = sum(nights, (t) => t.baseCents + t.extraAdultCents + t.extraBedCents);
  const childAmountCents = sum(nights, (t) => t.childCents);
  const boardAmountCents = sum(nights, (t) => t.boardCents);
  return {
    available: result.available,
    currency: result.currency,
    hotelCurrency: result.hotelCurrency,
    exchangeRate: result.exchangeRate,
    exchangeRateType: result.exchangeRateType,
    exchangeRateDate: result.exchangeRateDate,
    nights: nights.map((t) => ({
      date: t.date,
      baseCents: t.baseCents,
      extraAdultCents: t.extraAdultCents,
      extraBedCents: t.extraBedCents,
      childCents: t.childCents,
      boardCents: t.boardCents,
      discountCents: t.discountCents,
      taxCents: t.taxCents,
      commissionCents: t.commissionCents,
      finalCents: t.foreignFinalCents,
    })),
    adultAmountCents,
    childAmountCents,
    boardAmountCents,
    discountCents: sum(nights, (t) => t.discountCents),
    taxCents: sum(nights, (t) => t.taxCents),
    commissionCents: sum(nights, (t) => t.commissionCents),
    subtotalCents: adultAmountCents + childAmountCents + boardAmountCents,
    totalForeignCents: result.totalForeignCents,
    totalLocalCents: result.totalLocalCents,
    childLines: aggregateChildLines(nights),
    candidate: {
      reason: result.trace.reason,
      agencyId: result.trace.agencyId,
      contractId: result.trace.contractId,
      ratePlanId: result.trace.ratePlanId,
      code: result.candidate.kind === "contract" ? result.candidate.contract.contractCode
        : result.candidate.kind === "rate_plan" ? result.candidate.ratePlan.code : null,
    },
    warnings: result.restrictions.map((r) => ({ code: r.code, message: r.message, date: r.date })),
  };
}
