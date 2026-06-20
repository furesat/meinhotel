import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { computeInvoiceTotals, formatMoneyCents, type TaxGroup } from "@/lib/invoices/money";
import type { Invoice, InvoiceItem } from "@/types/domain";

// Server-side PDF rendering with pdf-lib (no headless Chrome — serverless safe).
// StandardFonts use WinAnsi (CP1252) encoding, which covers German diacritics
// and the euro sign but not Turkish-specific letters; sanitizeWinAnsi keeps the
// renderer from throwing on those.

const TURKISH_MAP: Record<string, string> = { "ş": "s", "Ş": "S", "ğ": "g", "Ğ": "G", "ı": "i", "İ": "I" };

function sanitizeWinAnsi(text: string): string {
  let out = "";
  for (const ch of text) {
    if (TURKISH_MAP[ch]) { out += TURKISH_MAP[ch]; continue; }
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0xff || ch === "€") out += ch;
    else out += "?";
  }
  return out;
}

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
  advisorNote: string;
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
  locale?: string;
};

export async function renderInvoicePdf(input: InvoicePdfInput): Promise<Uint8Array> {
  const { invoice, items, hotel, labels } = input;
  const locale = input.locale ?? "de-AT";
  const currency = invoice.currency;
  const money = (cents: number) => sanitizeWinAnsi(formatMoneyCents(cents, currency, locale));
  const totals = computeInvoiceTotals(items.map((i) => ({ quantity: Number(i.quantity), unit_price_gross_cents: i.unit_price_gross_cents, tax_rate_percent: Number(i.tax_rate_percent) })));

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 50;
  const right = pageWidth - margin;
  const muted = rgb(0.4, 0.4, 0.4);
  const black = rgb(0.1, 0.1, 0.1);

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const text = (value: string, x: number, options: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) => {
    page.drawText(sanitizeWinAnsi(value), { x, y, size: options.size ?? 10, font: options.font ?? font, color: options.color ?? black });
  };
  const textRight = (value: string, xRight: number, options: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {}) => {
    const f = options.font ?? font;
    const size = options.size ?? 10;
    const clean = sanitizeWinAnsi(value);
    const width = f.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: xRight - width, y, size, font: f, color: options.color ?? black });
  };
  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 60) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  // Issuer
  text(hotel.legal_name ?? hotel.name, margin, { size: 13, font: bold });
  const issuerAddress = hotel.legal_address ?? [hotel.address_street, [hotel.address_zip, hotel.address_city].filter(Boolean).join(" "), hotel.country].filter(Boolean).join(", ");
  // Title block (right)
  const title = invoice.type === "credit_note" ? labels.creditNoteTitle : labels.invoiceTitle;
  textRight(title, right, { size: 16, font: bold });
  y -= 16;
  for (const line of (issuerAddress || "").split(/\n|, /).filter(Boolean)) { text(line, margin, { size: 9, color: muted }); y -= 12; }
  if (hotel.tax_id) { text(`${labels.taxIdLabel}: ${hotel.tax_id}`, margin, { size: 9, color: muted }); }

  // Number + date (right, aligned under title)
  let yRight = pageHeight - margin - 34;
  const drawRightMeta = (label: string, value: string) => {
    const clean = sanitizeWinAnsi(`${label}: ${value}`);
    const width = font.widthOfTextAtSize(clean, 10);
    page.drawText(clean, { x: right - width, y: yRight, size: 10, font, color: black });
    yRight -= 14;
  };
  drawRightMeta(labels.numberLabel, invoice.invoice_number ?? "—");
  drawRightMeta(labels.dateLabel, (invoice.issued_at ?? invoice.created_at).slice(0, 10));

  y -= 26;

  // Recipient
  text(labels.recipientLabel, margin, { size: 9, font: bold, color: muted });
  y -= 14;
  text(invoice.bill_to_name ?? "—", margin, { size: 11, font: bold });
  y -= 14;
  for (const line of (invoice.bill_to_address ?? "").split("\n").filter(Boolean)) { text(line, margin, { size: 10, color: muted }); y -= 13; }
  if (invoice.bill_to_tax_id) { text(`${labels.taxIdLabel}: ${invoice.bill_to_tax_id}`, margin, { size: 10, color: muted }); y -= 13; }

  y -= 16;

  // Items table header
  const colDesc = margin;
  const colQty = 320;
  const colUnit = 400;
  const colRate = 470;
  const colLine = right;
  const drawItemsHeader = () => {
    text(labels.cols.description, colDesc, { size: 9, font: bold, color: muted });
    textRight(labels.cols.quantity, colUnit - 10, { size: 9, font: bold, color: muted });
    textRight(labels.cols.unit, colRate - 10, { size: 9, font: bold, color: muted });
    textRight(labels.cols.rate, colRate + 30, { size: 9, font: bold, color: muted });
    textRight(labels.cols.lineGross, colLine, { size: 9, font: bold, color: muted });
    y -= 4;
    page.drawLine({ start: { x: margin, y }, end: { x: right, y }, thickness: 0.5, color: muted });
    y -= 14;
  };
  void colQty;
  drawItemsHeader();

  for (const item of items) {
    ensureSpace(16);
    if (y === pageHeight - margin) drawItemsHeader();
    text(item.description, colDesc, { size: 10 });
    textRight(String(Number(item.quantity)), colUnit - 10, { size: 10 });
    textRight(money(item.unit_price_gross_cents), colRate - 10, { size: 10 });
    textRight(`${Number(item.tax_rate_percent)}%`, colRate + 30, { size: 10 });
    textRight(money(item.line_gross_cents), colLine, { size: 10 });
    y -= 15;
  }

  y -= 6;
  page.drawLine({ start: { x: margin, y }, end: { x: right, y }, thickness: 0.5, color: muted });
  y -= 20;

  // VAT breakdown
  ensureSpace(40 + totals.groups.length * 14);
  text(labels.breakdown.title, margin, { size: 10, font: bold });
  y -= 16;
  textRight(labels.breakdown.rate, margin + 120, { size: 9, color: muted });
  textRight(labels.breakdown.net, margin + 240, { size: 9, color: muted });
  textRight(labels.breakdown.tax, margin + 360, { size: 9, color: muted });
  textRight(labels.breakdown.gross, margin + 480, { size: 9, color: muted });
  y -= 14;
  for (const g of totals.groups as TaxGroup[]) {
    textRight(`${g.tax_rate_percent}%`, margin + 120, { size: 10 });
    textRight(money(g.net_cents), margin + 240, { size: 10 });
    textRight(money(g.tax_cents), margin + 360, { size: 10 });
    textRight(money(g.gross_cents), margin + 480, { size: 10 });
    y -= 14;
  }

  y -= 8;
  textRight(`${labels.breakdown.subtotalNet}:`, colRate, { size: 10 }); textRight(money(totals.subtotal_net_cents), colLine, { size: 10 }); y -= 14;
  textRight(`${labels.breakdown.taxTotal}:`, colRate, { size: 10 }); textRight(money(totals.tax_total_cents), colLine, { size: 10 }); y -= 16;
  textRight(`${labels.breakdown.totalGross}:`, colRate, { size: 12, font: bold }); textRight(money(totals.total_gross_cents), colLine, { size: 12, font: bold }); y -= 24;

  // Footer
  ensureSpace(80);
  const footerLines: string[] = [];
  if (hotel.iban) footerLines.push(`IBAN: ${hotel.iban}${hotel.bic ? `  BIC: ${hotel.bic}` : ""}`);
  const contact = [hotel.contact_email, hotel.contact_phone].filter(Boolean).join("  ·  ");
  if (contact) footerLines.push(contact);
  if (hotel.invoice_footer) footerLines.push(...hotel.invoice_footer.split("\n"));
  for (const line of footerLines) { text(line, margin, { size: 8, color: muted }); y -= 11; }
  y -= 6;
  // Advisor note (configurable / verify with Steuerberater).
  for (const line of wrapText(labels.advisorNote, font, 8, right - margin)) { text(line, margin, { size: 7, color: muted }); y -= 9; }

  return doc.save();
}

function wrapText(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = sanitizeWinAnsi(value).split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}
