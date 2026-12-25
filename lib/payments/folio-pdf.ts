import { getCountryName } from "@/lib/countries";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { formatMoneyCents } from "@/lib/invoices/money";
import { A4, sanitizeWinAnsi, wrapText } from "@/lib/pdf/core";
import type { FolioRowType, FolioSummary } from "@/lib/payments/folio";
import type { PaymentStatus } from "@/lib/payments/balances";

export type FolioPdfLabels = {
  title: string;
  internalNote: string;
  guest: string;
  reservation: string;
  room: string;
  stay: string;
  nights: string;
  generatedAt: string;
  page: string;
  date: string;
  description: string;
  debit: string;
  credit: string;
  balance: string;
  charges: string;
  payments: string;
  refunds: string;
  openBalance: string;
  status: string;
  noRows: string;
  rowTypes: Record<FolioRowType, string>;
  statuses: Record<PaymentStatus, string>;
};

export type FolioPdfHotel = {
  name: string;
  legal_name: string | null;
  legal_address: string | null;
  address_street: string | null;
  address_zip: string | null;
  address_city: string | null;
  country: string | null;
  tax_id: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  iban: string | null;
  bic: string | null;
};

export type FolioPdfMeta = {
  guestName: string;
  guestAddress?: string | null;
  reference?: string | null;
  room?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  nights?: number | null;
};

export type FolioPdfInput = {
  folio: FolioSummary;
  hotel: FolioPdfHotel;
  meta: FolioPdfMeta;
  labels: FolioPdfLabels;
  locale?: string;
  documentType?: "folio" | "proforma";
  /** Document date in the hotel's time zone (YYYY-MM-DD). */
  generatedOn?: string;
  /** Turns an ISO date into the document language. */
  formatDate?: (isoDate: string) => string;
};

