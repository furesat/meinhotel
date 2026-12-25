import { getCountryName } from "@/lib/countries";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont } from "pdf-lib";
import { computeInvoiceTotals, formatMoneyCents, type TaxGroup } from "@/lib/invoices/money";
import { A4, sanitizeWinAnsi, wrapText } from "@/lib/pdf/core";
import type { Invoice, InvoiceItem } from "@/types/domain";

// Server-side PDF rendering with pdf-lib (no headless Chrome — serverless safe).
// Text sanitizing / wrapping helpers are shared via lib/pdf/core. This is the
// document the guest receives: no hints for the hotel's staff belong in here.

export type InvoiceLabels = {
  invoiceTitle: string;
  creditNoteTitle: string;
  numberLabel: string;
  dateLabel: string;
  recipientLabel: string;
  taxIdLabel: string;
  cols: { description: string; quantity: string; unit: string; rate: string; lineGross: string };
  breakdown: { title: string; net: string; rate: string; tax: string; gross: string; subtotalNet: string; taxTotal: string; totalGross: string };
  serviceLabel: string;
  draftLabel: string;
  pageLabel: string;
};

export type InvoicePdfInput = {
  invoice: Invoice;
  items: InvoiceItem[];
  hotel: {
    name: string;
    legal_name: string | null;
    legal_address: string | null;
    address_street: string | null;
    address_zip: string | null;
    address_city: string | null;
    country: string | null;
    tax_id: string | null;
    iban: string | null;
    bic: string | null;
    invoice_footer: string | null;
    contact_email: string | null;
    contact_phone: string | null;
  };
  labels: InvoiceLabels;
  /** Already localized, in the hotel's time zone. */
  invoiceDate: string;
  /** Localized stay period; omitted for invoices without a reservation. */
  servicePeriod?: string | null;
  /** "Gutschrift zur Rechnung 2026-0001" on a credit note. */
  referenceLine?: string | null;
  locale?: string;
};

