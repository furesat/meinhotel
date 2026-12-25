import { NextResponse } from "next/server";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getInvoiceStrings } from "@/lib/invoices-i18n";
import { renderInvoicePdf, type InvoiceLabels } from "@/lib/invoices/pdf";
import { documentLocale, resolveDocumentLanguage } from "@/lib/invoices/document";
import { sellerForInvoice, staySnapshotForInvoice } from "@/lib/invoices/snapshot";
import { getTodayInTimeZone } from "@/lib/dates";
import { formatHotelDate, formatHotelDateRange } from "@/lib/dates/format";
import type { Invoice, InvoiceItem } from "@/types/domain";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const { data: invoice } = await supabase.from("invoices").select("*").eq("id", id).eq("hotel_id", hotel.id).maybeSingle();
  if (!invoice) return new NextResponse("Not found", { status: 404 });
  const { data: itemsData } = await supabase.from("invoice_items").select("*").eq("invoice_id", id).eq("hotel_id", hotel.id).order("sort_order").order("description");

  const inv = invoice as Invoice;
  // The stay period is a mandatory invoice detail (§ 11 UStG): frozen with an
  // issued invoice, read live for a draft.
  const [{ data: reservation }, { data: original }] = await Promise.all([
    inv.reservation_id
      ? supabase.from("reservations").select("check_in, check_out").eq("id", inv.reservation_id).eq("hotel_id", hotel.id).maybeSingle()
      : Promise.resolve({ data: null }),
    inv.cancels_invoice_id
      ? supabase.from("invoices").select("invoice_number").eq("id", inv.cancels_invoice_id).eq("hotel_id", hotel.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const stay = staySnapshotForInvoice(inv);

  const language = resolveDocumentLanguage(new URL(request.url).searchParams.get("lang"), hotel.default_language);
  const s = getInvoiceStrings(language);
  const locale = documentLocale(language);

  const labels: InvoiceLabels = {
    invoiceTitle: s.type.invoice,
    creditNoteTitle: s.type.credit_note,
    numberLabel: s.columns.number,
    dateLabel: s.invoiceDate,
    recipientLabel: s.recipient.title,
    taxIdLabel: s.issuer.taxId,
    cols: { description: s.items.description, quantity: s.items.quantity, unit: s.items.unitGross, rate: s.items.taxRate, lineGross: s.items.lineGross },
    breakdown: { title: s.breakdown.title, net: s.breakdown.net, rate: s.breakdown.rate, tax: s.breakdown.tax, gross: s.breakdown.gross, subtotalNet: s.breakdown.subtotalNet, taxTotal: s.breakdown.taxTotal, totalGross: s.breakdown.totalGross },
    serviceLabel: s.serviceDate,
    draftLabel: s.status.draft,
    pageLabel: s.page,
  };

  // Issued/cancelled invoices render from the frozen seller snapshot; drafts
  // preview the live hotel record. So a later hotel rename never alters an
  // already-issued legal document.
  const seller = sellerForInvoice(invoice as { status: string | null }, {
    name: hotel.name,
    legal_name: hotel.legal_name,
    legal_address: hotel.legal_address,
    address_street: hotel.address_street,
    address_zip: hotel.address_zip,
    address_city: hotel.address_city,
    country: hotel.country,
    tax_id: hotel.tax_id,
    iban: hotel.iban,
    bic: hotel.bic,
    invoice_footer: hotel.invoice_footer,
    contact_email: hotel.contact_email,
    contact_phone: hotel.contact_phone,
  });

  const bytes = await renderInvoicePdf({
    invoice: invoice as Invoice,
    items: (itemsData ?? []) as InvoiceItem[],
    hotel: seller,
    labels,
    invoiceDate: formatHotelDate(getTodayInTimeZone(hotel.timezone, new Date(inv.issued_at ?? inv.created_at)), language),
    servicePeriod: formatHotelDateRange(stay?.checkIn ?? reservation?.check_in, stay?.checkOut ?? reservation?.check_out, language) || null,
    referenceLine: inv.type === "credit_note" && original?.invoice_number ? s.creditNoteFor(original.invoice_number) : null,
    locale,
  });

  const number = inv.invoice_number ?? `draft-${id.slice(0, 8)}`;
  const filename = `${inv.type === "credit_note" ? "credit-note" : "invoice"}-${number}.pdf`;

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
