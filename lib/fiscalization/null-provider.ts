import type { FiscalizationProvider, FiscalizedResult } from "@/lib/fiscalization/provider";
import type { FiscalReceipt } from "@/lib/fiscalization/rksv";

/**
 * NullProvider is the only active implementation today. It never creates or
 * fakes RKSV/TSE signatures, DEP chains, QR codes, or certified receipts. Cash
 * and card are recorded but legally unfiscalized until a certified external
 * provider is plugged in through the FiscalizationProvider interface.
 */
export class NullFiscalizationProvider implements FiscalizationProvider {
  async signReceipt(receipt: FiscalReceipt): Promise<FiscalizedResult> {
    void receipt;
    return { receiptId: null, signature: null, qr: null, status: "not_fiscalized" };
  }
  async status() {
    return { ready: false, detail: "No certified fiscalization provider is configured; cash and card are recorded as not_fiscalized only." };
  }
}
