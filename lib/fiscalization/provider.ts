export type FiscalizedResult = { receiptId: string | null; signature: string | null; qr: string | null; status: "not_fiscalized" | "signed" | "pending" | "failed" };
export type FiscalizationPayment = { id: string; providerRequestKey: string; type: "charge" | "refund"; method: "cash" | "card" | "bank_transfer" | "online"; amount_cents: number; currency: string; paid_at: string; reference?: string | null };

export interface FiscalizationProvider {
  signCashTransaction(payment: FiscalizationPayment): Promise<FiscalizedResult>;
  refundCashTransaction(payment: FiscalizationPayment): Promise<FiscalizedResult>;
  monthlyReceipt(): Promise<FiscalizedResult>;
  yearlyReceipt(): Promise<FiscalizedResult>;
  status(): Promise<{ ready: boolean; detail: string }>;
}
