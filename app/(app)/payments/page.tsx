import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { methodSummary } from "@/lib/payments/balances";
import { hotelDayWindow } from "@/lib/payments/cash-closing";
import { hotelToday } from "@/lib/front-office/metrics";
import type { Payment } from "@/types/domain";
import { fiscalSettings } from "@/lib/fiscalization";
import { recordPayment } from "@/server/actions/payments";
import { PaymentForm, type InvoiceOption, type ReservationOption } from "@/components/payments/payment-form";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { randomUUID } from "node:crypto";

export default async function PaymentsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const lang = await getAppLanguage();
  const s = getPaymentStrings(lang);
  const params = (await searchParams) ?? {};
  if (!hotel) return null;
  const supabase = await createClient();
  // The hotel's day, not the UTC day: payments between midnight and 01:00/02:00
  // in Austria were counted on the previous day's totals.
  const today = hotelToday(hotel.timezone);
  const dayWindow = hotelDayWindow(today, hotel.timezone);
  const [paymentsResult, reservationsResult, invoicesResult, dailyResult] = await Promise.all([
    supabase.from("payments").select("*, reservations(id, check_in, check_out, rooms(number), guests(first_name, last_name, company_name)), invoices(id, invoice_number, bill_to_name)").eq("hotel_id", hotel.id).order("paid_at", { ascending: false }).limit(100),
    supabase.from("reservations").select("id, check_in, check_out, rooms(number), guests(first_name, last_name, company_name)").eq("hotel_id", hotel.id).order("check_in", { ascending: false }).limit(250),
    supabase.from("invoices").select("id, invoice_number, bill_to_name, total_gross_cents, currency, reservation_id, payments(type, amount_cents)").eq("hotel_id", hotel.id).order("created_at", { ascending: false }).limit(250),
    loadDailyPayments(supabase, hotel.id, dayWindow),
  ]);
  if (paymentsResult.error || reservationsResult.error || invoicesResult.error) throw new Error("Payment data could not be loaded.");
  const reservationsData = reservationsResult.data;
  const invoicesData = invoicesResult.data;
  const payments = (paymentsResult.data ?? []) as (Payment & { reservations?: PaymentReservation | null; invoices?: PaymentInvoice | null })[];
  const daily = dailyResult;
  const summary = methodSummary(daily);
  const refundTotal = daily.filter((p) => p.type === "refund").reduce((sum, p) => sum + p.amount_cents, 0);
  const receivedTotal = daily.filter((p) => p.type === "charge").reduce((sum, p) => sum + p.amount_cents, 0);
  const locale = lang === "de" ? "de-AT" : lang === "tr" ? "tr-TR" : "en-GB";
  const paymentTime = new Intl.DateTimeFormat(locale, { timeZone: hotel.timezone, dateStyle: "short", timeStyle: "short" });
  const fs = fiscalSettings(hotel.settings);
  const methods = (["cash", "card", "bank_transfer", "online"] as const).filter((m) => m !== "cash" || fs.cash_handling_enabled);
  const reservations: ReservationOption[] = (reservationsData ?? []).map((r) => ({ id: r.id, label: `${guestName(r.guests)} · ${r.rooms?.number ? `${s.room} ${r.rooms.number} · ` : ""}${r.check_in}–${r.check_out} · ${r.id.slice(0, 8)}` }));
  const invoices: InvoiceOption[] = (invoicesData ?? []).map((inv) => {
    const paid = (inv.payments ?? []).reduce((sum, p) => sum + (p.type === "charge" ? p.amount_cents : -p.amount_cents), 0);
    const open = inv.total_gross_cents - paid;
    return { id: inv.id, label: `${inv.invoice_number ?? inv.id.slice(0, 8)} · ${inv.bill_to_name ?? "—"} · ${s.openBalance}: ${formatMoneyCents(open, inv.currency)}` };
  });
  const error = typeof params.error === "string" ? params.error : undefined;

  return <div className="mx-auto w-full max-w-7xl space-y-4 overflow-hidden pb-[calc(env(safe-area-inset-bottom)+2rem)]">
    <header className="min-w-0 rounded-2xl border bg-card p-4 sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Front Office</p>
      <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">{s.title}</h1>
      <p className="max-w-3xl text-sm text-muted-foreground">{s.subtitle}</p>
    </header>
    {error ? <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
    {fs.cash_handling_enabled ? <details className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><summary className="cursor-pointer font-semibold">{s.fiscalWarningTitle}: {s.notOfficial}</summary><p className="mt-2 text-xs">{s.fiscalDetails}</p></details> : null}

    <section className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)]">
      <div className="min-w-0 space-y-4">
        <Card className="overflow-hidden"><CardHeader><CardTitle>{s.daily}</CardTitle><CardDescription>{today}</CardDescription></CardHeader><CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {(["cash", "card", "bank_transfer", "online"] as const).map((m) => <Metric key={m} label={s.methods[m]} value={formatMoneyCents(summary[m] ?? 0, hotel.currency)} />)}
          <Metric label={s.totalReceived} value={formatMoneyCents(receivedTotal, hotel.currency)} />
          <Metric label={s.refunds} value={formatMoneyCents(refundTotal, hotel.currency)} />
          <Metric label={s.netTotal} value={formatMoneyCents(receivedTotal - refundTotal, hotel.currency)} strong />
        </CardContent></Card>

        <Card className="overflow-hidden"><CardHeader><CardTitle>{s.recent}</CardTitle></CardHeader><CardContent>
          <div className="hidden overflow-x-auto lg:block"><table className="w-full min-w-[880px] text-sm"><thead><tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="p-2">{s.time}</th><th className="p-2">{s.guest}</th><th className="p-2">{s.reservation}</th><th className="p-2">{s.invoice}</th><th className="p-2">{s.method}</th><th className="p-2 text-right">{s.amount}</th><th className="p-2">{s.fiscalStatus}</th></tr></thead><tbody>{payments.map((p) => <tr key={p.id} className="border-b"><td className="p-2 tabular-nums">{paymentTime.format(new Date(p.paid_at))}</td><td className="p-2">{guestName(p.reservations?.guests)}</td><td className="p-2">{p.reservation_id ? <Link className="underline" href={`/reservations?selected=${p.reservation_id}`}>{p.reservations?.rooms?.number ?? p.reservation_id.slice(0, 8)}</Link> : "—"}</td><td className="p-2">{p.invoice_id ? <Link className="underline" href={`/invoices/${p.invoice_id}`}>{p.invoices?.invoice_number ?? p.invoice_id.slice(0, 8)}</Link> : "—"}</td><td className="p-2">{s.methods[p.method as keyof typeof s.methods]}</td><td className="p-2 text-right font-medium tabular-nums">{p.type === "refund" ? "−" : ""}{formatMoneyCents(p.amount_cents, p.currency)}</td><td className="p-2">{p.fiscal_status ? s.fiscal[p.fiscal_status as keyof typeof s.fiscal] : "—"}</td></tr>)}{!payments.length ? <tr><td className="p-6 text-center text-muted-foreground" colSpan={7}>{s.noPayments}</td></tr> : null}</tbody></table></div>
          <div className="space-y-2 lg:hidden">{payments.map((p) => <div key={p.id} className="rounded-xl border p-3 text-sm"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{guestName(p.reservations?.guests)}</p><p className="text-xs text-muted-foreground">{paymentTime.format(new Date(p.paid_at))} · {s.methods[p.method as keyof typeof s.methods]}</p></div><p className="font-semibold tabular-nums">{p.type === "refund" ? "−" : ""}{formatMoneyCents(p.amount_cents, p.currency)}</p></div><div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">{p.reservation_id ? <Link className="underline" href={`/reservations?selected=${p.reservation_id}`}>{s.reservation}</Link> : null}{p.invoice_id ? <Link className="underline" href={`/invoices/${p.invoice_id}`}>{s.invoice}</Link> : null}<span>{p.fiscal_status ? s.fiscal[p.fiscal_status as keyof typeof s.fiscal] : "—"}</span></div></div>)}{!payments.length ? <p className="rounded-xl border p-4 text-center text-sm text-muted-foreground">{s.noPayments}</p> : null}</div>
        </CardContent></Card>
      </div>
      <Card id="payment-form" className="min-w-0 overflow-hidden xl:sticky xl:top-20 xl:self-start"><CardHeader><CardTitle>{s.record}</CardTitle><CardDescription>{s.advanceVat}</CardDescription></CardHeader><CardContent><PaymentForm action={recordPayment} strings={s} currency={hotel.currency} methods={methods} returnTo="/payments" idempotencyKey={randomUUID()} reservations={reservations} invoices={invoices} />{!fs.cash_handling_enabled ? <p className="mt-3 text-xs text-muted-foreground">{s.cashDisabled}</p> : null}</CardContent></Card>
    </section>
  </div>;
}

type PaymentReservation = { id: string; check_in: string; check_out: string; rooms: { number: string } | null; guests: { first_name: string | null; last_name: string | null; company_name?: string | null } | null };
type PaymentInvoice = { id: string; invoice_number: string | null; bill_to_name: string | null };
function guestName(guest?: { first_name?: string | null; last_name?: string | null; company_name?: string | null } | null) { return guest ? ([guest.first_name, guest.last_name].filter(Boolean).join(" ") || guest.company_name || "—") : "—"; }
function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) { return <div className="min-w-0 rounded-xl border p-3"><p className="truncate text-xs text-muted-foreground">{label}</p><p className={`${strong ? "text-lg" : ""} break-words font-semibold tabular-nums`}>{value}</p></div>; }

// The recent list is capped for display only. Totals must read the entire hotel day.
async function loadDailyPayments(supabase: Awaited<ReturnType<typeof createClient>>, hotelId: string, window: { start: string; end: string }) {
  const daily: Pick<Payment, "type" | "amount_cents" | "method">[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("payments")
      .select("type, amount_cents, method")
      .eq("hotel_id", hotelId).gte("paid_at", window.start).lt("paid_at", window.end)
      .order("paid_at").order("id").range(offset, offset + pageSize - 1);
    if (error || !data) throw new Error("Daily payment totals could not be loaded.");
    daily.push(...data);
    if (data.length < pageSize) return daily;
  }
}
