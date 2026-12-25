import { countryLabel } from "@/lib/geo/countries";
import { NextResponse } from "next/server";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { documentLocale, resolveDocumentLanguage } from "@/lib/invoices/document";
import { formatHotelDate } from "@/lib/dates/format";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { hotelToday } from "@/lib/front-office/metrics";
import { nightsBetween } from "@/lib/dates";
import { buildFolio, type FolioEntry, type FolioInvoice, type FolioInvoiceItem, type FolioPayment } from "@/lib/payments/folio";
import { renderFolioPdf, type FolioPdfLabels } from "@/lib/payments/folio-pdf";
import { loadInvoicedFolioEntryIds } from "@/server/invoices/folio-links";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const documentType = new URL(request.url).searchParams.get("type") === "proforma" ? "proforma" : "folio";
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const { data: reservation } = await supabase
    .from("reservations")
    .select(
      "id, check_in, check_out, rooms(number), guests(first_name, last_name, company_name, billing_address, address_line, city, zip, country)",
    )
    .eq("id", id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (!reservation) return new NextResponse("Not found", { status: 404 });

  const [{ data: invoicesData }, { data: paymentsData }, { data: entriesData }] = await Promise.all([
    supabase
      .from("invoices")
      .select("id, invoice_number, type, status, total_gross_cents, currency, issued_at, created_at")
      .eq("hotel_id", hotel.id)
      .eq("reservation_id", id),
    supabase
      .from("payments")
      .select("id, type, method, amount_cents, currency, paid_at, reference, notes, invoice_id, reservation_id, fiscal_status")
      .eq("hotel_id", hotel.id)
      .eq("reservation_id", id)
      .order("paid_at", { ascending: true }),
    // The guest's own statement used to be built from invoices and payments
    // only, so every folio charge — minibar, restaurant, POS room posting,
    // manually booked extras — was missing from the document handed over at
    // check-out. buildFolio suppresses the already-invoiced accommodation twin,
    // so adding these cannot double the room charge.
    (supabase.from("folio_entries" as never) as unknown as {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          eq: (column: string, value: string) => {
            order: (column: string, options: { ascending: boolean }) => Promise<{ data: unknown }>;
          };
        };
      };
    })
      .select("id, entry_type, description, amount_cents, posting_date, invoice_id, payment_id, notes, target_window, source")
      .eq("hotel_id", hotel.id)
      .eq("reservation_id", id)
      .order("posting_date", { ascending: true }),
  ]);

  const invoices = (invoicesData ?? []) as FolioInvoice[];
  const invoiceIds = invoices.map((invoice) => invoice.id);
  let invoiceItems: FolioInvoiceItem[] = [];
  if (invoiceIds.length) {
    const { data: itemsData } = await supabase
      .from("invoice_items")
      .select("id, invoice_id, description, line_gross_cents")
      .eq("hotel_id", hotel.id)
      .in("invoice_id", invoiceIds)
      .order("sort_order")
      .order("description");
    invoiceItems = (itemsData ?? []) as FolioInvoiceItem[];
  }
  const payments = (paymentsData ?? []) as FolioPayment[];

  const folioEntries = (entriesData ?? []) as FolioEntry[];
  const invoicedFolioEntryIds = await loadInvoicedFolioEntryIds(supabase, hotel.id, invoices);

  const language = resolveDocumentLanguage(new URL(request.url).searchParams.get("lang"), hotel.default_language);
  const folio = buildFolio({ invoices, invoiceItems, payments, folioEntries, currency: hotel.currency, invoicedFolioEntryIds, timezone: hotel.timezone, language });
  const s = getPaymentStrings(language);
  const locale = documentLocale(language);

  const guest = (reservation.guests ?? null) as Record<string, string | null> | null;
  const guestName = guest
    ? [guest.first_name, guest.last_name].filter(Boolean).join(" ") || guest.company_name || "—"
    : "—";
  const guestAddress = guest
    ? guest.billing_address ||
      [guest.address_line, [guest.zip, guest.city].filter(Boolean).join(" "), countryLabel(guest.country, language)]
        .filter(Boolean)
        .join("\n")
    : null;
  const room = (reservation.rooms ?? null) as { number?: string } | null;

  const labels: FolioPdfLabels = {
    title: s.accountStatement,
    internalNote: s.folioNote,
    guest: s.guest,
    reservation: s.reservation,
    room: s.room,
    stay: s.stay,
    nights: s.nights,
    generatedAt: s.generatedAt,
    page: s.page,
    date: s.date,
    description: s.description,
    debit: s.debit,
    credit: s.credit,
    balance: s.balance,
    charges: s.charges,
    payments: s.payments,
    refunds: s.refunds,
    openBalance: s.openBalance,
    status: s.status,
    noRows: s.noFolioRows,
    rowTypes: s.rowTypes,
    statuses: s.statuses,
  };

  const bytes = await renderFolioPdf({
    folio,
    hotel: {
      name: hotel.name,
      legal_name: hotel.legal_name,
      legal_address: hotel.legal_address,
      address_street: hotel.address_street,
      address_zip: hotel.address_zip,
      address_city: hotel.address_city,
      country: hotel.country,
      tax_id: hotel.tax_id,
      contact_email: hotel.contact_email,
      contact_phone: hotel.contact_phone,
      iban: hotel.iban,
      bic: hotel.bic,
    },
    meta: {
      guestName,
      guestAddress,
      reference: id.slice(0, 8),
      room: room?.number ?? null,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
      nights: nightsBetween(reservation.check_in, reservation.check_out),
    },
    labels,
    locale,
    documentType,
    generatedOn: hotelToday(hotel.timezone),
    formatDate: (value) => formatHotelDate(value, language),
  });

  const filename = `${documentType}-${room?.number ? `${room.number}-` : ""}${id.slice(0, 8)}.pdf`;
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
