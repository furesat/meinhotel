/* eslint-disable @typescript-eslint/no-explicit-any */
import { resolveTaxRatePercent } from "@/lib/invoices/money";
import { emptyBuckets, taxBreakdown, type BucketAmounts } from "@/lib/fiscalization/rksv";

/**
 * The VAT mix of what a payment pays, as RKSV buckets:
 *   - invoice payment → the invoice lines;
 *   - POS settlement  → the check lines;
 *   - reservation deposit / folio payment without invoice → the configured
 *     accommodation rate (the stay it prepays).
 * Rates outside the Austrian buckets are returned in `unmappedRates` so the
 * caller can refuse to sign a wrong receipt instead of guessing.
 */
export async function loadPaymentTaxBase(
  supabase: unknown,
  payment: { hotel_id: string; invoice_id?: string | null; pos_check_id?: string | null },
): Promise<{ base: BucketAmounts; unmappedRates: number[] }> {
  const db = supabase as any;
  if (payment.invoice_id) {
    const { data } = await db
      .from("invoice_items")
      .select("line_gross_cents, tax_rate_percent")
      .eq("hotel_id", payment.hotel_id)
      .eq("invoice_id", payment.invoice_id);
    return breakdown((data ?? []).map((l: any) => ({ grossCents: Number(l.line_gross_cents), taxRatePercent: Number(l.tax_rate_percent) })));
  }
  if (payment.pos_check_id) {
    const { data } = await db
      .from("pos_check_items")
      .select("line_gross_cents, tax_rate_percent")
      .eq("hotel_id", payment.hotel_id)
      .eq("check_id", payment.pos_check_id);
    return breakdown((data ?? []).map((l: any) => ({ grossCents: Number(l.line_gross_cents), taxRatePercent: Number(l.tax_rate_percent) })));
  }
  const { data } = await db.from("tax_rates").select("kind, rate_percent, is_active").eq("hotel_id", payment.hotel_id);
  const rate = resolveTaxRatePercent("accommodation", (data ?? []) as any[]);
  if (rate === null) return { base: emptyBuckets(), unmappedRates: [] };
  return breakdown([{ grossCents: 1, taxRatePercent: rate }]);
}

function breakdown(lines: { grossCents: number; taxRatePercent: number }[]) {
  const { buckets, unmappedRates } = taxBreakdown(lines);
  return { base: buckets, unmappedRates };
}
