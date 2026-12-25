import { getCountryName } from "@/lib/countries";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { formatHotelDateRange, formatHotelDateTime } from "@/lib/dates/format";
import { formatMoneyCents } from "@/lib/invoices/money";
import { PrintButton } from "@/components/payments/print-button";
import { retryPaymentFiscalization } from "@/server/actions/payments";
import type { Payment } from "@/types/domain";

type ReceiptPayment = Payment & {
  reservations?: {
    id: string;
    check_in: string;
    check_out: string;
    rooms?: { number: string } | null;
    guests?: { first_name: string | null; last_name: string | null; company_name: string | null } | null;
  } | null;
  invoices?: { id: string; invoice_number: string | null; bill_to_name: string | null } | null;
};

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) notFound();
  const lang = await getAppLanguage();
  const s = getPaymentStrings(lang);
  const supabase = await createClient();
  const { data: pData } = await supabase
    .from("payments")
    .select(
      "*, reservations!payments_reservation_id_fkey(id, check_in, check_out, rooms(number), guests(first_name, last_name, company_name)), invoices!payments_invoice_id_fkey(id, invoice_number, bill_to_name)",
    )
    .eq("id", id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  const p = pData as ReceiptPayment | null;
  if (!p) notFound();

  const guest = p.reservations?.guests ?? null;
  const guestName = guest
    ? [guest.first_name, guest.last_name].filter(Boolean).join(" ") || guest.company_name || "—"
    : p.invoices?.bill_to_name ?? "—";
  const issuerAddress =
    hotel.legal_address ??
    [hotel.address_street, [hotel.address_zip, hotel.address_city].filter(Boolean).join(" "), getCountryName(hotel.country, lang)]
      .filter(Boolean)
      .join("\n");
  const signed = p.type === "refund" ? "−" : "";

  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4 sm:p-8 print:p-0">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link href="/payments" className="text-sm text-muted-foreground underline">
          ← {s.back}
        </Link>
        <PrintButton label={s.print} />
      </div>

      <div className="space-y-5 rounded-2xl border bg-white p-6 shadow-soft print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
          <div>
            <p className="text-base font-bold">{hotel.legal_name ?? hotel.name}</p>
            {issuerAddress ? (
              <p className="whitespace-pre-line text-xs text-muted-foreground">{issuerAddress}</p>
            ) : null}
            {hotel.tax_id ? <p className="text-xs text-muted-foreground">{hotel.tax_id}</p> : null}
          </div>
          <div className="text-right">
            <h1 className="text-lg font-semibold">{s.internalReceipt}</h1>
            <p className="text-xs text-muted-foreground">#{p.id.slice(0, 8).toUpperCase()}</p>
          </div>
        </header>

        {(p.method === "cash" || p.method === "card") && p.fiscal_status !== "signed" ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {s.notOfficial}
          </div>
        ) : null}

        {(p.method === "cash" || p.method === "card") && (p.fiscal_status === "pending" || p.fiscal_status === "failed") ? (
          <form action={retryPaymentFiscalization} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <input type="hidden" name="payment_id" value={p.id} />
            <input type="hidden" name="return_to" value={`/payments/${p.id}/receipt`} />
            <p>{s.fiscalizationAttention}</p>
            <button type="submit" className="min-h-10 rounded-xl border border-amber-300 bg-white px-3 font-medium text-amber-950 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700">
              {s.retryFiscalization}
            </button>
          </form>
        ) : null}

        <div className="text-center">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{s.amount}</p>
          <p className="text-3xl font-bold tabular-nums">
            {signed}
            {formatMoneyCents(p.amount_cents, p.currency)}
          </p>
          <p className="text-sm text-muted-foreground">
            {s.types[p.type as "charge"]} · {s.methods[p.method as "cash"]}
          </p>
        </div>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <Row label={s.time} value={formatHotelDateTime(p.paid_at, hotel.timezone, lang)} />
          <Row label={s.guest} value={guestName} />
          <Row
            label={s.reservation}
            value={
              p.reservations
                ? `${p.reservations.rooms?.number ? `${s.room} ${p.reservations.rooms.number} · ` : ""}${formatHotelDateRange(p.reservations.check_in, p.reservations.check_out, lang)}`
                : "—"
            }
          />
          <Row label={s.invoice} value={p.invoices?.invoice_number ?? "—"} />
          <Row label={s.reference} value={p.reference ?? "—"} />
          <Row label={s.fiscalStatus} value={p.fiscal_status ? s.fiscal[p.fiscal_status as "not_required"] : "—"} />
          {p.notes ? <Row label={s.notes} value={p.notes} full /> : null}
        </dl>
      </div>
    </main>
  );
}

function Row({ label, value, full }: { label: string; value: string; full?: boolean }) {
  return (
    <div className={`rounded-xl border bg-slate-50/60 px-3 py-2 ${full ? "sm:col-span-2" : ""}`}>
      <dt className="text-xs font-semibold uppercase text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
