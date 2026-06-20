export type PaymentLike = { type: "charge" | "refund"; amount_cents: number };
export type PaymentStatus = "unpaid" | "partially_paid" | "paid" | "overpaid";
export function netPaidCents(payments: PaymentLike[]) { return payments.reduce((sum, p) => sum + (p.type === "charge" ? p.amount_cents : -p.amount_cents), 0); }
export function invoiceBalance(totalGrossCents: number, payments: PaymentLike[]) { return totalGrossCents - netPaidCents(payments); }
export function paymentStatus(totalGrossCents: number, payments: PaymentLike[]): PaymentStatus {
  const paid = netPaidCents(payments);
  if (paid <= 0) return "unpaid";
  if (paid < totalGrossCents) return "partially_paid";
  if (paid === totalGrossCents) return "paid";
  return "overpaid";
}
export function methodSummary(payments: Array<PaymentLike & { method: string }>) {
  return payments.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.method]: (acc[p.method] ?? 0) + (p.type === "charge" ? p.amount_cents : -p.amount_cents) }), {});
}