export async function renderFolioPdf(input: FolioPdfInput): Promise<Uint8Array> {
  const { folio, hotel, meta, labels } = input;
  const locale = input.locale ?? "de-AT";
  const currency = folio.currency;
  const date = input.formatDate ?? ((value: string) => value);
  const money = (cents: number) => sanitizeWinAnsi(formatMoneyCents(cents, currency, locale));

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const { width: pageWidth, height: pageHeight, margin } = A4;
  const right = pageWidth - margin;
  const muted = rgb(0.4, 0.4, 0.4);
  const black = rgb(0.1, 0.1, 0.1);
  const line = rgb(0.82, 0.82, 0.82);

  // Ledger column anchors (right-aligned numbers).
  const colDate = margin;
  const colDesc = margin + 70;
  const colDebit = right - 230;
  const colCredit = right - 115;
  const colBalance = right;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  let pageNumber = 1;

  const text = (
    value: string,
    x: number,
    options: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {},
  ) => {
    page.drawText(sanitizeWinAnsi(value), {
      x,
      y,
      size: options.size ?? 10,
      font: options.font ?? font,
      color: options.color ?? black,
    });
  };
  const textRight = (
    value: string,
    xRight: number,
    options: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {},
  ) => {
    const f = options.font ?? font;
    const size = options.size ?? 10;
    const clean = sanitizeWinAnsi(value);
    page.drawText(clean, {
      x: xRight - f.widthOfTextAtSize(clean, size),
      y,
      size,
      font: f,
      color: options.color ?? black,
    });
  };
  const rule = (thickness = 0.5, color = line) => {
    page.drawLine({ start: { x: margin, y }, end: { x: right, y }, thickness, color });
  };
  const footer = () => {
    page.drawText(sanitizeWinAnsi(`${labels.page} ${pageNumber}`), {
      x: right - 40,
      y: margin - 24,
      size: 8,
      font,
      color: muted,
    });
  };

  const drawLedgerHeader = () => {
    text(labels.date, colDate, { size: 8, font: bold, color: muted });
    text(labels.description, colDesc, { size: 8, font: bold, color: muted });
    textRight(labels.debit, colDebit, { size: 8, font: bold, color: muted });
    textRight(labels.credit, colCredit, { size: 8, font: bold, color: muted });
    textRight(labels.balance, colBalance, { size: 8, font: bold, color: muted });
    y -= 4;
    rule();
    y -= 14;
  };
  const newPage = () => {
    footer();
    page = doc.addPage([pageWidth, pageHeight]);
    pageNumber += 1;
    y = pageHeight - margin;
    drawLedgerHeader();
  };
  const ensureRow = (needed = 16) => {
    if (y - needed < margin + 40) newPage();
  };

  // ---- Header: issuer (left) + title (right) ----
  text(hotel.legal_name ?? hotel.name, margin, { size: 13, font: bold });
  textRight(input.documentType === "proforma" ? `PROFORMA · ${labels.title}` : labels.title, right, { size: 15, font: bold });
  y -= 16;
  const issuerAddress =
    hotel.legal_address ??
    [hotel.address_street, [hotel.address_zip, hotel.address_city].filter(Boolean).join(" "), getCountryName(hotel.country, locale.slice(0, 2))]
      .filter(Boolean)
      .join(", ");
  for (const segment of (issuerAddress || "").split(/\n|, /).filter(Boolean)) {
    text(segment, margin, { size: 9, color: muted });
    y -= 11;
  }
  if (hotel.tax_id) {
    text(`${hotel.tax_id}`, margin, { size: 9, color: muted });
    y -= 11;
  }
  // Generated date under the title (right).
  textRight(`${labels.generatedAt}: ${date(input.generatedOn ?? new Date().toISOString().slice(0, 10))}`, right, {
    size: 9,
    color: muted,
  });

  y -= 18;
  rule();
  y -= 18;

  // ---- Guest / reservation block ----
  text(labels.guest, margin, { size: 8, font: bold, color: muted });
  y -= 13;
  text(meta.guestName || "—", margin, { size: 11, font: bold });
  y -= 13;
  for (const segment of (meta.guestAddress ?? "").split("\n").filter(Boolean)) {
    text(segment, margin, { size: 9, color: muted });
    y -= 11;
  }
  const stayParts: string[] = [];
  if (meta.room) stayParts.push(`${labels.room} ${meta.room}`);
  if (meta.checkIn && meta.checkOut)
    stayParts.push(`${date(meta.checkIn)} – ${date(meta.checkOut)}`);
  if (meta.nights != null) stayParts.push(`${meta.nights} ${labels.nights}`);
  if (stayParts.length) {
    text(`${labels.stay}: ${stayParts.join("  ·  ")}`, margin, { size: 9, color: muted });
    y -= 11;
  }
  if (meta.reference) {
    text(`${labels.reservation}: ${meta.reference}`, margin, { size: 9, color: muted });
    y -= 11;
  }

  y -= 10;

  // ---- Ledger ----
  drawLedgerHeader();
  if (!folio.rows.length) {
    text(labels.noRows, colDate, { size: 10, color: muted });
    y -= 16;
  }
  for (const row of folio.rows) {
    const descLines = wrapText(
      `${labels.rowTypes[row.type]} — ${row.description}`,
      font,
      9,
      colDebit - colDesc - 12,
    );
    ensureRow(Math.max(16, descLines.length * 11 + 4));
    text(date(row.date), colDate, { size: 9, color: muted });
    // Numbers align to the first line of the (possibly wrapped) description.
    const firstLineY = y;
    descLines.forEach((descLine, index) => {
      if (index > 0) y -= 11;
      text(descLine, colDesc, { size: 9 });
    });
    const lastLineY = y;
    y = firstLineY;
    textRight(row.debit_cents ? money(row.debit_cents) : "—", colDebit, { size: 9 });
    textRight(row.credit_cents ? money(row.credit_cents) : "—", colCredit, { size: 9 });
    textRight(money(row.balance_cents), colBalance, { size: 9, font: bold });
    y = lastLineY;
    y -= 14;
  }

  y -= 2;
  rule();
  y -= 18;

  // ---- Totals ----
  ensureRow(90);
  const totalLine = (label: string, value: string, strong = false) => {
    textRight(`${label}:`, colCredit, { size: strong ? 11 : 10, font: strong ? bold : font });
    textRight(value, colBalance, { size: strong ? 11 : 10, font: strong ? bold : font });
    y -= strong ? 18 : 14;
  };
  totalLine(labels.charges, money(folio.totalChargesCents));
  totalLine(labels.payments, money(folio.totalPaymentsCents));
  if (folio.totalRefundsCents) totalLine(labels.refunds, money(folio.totalRefundsCents));
  totalLine(labels.openBalance, money(folio.openBalanceCents), true);
  textRight(`${labels.status}: ${labels.statuses[folio.status]}`, colBalance, {
    size: 9,
    color: muted,
  });
  y -= 24;

  // ---- Footer note ----
  ensureRow(60);
  const footerBits: string[] = [];
  const contact = [hotel.contact_email, hotel.contact_phone].filter(Boolean).join("  ·  ");
  if (contact) footerBits.push(contact);
  if (hotel.iban) footerBits.push(`IBAN: ${hotel.iban}${hotel.bic ? `  BIC: ${hotel.bic}` : ""}`);
  for (const bit of footerBits) {
    text(bit, margin, { size: 8, color: muted });
    y -= 11;
  }
  y -= 4;
  for (const noteLine of wrapText(labels.internalNote, font, 7, right - margin)) {
    text(noteLine, margin, { size: 7, color: muted });
    y -= 9;
  }

  footer();
  return doc.save();
}
