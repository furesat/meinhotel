import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { formatMoneyCents } from "@/lib/invoices/money";
import { hotelToday } from "@/lib/front-office/metrics";

const copy = {
  de: {
    heading: "Front Office", title: "Frontkasse",
    subtitle: "Zahlungseingänge und Kassenumsätze zum ausgewählten Datum.",
    refresh: "Aktualisieren", payments: "Zahlungen",
    methods: { cash: "Bar", card: "Karte", bank_transfer: "Überweisung", online: "Online" },
    refunds: "Erstattungen", net: "Nettosumme",
    transactions: "Kassenbewegungen", cashier: "Kassierer nicht erfasst",
    empty: "Keine Transaktionen für dieses Datum.",
  },
  en: {
    heading: "Front Office", title: "Front cash",
    subtitle: "Payments received and cash desk totals for the selected date.",
    refresh: "Refresh", payments: "Payments",
    methods: { cash: "Cash", card: "Card", bank_transfer: "Bank transfer", online: "Online" },
    refunds: "Refunds", net: "Net total",
    transactions: "Cash transactions", cashier: "Cashier not recorded",
    empty: "No transactions for this date.",
  },
  tr: {
    heading: "Ön Büro", title: "Ön Kasa",
    subtitle: "Seçilen tarihte tahsil edilen ödemeler ve kasa toplamları.",
    refresh: "Yenile", payments: "Ödemeler",
    methods: { cash: "Nakit", card: "Kart", bank_transfer: "Banka havalesi", online: "Çevrimiçi" },
    refunds: "İadeler", net: "Net toplam",
    transactions: "Kasa hareketleri", cashier: "Kasiyer kaydı yok",
    empty: "Bu tarihte işlem yok.",
  },
};

export default async function FrontCashPage({
  searchParams,
}: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const t = copy[language];
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;

  const params = (await searchParams) ?? {};
  const date = typeof params.date === "string" ? params.date : hotelToday(hotel.timezone);
  const supabase = await createClient();
  const { data } = await supabase.from("payments")
    .select("*, reservations(id, rooms(number), guests(first_name,last_name))")
    .eq("hotel_id", hotel.id)
    .gte("paid_at", `${date}T00:00:00`)
    .lt("paid_at", `${date}T23:59:59`)
    .order("paid_at", { ascending: false });
  const payments = data ?? [];
  const methods = ["cash", "card", "bank_transfer", "online"] as const;
  const total = (method: string) => payments
    .filter((p) => p.method === method && p.type === "charge")
    .reduce((sum, p) => sum + p.amount_cents, 0);
  const refunds = payments.filter((p) => p.type === "refund")
    .reduce((sum, p) => sum + p.amount_cents, 0);
  const received = payments.filter((p) => p.type === "charge")
    .reduce((sum, p) => sum + p.amount_cents, 0);

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.heading}</p>
        <h1 className="text-3xl font-semibold">{t.title}</h1>
        <p className="text-sm text-muted-foreground">{t.subtitle}</p>
      </header>
      <form className="flex flex-wrap gap-2 rounded-2xl border bg-white p-4">
        <input type="date" name="date" defaultValue={date} className="h-10 rounded-xl border px-3" />
        <button className="rounded-xl bg-primary px-4 text-primary-foreground">{t.refresh}</button>
        <Link className="rounded-xl border px-4 py-2" href="/payments">{t.payments}</Link>
      </form>
      <section className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {methods.map((method) => <Metric key={method} label={t.methods[method]} value={formatMoneyCents(total(method), hotel.currency)} />)}
        <Metric label={t.refunds} value={formatMoneyCents(refunds, hotel.currency)} />
        <Metric label={t.net} value={formatMoneyCents(received - refunds, hotel.currency)} strong />
      </section>
      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">{t.transactions}</h2>
        <div className="mt-3 grid gap-2">
          {payments.map((payment) => (
            <div key={payment.id} className="grid gap-2 rounded-xl border p-3 text-sm md:grid-cols-6">
              <span>{String(payment.paid_at).slice(11, 16)}</span>
              <span>{payment.reservations?.guests
                ? `${payment.reservations.guests.first_name ?? ""} ${payment.reservations.guests.last_name ?? ""}`.trim()
                : "—"}</span>
              <span>{payment.reservations?.rooms?.number ?? "—"}</span>
              <span>{t.methods[payment.method as keyof typeof t.methods] ?? payment.method}</span>
              <span className="font-semibold">
                {payment.type === "refund" ? "−" : ""}
                {formatMoneyCents(payment.amount_cents, payment.currency)}
              </span>
              <span className="text-muted-foreground">{t.cashier}</span>
            </div>
          ))}
          {!payments.length ? <p className="text-sm text-muted-foreground">{t.empty}</p> : null}
        </div>
      </section>
    </div>
  );
}

function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border bg-white p-4">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-xl" : "text-lg"} font-semibold tabular-nums`}>{value}</p>
    </div>
  );
}
