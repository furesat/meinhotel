import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { PrintButton } from "@/components/payments/print-button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { formatMoneyCents } from "@/lib/invoices/money";
import { closingDifference, PAYMENT_METHODS, summarizeByCashier, summarizeDay, type CurrencyTotals } from "@/lib/payments/cash-closing";
import { cashClosingStrings } from "@/lib/payments/cash-closing-i18n";
import { createClient } from "@/lib/supabase/server";
import { closeCashDrawer } from "@/server/actions/cash-closing";
import { loadMemberDirectory } from "@/server/members/directory";
import { loadCashierDay, type CashClosingRow } from "@/server/payments/cashier-report";

type Strings = (typeof cashClosingStrings)["tr"];

export default async function FrontCashPage({
  searchParams,
}: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const t = cashClosingStrings[language];
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  const canReview = hasPermission(membership.role, "cash.review");
  const canClose = hasPermission(membership.role, "cash.close");

  const params = (await searchParams) ?? {};
  const today = hotelToday(hotel.timezone);
  const date = typeof params.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
  const supabase = await createClient();
  const [day, members] = await Promise.all([loadCashierDay(supabase, hotel, date), loadMemberDirectory(supabase, hotel.id)]);

  if (day.paymentsError || !day.closingsAvailable) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.errors.unavailable}</p>;

  // Front office sees its own drawer; management / accounting see everyone.
  const visiblePayments = canReview ? day.payments : day.payments.filter((p) => p.created_by === user.id);
  const cashiers = summarizeByCashier(visiblePayments);
  const dayTotals = summarizeDay(visiblePayments);
  const visibleClosings = canReview ? day.closings : day.closings.filter((c) => c.cashier_user_id === user.id);
  const money = (cents: number, currency: string) => formatMoneyCents(cents, currency, locale);
  const nameOf = (id: string | null) => {
    if (!id) return t.unknownCashier;
    const member = members.find((m) => m.user_id === id);
    const label = member?.email ? member.email.split("@")[0] : id.slice(0, 8);
    return id === user.id ? `${label} (${t.you})` : label;
  };

  const myCurrencies = cashiers.find((c) => c.cashierId === user.id)?.currencies.map((c) => c.currency) ?? [];
  const closeCurrencies = [...new Set([...myCurrencies, hotel.currency])].filter(
    (currency) => !day.closings.some((c) => c.cashier_user_id === user.id && c.currency === currency),
  );
  const myExpected = (currency: string) =>
    cashiers.find((c) => c.cashierId === user.id)?.currencies.find((c) => c.currency === currency)?.cashNetCents ?? 0;

  return (
    <div className="space-y-4">
      {typeof params.error === "string" ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(params.error, language)}</p> : null}
      {typeof params.notice === "string" ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{translateActionMessage(params.notice, language)}</p>
      ) : null}
      <header className="rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.heading}</p>
            <h1 className="text-2xl font-semibold sm:text-3xl">{t.title}</h1>
            <p className="text-sm text-muted-foreground">{t.subtitle}</p>
          </div>
          <PrintButton label={t.print} />
        </div>
        <form className="mt-4 flex flex-wrap items-end gap-2 print:hidden">
          <label className="grid gap-1 text-xs text-muted-foreground">
            {t.date}
            <input type="date" name="date" defaultValue={date} max={today} className="h-10 rounded-xl border px-3 text-sm text-foreground" />
          </label>
          <button className="h-10 rounded-xl bg-primary px-4 text-sm text-primary-foreground">{t.refresh}</button>
          <Link className="inline-flex h-10 items-center rounded-xl border px-4 text-sm" href="/payments">
            {t.payments}
          </Link>
        </form>
        {!canReview ? <p className="mt-2 text-xs text-muted-foreground">{t.onlyOwn}</p> : null}
      </header>


      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">{t.dayTotals}</h2>
        {!dayTotals.length ? <p className="mt-2 text-sm text-muted-foreground">{t.empty}</p> : null}
        {dayTotals.map((totals) => (
          <TotalsGrid key={totals.currency} totals={totals} t={t} money={money} />
        ))}
      </section>

      {cashiers.map((cashier) => (
        <section key={cashier.cashierId ?? "unknown"} className="rounded-2xl border bg-white p-4">
          <h2 className="font-semibold">
            {t.cashier}: {nameOf(cashier.cashierId)} <span className="text-sm font-normal text-muted-foreground">({cashier.count})</span>
          </h2>
          {cashier.currencies.map((totals) => (
            <TotalsGrid key={totals.currency} totals={totals} t={t} money={money} />
          ))}
        </section>
      ))}

      {canClose && closeCurrencies.length ? (
        <section className="rounded-2xl border bg-white p-4 print:hidden">
          <h2 className="font-semibold">{t.close.title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{t.close.hint}</p>
          {!day.closingsAvailable ? <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t.errors.unavailable}</p> : null}
          {day.closingsAvailable
            ? closeCurrencies.map((currency) => (
                <form key={currency} action={closeCashDrawer} className="mt-3 grid grid-cols-2 gap-2 rounded-xl border p-3 sm:grid-cols-5 sm:items-end">
                  <input type="hidden" name="business_date" value={date} />
                  <input type="hidden" name="currency" value={currency} />
                  <div className="col-span-2 text-sm sm:col-span-1">
                    <p className="text-xs text-muted-foreground">{t.cashNet} ({currency})</p>
                    <p className="font-semibold tabular-nums">{money(myExpected(currency), currency)}</p>
                  </div>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    {t.close.openingFloat}
                    <input name="opening_float" inputMode="decimal" defaultValue="0" className="h-10 rounded-xl border px-3 text-sm text-foreground" />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    {t.close.counted}
                    <input name="counted_cash" inputMode="decimal" required className="h-10 rounded-xl border px-3 text-sm text-foreground" />
                  </label>
                  <label className="col-span-2 grid gap-1 text-xs text-muted-foreground sm:col-span-1">
                    {t.close.note}
                    <input name="note" maxLength={500} className="h-10 rounded-xl border px-3 text-sm text-foreground" />
                  </label>
                  <ConfirmSubmit message={t.close.confirm} variant="default" className="col-span-2 w-full sm:col-span-1">
                    {t.close.submit}
                  </ConfirmSubmit>
                </form>
              ))
            : null}
        </section>
      ) : null}

      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">{t.closings}</h2>
        {!visibleClosings.length ? <p className="mt-2 text-sm text-muted-foreground">{t.noClosings}</p> : null}
        <div className="mt-3 grid gap-2">
          {visibleClosings.map((closing) => (
            <ClosingRow
              key={closing.id}
              closing={closing}
              cashier={nameOf(closing.cashier_user_id)}
              lateCount={visiblePayments.filter((p) => p.created_by === closing.cashier_user_id && p.currency === closing.currency && p.paid_at > closing.created_at).length}
              t={t}
              money={money}
              locale={locale}
              timeZone={hotel.timezone}
            />
          ))}
        </div>
      </section>

      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">{t.transactions}</h2>
        <div className="mt-3 grid gap-2">
          {visiblePayments.map((payment) => (
            <div key={payment.id} className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-sm md:grid-cols-6">
              <span className="tabular-nums">
                {new Date(payment.paid_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone: hotel.timezone })}
              </span>
              <span>
                {payment.reservations?.guests
                  ? `${payment.reservations.guests.first_name ?? ""} ${payment.reservations.guests.last_name ?? ""}`.trim() || "—"
                  : "—"}
              </span>
              <span>{payment.reservations?.rooms?.number ?? "—"}</span>
              <span>{t.methods[payment.method as keyof Strings["methods"]] ?? payment.method}</span>
              <span className="font-semibold tabular-nums">
                {payment.type === "refund" ? "−" : ""}
                {money(payment.amount_cents, payment.currency)}
              </span>
              <span className="text-muted-foreground">{nameOf(payment.created_by)}</span>
            </div>
          ))}
          {!visiblePayments.length ? <p className="text-sm text-muted-foreground">{t.empty}</p> : null}
        </div>
      </section>
    </div>
  );
}

