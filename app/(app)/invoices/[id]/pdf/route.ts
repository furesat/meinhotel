import { NextResponse } from "next/server";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getInvoiceStrings } from "@/lib/invoices-i18n";
import { renderInvoicePdf, type InvoiceLabels } from "@/lib/invoices/pdf";
import { sellerForInvoice } from "@/lib/invoices/snapshot";
import type { Invoice, InvoiceItem } from "@/types/domain";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const { data: invoice } = await supabase.from("invoices").select("*").eq("id", id).eq("hotel_id", hotel.id).maybeSingle();
  if (!invoice) return new NextResponse("Not found", { status: 404 });
  const { data: itemsData } = await supabase.from("invoice_items").select("*").eq("invoice_id", id).eq("hotel_id", hotel.id).order("sort_order").order("description");

  const language = await getAppLanguage();
  const s = getInvoiceStrings(language);
  const locale = language === "tr" ? "tr-TR" : "de-AT";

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
    advisorNote: s.advisorNote,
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
    locale,
  });

  const number = (invoice as Invoice).invoice_number ?? `draft-${id.slice(0, 8)}`;
  const filename = `${(invoice as Invoice).type === "credit_note" ? "credit-note" : "invoice"}-${number}.pdf`;

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