export async function renderInvoicePdf(input: InvoicePdfInput): Promise<Uint8Array> {
  const { invoice, items, hotel, labels } = input;
  const locale = input.locale ?? "de-AT";
  const currency = invoice.currency;
  const money = (cents: number) => sanitizeWinAnsi(formatMoneyCents(cents, currency, locale));
  const percent = (value: number) => `${String(value).replace(".", locale === "en-GB" ? "." : ",")} %`;
  const totals = computeInvoiceTotals(items.map((i) => ({ quantity: Number(i.quantity), unit_price_gross_cents: i.unit_price_gross_cents, tax_rate_percent: Number(i.tax_rate_percent) })));

  const doc = await PDFDocument.create();
  const title = invoice.type === "credit_note" ? labels.creditNoteTitle : labels.invoiceTitle;
  doc.setTitle([title, invoice.invoice_number].filter(Boolean).join(" "));
  doc.setAuthor(hotel.legal_name ?? hotel.name);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const { width: pageWidth, height: pageHeight, margin } = A4;
  const right = pageWidth - margin;
  const muted = rgb(0.4, 0.4, 0.4);
  const black = rgb(0.1, 0.1, 0.1);
  const isDraft = invoice.status === "draft";

  const newPage = () => {
    const created = doc.addPage([pageWidth, pageHeight]);
    // A draft has no number and is not an invoice; it must not pass for one.
    if (isDraft) created.drawText(sanitizeWinAnsi(labels.draftLabel.toUpperCase()), { x: 130, y: 300, size: 84, font: bold, color: rgb(0.93, 0.93, 0.93), rotate: degrees(40) });
    return created;
  };
  let page = newPage();
  let y = pageHeight - margin;

  const text = (value: string, x: number, options: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) => {
    page.drawText(sanitizeWinAnsi(value), { x, y, size: options.size ?? 10, font: options.font ?? font, color: options.color ?? black });
  };
  const textRight = (value: string, xRight: number, options: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) => {
    const f = options.font ?? font;
    const size = options.size ?? 10;
    const clean = sanitizeWinAnsi(value);
    page.drawText(clean, { x: xRight - f.widthOfTextAtSize(clean, size), y, size, font: f, color: options.color ?? black });
  };

  // Issuer (left)
  text(hotel.legal_name ?? hotel.name, margin, { size: 13, font: bold });
  textRight(title, right, { size: 16, font: bold });
  const issuerAddress = hotel.legal_address ?? [hotel.address_street, [hotel.address_zip, hotel.address_city].filter(Boolean).join(" "), getCountryName(hotel.country, locale.slice(0, 2))].filter(Boolean).join(", ");
  y -= 16;
  if (hotel.legal_name && hotel.legal_name !== hotel.name) { text(hotel.name, margin, { size: 9, color: muted }); y -= 12; }
  for (const line of (issuerAddress || "").split(/\n|, /).filter(Boolean)) { text(line, margin, { size: 9, color: muted }); y -= 12; }
  if (hotel.tax_id) { text(`${labels.taxIdLabel}: ${hotel.tax_id}`, margin, { size: 9, color: muted }); y -= 12; }
  const issuerEnd = y;

  // Number, date, service period (right, aligned under the title)
  y = pageHeight - margin - 34;
  textRight(`${labels.numberLabel}: ${invoice.invoice_number ?? labels.draftLabel}`, right); y -= 14;
  textRight(`${labels.dateLabel}: ${input.invoiceDate}`, right); y -= 14;
  if (input.servicePeriod) { textRight(`${labels.serviceLabel}: ${input.servicePeriod}`, right); y -= 14; }
  if (input.referenceLine) { textRight(input.referenceLine, right); y -= 14; }
  y = Math.min(issuerEnd, y) - 14;

  // Recipient
  text(labels.recipientLabel, margin, { size: 9, font: bold, color: muted });
  y -= 14;
  text(invoice.bill_to_name ?? "—", margin, { size: 11, font: bold });
  y -= 14;
  for (const line of (invoice.bill_to_address ?? "").split("\n").filter(Boolean)) { text(line, margin, { size: 10, color: muted }); y -= 13; }
  if (invoice.bill_to_tax_id) { text(`${labels.taxIdLabel}: ${invoice.bill_to_tax_id}`, margin, { size: 10, color: muted }); y -= 13; }

  y -= 16;

  // Items table: right edges of the numeric columns; the description wraps.
  const colDesc = margin;
  const colQty = 332;
  const colUnit = 424;
  const colRate = 466;
  const colLine = right;
  const descWidth = 250;
  const drawItemsHeader = () => {
    text(labels.cols.description, colDesc, { size: 8.5, font: bold, color: muted });
    textRight(labels.cols.quantity, colQty, { size: 8.5, font: bold, color: muted });
    textRight(labels.cols.unit, colUnit, { size: 8.5, font: bold, color: muted });
    textRight(labels.cols.rate, colRate, { size: 8.5, font: bold, color: muted });
    textRight(labels.cols.lineGross, colLine, { size: 8.5, font: bold, color: muted });
    y -= 4;
    page.drawLine({ start: { x: margin, y }, end: { x: right, y }, thickness: 0.5, color: muted });
    y -= 14;
  };
  const ensureSpace = (needed: number, repeatHeader = false) => {
    if (y - needed >= margin + 20) return;
    page = newPage();
    y = pageHeight - margin;
    if (repeatHeader) drawItemsHeader();
  };
  drawItemsHeader();

  for (const item of items) {
    const lines = wrapText(item.description, font, 10, descWidth);
    ensureSpace(lines.length * 12 + 4, true);
    text(lines[0] ?? "", colDesc);
    textRight(String(Number(item.quantity)).replace(".", locale === "en-GB" ? "." : ","), colQty);
    textRight(money(item.unit_price_gross_cents), colUnit);
    textRight(percent(Number(item.tax_rate_percent)), colRate);
    textRight(money(item.line_gross_cents), colLine);
    for (const line of lines.slice(1)) { y -= 12; text(line, colDesc); }
    y -= 15;
  }

  y -= 6;
  page.drawLine({ start: { x: margin, y }, end: { x: right, y }, thickness: 0.5, color: muted });
  y -= 20;

  // VAT breakdown and totals stay together on one page.
  ensureSpace(90 + totals.groups.length * 14);
  text(labels.breakdown.title, margin, { size: 10, font: bold });
  y -= 16;
  textRight(labels.breakdown.rate, margin + 120, { size: 9, color: muted });
  textRight(labels.breakdown.net, margin + 240, { size: 9, color: muted });
  textRight(labels.breakdown.tax, margin + 360, { size: 9, color: muted });
  textRight(labels.breakdown.gross, colLine, { size: 9, color: muted });
  y -= 14;
  for (const g of totals.groups as TaxGroup[]) {
    textRight(percent(g.tax_rate_percent), margin + 120);
    textRight(money(g.net_cents), margin + 240);
    textRight(money(g.tax_cents), margin + 360);
    textRight(money(g.gross_cents), colLine);
    y -= 14;
  }

  y -= 8;
  const totalsLabel = colLine - 90;
  textRight(`${labels.breakdown.subtotalNet}:`, totalsLabel); textRight(money(totals.subtotal_net_cents), colLine); y -= 14;
  textRight(`${labels.breakdown.taxTotal}:`, totalsLabel); textRight(money(totals.tax_total_cents), colLine); y -= 16;
  textRight(`${labels.breakdown.totalGross}:`, totalsLabel, { size: 12, font: bold }); textRight(money(totals.total_gross_cents), colLine, { size: 12, font: bold }); y -= 30;

  // Payment details, contact and the hotel's own footer text
  const footerLines: string[] = [];
  if (hotel.iban) footerLines.push(`IBAN: ${hotel.iban}${hotel.bic ? `  ·  BIC: ${hotel.bic}` : ""}`);
  const contact = [hotel.contact_email, hotel.contact_phone].filter(Boolean).join("  ·  ");
  if (contact) footerLines.push(contact);
  if (hotel.invoice_footer) footerLines.push(...wrapText(hotel.invoice_footer, font, 8, right - margin));
  ensureSpace(footerLines.length * 11);
  for (const line of footerLines) { text(line, margin, { size: 8, color: muted }); y -= 11; }

  const pages = doc.getPages();
  if (pages.length > 1) {
    pages.forEach((sheet, index) => {
      const label = sanitizeWinAnsi(`${labels.pageLabel} ${index + 1} / ${pages.length}`);
      sheet.drawText(label, { x: right - font.widthOfTextAtSize(label, 8), y: margin - 24, size: 8, font, color: muted });
    });
  }

  return doc.save();
}
