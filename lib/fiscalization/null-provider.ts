import type { FiscalizationPayment, FiscalizationProvider, FiscalizedResult } from "@/lib/fiscalization/provider";

/**
 * NullProvider is the only active implementation today. It never creates or
 * fakes RKSV/TSE signatures, DEP chains, QR codes, or certified receipts. Cash
 * remains operationally recorded but legally unfiscalized until a certified
 * external provider is plugged in through the FiscalizationProvider interface.
 */
export class NullFiscalizationProvider implements FiscalizationProvider {
  async signCashTransaction(payment: FiscalizationPayment): Promise<FiscalizedResult> { void payment; return unfiscalized(); }
  async refundCashTransaction(payment: FiscalizationPayment): Promise<FiscalizedResult> { void payment; return unfiscalized(); }
  async monthlyReceipt(): Promise<FiscalizedResult> { return unfiscalized(); }
  async yearlyReceipt(): Promise<FiscalizedResult> { return unfiscalized(); }
  async status() { return { ready: false, detail: "No certified fiscalization provider is configured; cash is recorded as not_fiscalized only." }; }
}
function unfiscalized(): FiscalizedResult { return { receiptId: null, signature: null, qr: null, status: "not_fiscalized" }; }
