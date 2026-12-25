import { invoiceIsFrozen } from "@/lib/invoices/snapshot";

/** Languages an invoice or folio document can be printed in. */
export const DOCUMENT_LANGUAGES = ["de", "en", "tr"] as const;
export type DocumentLanguage = (typeof DOCUMENT_LANGUAGES)[number];

/**
 * Guest documents follow the hotel's document language, not the screen language
 * of whoever clicks "PDF": a receptionist working in Turkish must not hand an
 * Austrian guest a Turkish invoice. `?lang=` picks another one on purpose.
 */
export function resolveDocumentLanguage(requested: string | null | undefined, hotelDefault: string | null | undefined): DocumentLanguage {
  const known = (value: string | null | undefined) => DOCUMENT_LANGUAGES.find((language) => language === value);
  return known(requested) ?? known(hotelDefault) ?? "de";
}

export const documentLocale = (language: DocumentLanguage) => (language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT");

/** Gross limit of the Austrian small-amount invoice (Kleinbetragsrechnung, § 11 Abs. 6 UStG). */
export const SMALL_INVOICE_LIMIT_CENTS = 40_000;

export type InvoiceGap = "seller_address" | "seller_tax_id" | "recipient_name" | "recipient_address";

/**
 * Mandatory details (§ 11 UStG) a draft still lacks. Reported before issuing,
 * because an issued invoice is locked and could only be cancelled.
 */
export function missingInvoiceDetails(input: {
  status: string | null;
  totalGrossCents: number;
  sellerAddress: string | null | undefined;
  sellerTaxId: string | null | undefined;
  recipientName: string | null | undefined;
  recipientAddress: string | null | undefined;
}): InvoiceGap[] {
  if (invoiceIsFrozen(input.status)) return [];
  const empty = (value: string | null | undefined) => !value?.trim();
  const gaps: InvoiceGap[] = [];
  if (empty(input.sellerAddress)) gaps.push("seller_address");
  if (empty(input.sellerTaxId) && input.totalGrossCents > SMALL_INVOICE_LIMIT_CENTS) gaps.push("seller_tax_id");
  if (input.totalGrossCents > SMALL_INVOICE_LIMIT_CENTS) {
    if (empty(input.recipientName)) gaps.push("recipient_name");
    if (empty(input.recipientAddress)) gaps.push("recipient_address");
  }
  return gaps;
}
