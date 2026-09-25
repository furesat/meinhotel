import type { FiscalReceipt } from "@/lib/fiscalization/rksv";

export type FiscalizedResult = { receiptId: string | null; signature: string | null; qr: string | null; status: "not_fiscalized" | "signed" | "pending" | "failed" };

/**
 * The one seam a certified RKSV signer implements (fiskaltrust.Middleware,
 * an A-Trust/GlobalTrust cloud signature with an RKSV engine, …). It receives
 * a complete receipt — kind, cash-register id, VAT buckets — and returns the
 * signed receipt id, signature and the machine-readable QR payload. Signing,
 * the receipt chain, the turnover counter, DEP and FinanzOnline registration
 * live behind this interface, never in the PMS.
 */
export interface FiscalizationProvider {
  signReceipt(receipt: FiscalReceipt): Promise<FiscalizedResult>;
  status(): Promise<{ ready: boolean; detail: string }>;
}
