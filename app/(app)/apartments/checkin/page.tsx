import { headers } from "next/headers";
import { NoHotelState } from "@/components/no-hotel-state";
import { VrTabs } from "@/components/vacation-rentals/vr-tabs";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { createClient } from "@/lib/supabase/server";
import { getCheckinAdminStrings } from "@/lib/vacation-rentals/checkin-admin-i18n";
import { vacationRentalTabs } from "@/lib/vacation-rentals/tabs";
import { createCheckinLink, receiveDeposit, sendCheckinLink, settleDeposit } from "@/server/actions/vacation-rentals";
import { loadCheckinArrivals, loadOpenDeposits } from "@/server/vacation-rentals/checkin-admin";
import { formatMoneyCents } from "@/lib/invoices/money";
import { DEPOSIT_METHODS, depositState, overdueRefund } from "@/lib/vacation-rentals/deposit";

const secondary = "inline-flex h-9 items-center justify-center rounded-lg border bg-white px-3 text-xs";

// Self check-in overview: apartment arrivals of the next two weeks, how far
// each guest got with the registration sheet, and their secret link.
export default async function ApartmentCheckinPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const tc = getCheckinAdminStrings(language);
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  const canWrite = ["owner", "manager", "front_office"].includes(membership.role);
  const params = (await searchParams) ?? {};
  const message = typeof params.message === "string" ? params.message : null;
  const error = typeof params.error === "string" ? params.error : null;
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const [data, openDeposits] = await Promise.all([loadCheckinArrivals(supabase, hotel.id, today), loadOpenDeposits(supabase, hotel.id)]);
  const money = (c: number) => formatMoneyCents(c, hotel.currency ?? "EUR", locale);
  const euros = (c: number) => (c / 100).toFixed(2);
  const h = await headers();
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? "app.fures.tech"}`;
  const date = (d: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const stamp = (d: string) => new Date(d).toLocaleString(locale, { timeZone: hotel.timezone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-4 sm:p-5">
        <h1 className="text-2xl font-semibold sm:text-3xl">{tc.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{tc.subtitle}</p>
      </header>
      <VrTabs tabs={vacationRentalTabs(language)} active="/apartments/checkin" />
      {message ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p> : null}
      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(error, language)}</p> : null}
      {!data.available ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{tc.unavailable}</p> : null}
      {openDeposits.length ? (
        <section className="space-y-2 rounded-2xl border bg-white p-4">
          <h2 className="font-semibold">{tc.openDeposits}</h2>
          <p className="text-xs text-muted-foreground">{tc.openDepositsHint}</p>
          <ul className="space-y-2">
            {openDeposits.map((d) => {
              const late = d.checkOut && d.checkOut <= today && overdueRefund(d.checkOut, today);
              return (
                <li key={d.id} className={`rounded-xl border p-3 text-sm ${late ? "border-red-200 bg-red-50" : ""}`}>
                  <p className="font-medium">
                    {d.guestName} · {d.unitNumber} · {d.checkIn && date(d.checkIn)}–{d.checkOut && date(d.checkOut)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {tc.depositHeld.replace("{amount}", money(d.received_cents)).replace("{method}", tc.methods[d.method] ?? d.method)}
                    {late ? ` · ⚠ ${tc.overdue}` : ""}
                  </p>
                  {canWrite ? (
                    <form action={settleDeposit} className="mt-2 grid gap-2 sm:grid-cols-[8rem,8rem,1fr,auto] sm:items-end">
                      <input type="hidden" name="deposit_id" value={d.id} />
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        {tc.refund}
                        <input name="refund" inputMode="decimal" defaultValue={euros(d.received_cents)} className="h-9 rounded-lg border px-2 text-sm text-foreground" />
                      </label>
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        {tc.withheld}
                        <input name="withheld" inputMode="decimal" defaultValue="0.00" className="h-9 rounded-lg border px-2 text-sm text-foreground" />
                      </label>
                      <input name="reason" maxLength={300} placeholder={tc.reason} className="h-9 rounded-lg border px-2 text-sm" />
                      <button className={secondary}>{tc.settle}</button>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {data.available && !data.arrivals.length ? <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">{tc.empty}</p> : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.arrivals.map((a) => (
          <article key={a.reservationId} className="min-w-0 space-y-2 rounded-xl border bg-white p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold">{a.guestName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {a.propertyName} · {a.unitNumber} · {date(a.checkIn)}–{date(a.checkOut)}
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${a.registrationDone ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                {a.registrationDone ? tc.complete : tc.cards.replace("{done}", String(a.cardsComplete)).replace("{total}", String(a.cardsTotal))}
              </span>
            </div>
            {a.status === "checked_in" ? <p className="text-xs font-medium text-blue-700">{tc.inHouse}</p> : null}
            <DepositLine
              tc={tc}
              state={depositState(a.depositRequiredCents, a.deposit)}
              method={a.deposit?.method ?? null}
              money={money}
              reservationId={a.reservationId}
              defaultAmount={euros(a.depositRequiredCents ?? 0)}
              canWrite={canWrite && data.available}
            />
            {a.token ? (
              <>
                <input readOnly value={`${origin}/checkin/${a.token}`} aria-label={tc.link} className="h-9 w-full rounded-lg border bg-slate-50 px-2 font-mono text-[11px]" />
                <p className="text-xs text-muted-foreground">
                  {a.sentAt ? `${tc.sentAt}: ${stamp(a.sentAt)}` : tc.notSent}
                  {a.viewedAt ? ` · ${tc.viewedAt}: ${stamp(a.viewedAt)}` : ""}
                </p>
              </>
            ) : null}
            {canWrite && data.available ? (
              <div className="flex flex-wrap gap-2">
                {!a.token ? (
                  <form action={createCheckinLink}>
                    <input type="hidden" name="reservation_id" value={a.reservationId} />
                    <button className={secondary}>{tc.create}</button>
                  </form>
                ) : null}
                {a.guestEmail ? (
                  <form action={sendCheckinLink}>
                    <input type="hidden" name="reservation_id" value={a.reservationId} />
                    <button className={secondary}>{a.sentAt ? tc.resend : tc.send}</button>
                  </form>
                ) : (
                  <p className="text-xs text-muted-foreground">{tc.noEmail}</p>
                )}
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}

function DepositLine({
  tc, state, method, money, reservationId, defaultAmount, canWrite,
}: {
  tc: ReturnType<typeof getCheckinAdminStrings>;
  state: ReturnType<typeof depositState>;
  method: string | null;
  money: (cents: number) => string;
  reservationId: string;
  defaultAmount: string;
  canWrite: boolean;
}) {
  if (state.kind === "none") return null;
  const text =
    state.kind === "due"
      ? tc.depositDue.replace("{amount}", money(state.amountCents))
      : state.kind === "held"
        ? tc.depositHeld.replace("{amount}", money(state.heldCents)).replace("{method}", tc.methods[method ?? ""] ?? method ?? "")
        : tc.depositSettled.replace("{refund}", money(state.refundedCents)).replace("{withheld}", money(state.withheldCents));
  return (
    <div className="rounded-lg bg-slate-50 p-2 text-xs">
      <p>
        <span className="font-medium">{tc.deposit}:</span> {text}
      </p>
      {state.kind === "due" && canWrite ? (
        <form action={receiveDeposit} className="mt-1 flex flex-wrap gap-1">
          <input type="hidden" name="reservation_id" value={reservationId} />
          <input name="amount" inputMode="decimal" defaultValue={defaultAmount} aria-label={tc.amount} className="h-8 w-24 rounded-lg border bg-white px-2 text-xs" />
          <select name="method" defaultValue="bank_transfer" aria-label={tc.method} className="h-8 rounded-lg border bg-white px-2 text-xs">
            {DEPOSIT_METHODS.map((m) => (
              <option key={m} value={m}>{tc.methods[m]}</option>
            ))}
          </select>
          <button className="h-8 rounded-lg border bg-white px-2 text-xs">{tc.receive}</button>
        </form>
      ) : null}
    </div>
  );
}