function TotalsGrid({ totals, t, money }: { totals: CurrencyTotals; t: Strings; money: (c: number, cur: string) => string }) {
  const refunds = Object.values(totals.byMethod).reduce((sum, m) => sum + m.refundsCents, 0);
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-7">
      {PAYMENT_METHODS.map((method) => (
        <Metric key={method} label={`${t.methods[method]} · ${totals.currency}`} value={money(totals.byMethod[method]?.chargesCents ?? 0, totals.currency)} />
      ))}
      <Metric label={t.refunds} value={money(refunds, totals.currency)} />
      <Metric label={t.cashNet} value={money(totals.cashNetCents, totals.currency)} />
      <Metric label={t.net} value={money(totals.netCents, totals.currency)} strong />
    </div>
  );
}

function ClosingRow({
  closing,
  cashier,
  lateCount,
  t,
  money,
  locale,
  timeZone,
}: {
  closing: CashClosingRow;
  cashier: string;
  lateCount: number;
  t: Strings;
  money: (c: number, cur: string) => string;
  locale: string;
  timeZone: string;
}) {
  const { expectedDrawerCents } = closingDifference({
    openingFloatCents: closing.opening_float_cents,
    expectedCashNetCents: closing.expected_cash_cents,
    countedCashCents: closing.counted_cash_cents,
  });
  const diff = closing.difference_cents;
  const tone = diff === 0 ? "text-emerald-700" : diff > 0 ? "text-amber-700" : "text-red-700";
  return (
    <div className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-sm sm:grid-cols-6">
      <span className="font-medium">{cashier}</span>
      <span className="text-muted-foreground">
        {t.close.closedAt} {new Date(closing.created_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone })}
      </span>
      <span className="tabular-nums">
        {t.close.expected}: {money(expectedDrawerCents, closing.currency)}
      </span>
      <span className="tabular-nums">
        {t.close.counted}: {money(closing.counted_cash_cents, closing.currency)}
      </span>
      <span className={`font-semibold tabular-nums ${tone}`}>
        {diff === 0 ? t.close.balanced : `${diff > 0 ? t.close.over : t.close.short}: ${money(Math.abs(diff), closing.currency)}`}
      </span>
      <span className="text-muted-foreground">{closing.note ?? ""}</span>
      {lateCount ? <span className="col-span-2 text-xs font-medium text-amber-700 sm:col-span-6">{t.close.afterClosing.replace("{n}", String(lateCount))}</span> : null}
    </div>
  );
}

function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl border p-3">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-lg" : "text-base"} break-words font-semibold tabular-nums`}>{value}</p>
    </div>
  );
}
