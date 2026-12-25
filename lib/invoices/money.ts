// Money & VAT helpers for invoicing. All money is INTEGER CENTS — never floats.
//
// Unit prices are GROSS (brutto, VAT included), the way small Austrian hotels
// quote prices. Net and VAT are DERIVED for the breakdown. The VAT breakdown is
// computed PER TAX-RATE GROUP and rounded ONCE per group (not per line) to avoid
// rounding drift. No tax percentage is hardcoded — rates are passed in from the
// configurable tax_rates data.

import type { InvoiceItemKind } from "@/types/domain";

export type LineInput = {
  quantity: number;
  unit_price_gross_cents: number;
  tax_rate_percent: number;
};

export type TaxGroup = {
  tax_rate_percent: number;
  gross_cents: number;
  net_cents: number;
  tax_cents: number;
};

export type InvoiceTotals = {
  groups: TaxGroup[];
  subtotal_net_cents: number;
  tax_total_cents: number;
  total_gross_cents: number;
};

export function roundHalfAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

export function lineGrossCents(quantity: number, unitPriceGrossCents: number): number {
  return roundHalfAwayFromZero(quantity * unitPriceGrossCents);
}

export function netFromGross(grossCents: number, taxRatePercent: number): number {
  return roundHalfAwayFromZero(grossCents / (1 + taxRatePercent / 100));
}

export function computeInvoiceTotals(lines: LineInput[]): InvoiceTotals {
  const grossByRate = new Map<number, number>();
  for (const line of lines) {
    const gross = lineGrossCents(line.quantity, line.unit_price_gross_cents);
    grossByRate.set(line.tax_rate_percent, (grossByRate.get(line.tax_rate_percent) ?? 0) + gross);
  }

  const groups: TaxGroup[] = [...grossByRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rate, gross]) => {
      const net = netFromGross(gross, rate);
      return { tax_rate_percent: rate, gross_cents: gross, net_cents: net, tax_cents: gross - net };
    });

  const total_gross_cents = groups.reduce((sum, g) => sum + g.gross_cents, 0);
  const subtotal_net_cents = groups.reduce((sum, g) => sum + g.net_cents, 0);
  const tax_total_cents = total_gross_cents - subtotal_net_cents;

  return { groups, subtotal_net_cents, tax_total_cents, total_gross_cents };
}

/** Format integer cents as localized money with exactly two visible decimals. */
export function formatMoneyCents(cents: number, currency: string, locale = "de-AT"): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export function formatInvoiceNumber(year: number, counter: number): string {
  return `${year}-${String(counter).padStart(4, "0")}`;
}

/**
 * Configured VAT rate for an invoice line kind. The rows arrive in whatever
 * order the database returns them (an edited row moves), so with several active
 * rates of one kind the highest wins: "other" holds 20 % and 0 %, and an extra
 * must never silently be invoiced without VAT.
 */
export function resolveTaxRatePercent(
  kind: InvoiceItemKind,
  taxRates: { kind: string; rate_percent: number; is_active: boolean }[],
): number | null {
  const targetKind = kind === "extra" ? "other" : kind;
  const matches = taxRates.filter((rate) => rate.is_active && rate.kind === targetKind).map((rate) => Number(rate.rate_percent));
  return matches.length ? Math.max(...matches) : null;
}
