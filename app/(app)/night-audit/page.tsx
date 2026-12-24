import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { formatMoneyCents } from "@/lib/invoices/money";
import { fillText, nightAuditStrings } from "@/lib/night-audit/i18n";
import type { NightAuditIssue } from "@/lib/night-audit/plan";
import { createClient } from "@/lib/supabase/server";
import { runNightAudit } from "@/server/actions/night-audit";
import { loadNightAuditContext } from "@/server/night-audit/service";

type Params = { error?: string; notice?: string };

export default async function NightAuditPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const t = nightAuditStrings[language];
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  const canRun = hasPermission(membership.role, "night_audit.run");
  const supabase = await createClient();
  const ctx = await loadNightAuditContext(supabase, hotel);
  if (!ctx.available) return <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t.unavailable}</p>;
  const { plan } = ctx;
  const missingPrice = plan.issues.some((issue) => issue.kind === "missing_room_price" && !plan.extensions.some((stay) => stay.id === issue.reservationId));
  const money = (cents: number) => formatMoneyCents(cents, hotel.currency, locale);
  const formatDate = (date: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`),
    );
  const blockers = plan.issues.filter((issue) => issue.severity === "blocker");
  const warnings = plan.issues.filter((issue) => issue.severity === "warning");
  const postingCents = plan.postings.filter((p) => p.currency === hotel.currency).reduce((sum, p) => sum + p.amountCents, 0);
  const s = plan.stats;

  return (
    <div className="space-y-4">
      {params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(params.error, language)}</p> : null}
      {params.notice ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{translateActionMessage(params.notice, language)}</p>
      ) : null}

      <header className="rounded-2xl border bg-card p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.eyebrow}</p>
        <h1 className="text-2xl font-semibold sm:text-3xl">{t.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.subtitle}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Metric label={t.businessDate} value={formatDate(ctx.businessDate)} strong />
          <Metric label={t.calendarDate} value={formatDate(ctx.calendarToday)} />
          <Metric
            label={t.historyCols.status}
            value={ctx.lagDays > 0 ? fillText(t.lag, { n: ctx.lagDays }) : t.upToDate}
            tone={ctx.lagDays > 0 ? "amber" : "green"}
          />
        </div>
      </header>

      {!ctx.available ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t.unavailable}</p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border bg-white p-4">
          <h2 className="font-semibold">{t.checks}</h2>
          {!plan.issues.length ? <p className="mt-2 text-sm text-emerald-700">{t.noIssues}</p> : null}
          <ul className="mt-3 space-y-2">
            {[...blockers, ...warnings].map((issue, index) => (
              <IssueRow key={`${issue.kind}-${issue.reservationId ?? index}`} issue={issue} t={t} />
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border bg-white p-4">
          <h2 className="font-semibold">{t.plan}</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li>{fillText(t.planPostings, { n: plan.postings.length, amount: money(postingCents) })}</li>
            <li>{fillText(t.planArrivals[plan.arrivalAction], { n: plan.pendingArrivals.length - plan.arrivalRolls.length })}</li>
            {plan.arrivalRolls.length ? <li>{fillText(t.planRolls, { n: plan.arrivalRolls.length })}</li> : null}
            {plan.extensions.length ? <li>{fillText(t.planExtensions, { n: plan.extensions.length })}</li> : null}
            <li>
              {ctx.policy.markOccupiedRooms
                ? fillText(t.planRooms, { n: plan.roomsToMark.length, status: t.roomStatus[ctx.policy.occupiedRoomStatus] })
                : t.planNoRooms}
            </li>
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            {t.settingsHint}{" "}
            <Link className="underline" href="/settings?section=hotel-defaults-2&open=dayEnd">
              →
            </Link>
          </p>
          {canRun && ctx.available ? (
            <form action={runNightAudit} className="mt-4">
              <input type="hidden" name="business_date" value={ctx.businessDate} />
              <ConfirmSubmit
                message={fillText(t.confirm, { date: formatDate(ctx.businessDate) })}
                variant="default"
                disabled={!plan.canRun || missingPrice}
                className="w-full sm:w-auto"
              >
                {ctx.running ? t.resume : t.run}
              </ConfirmSubmit>
              {!plan.canRun || missingPrice ? <p className="mt-2 text-sm text-red-700">{t.blocked}</p> : null}
            </form>
          ) : null}
        </section>
      </div>

      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">
          {t.stats} · {formatDate(ctx.businessDate)}
        </h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Metric label={t.statLabels.occupancy} value={`${s.occupancyPct.toLocaleString(locale)} %`} strong />
          <Metric label={t.statLabels.occupiedRooms} value={`${s.occupiedRooms} / ${s.sellableRooms}`} />
          <Metric label={t.statLabels.roomRevenue} value={money(s.roomRevenueCents)} />
          <Metric label={t.statLabels.adr} value={money(s.adrCents)} />
          <Metric label={t.statLabels.revpar} value={money(s.revparCents)} />
          <Metric label={t.statLabels.guests} value={String(s.guestsInHouse)} />
          <Metric label={t.statLabels.arrivals} value={String(s.arrivals)} />
          <Metric label={t.statLabels.departures} value={String(s.departures)} />
          <Metric label={t.statLabels.noShows} value={String(s.noShows)} />
          <Metric label={t.statLabels.outOfOrder} value={String(s.outOfOrderRooms)} />
        </div>
      </section>

      <section className="rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">{t.history}</h2>
        {!ctx.history.length ? <p className="mt-2 text-sm text-muted-foreground">{t.historyEmpty}</p> : null}
        {ctx.history.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">{t.historyCols.date}</th>
                  <th className="py-2 pr-3">{t.historyCols.status}</th>
                  <th className="py-2 pr-3 text-right">{t.historyCols.occupancy}</th>
                  <th className="py-2 pr-3 text-right">{t.historyCols.revenue}</th>
                  <th className="py-2 pr-3 text-right">{t.historyCols.adr}</th>
                  <th className="py-2 pr-3 text-right">{t.historyCols.posted}</th>
                  <th className="py-2">{t.historyCols.closedAt}</th>
                </tr>
              </thead>
              <tbody>
                {ctx.history.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="py-2 pr-3 font-medium">{formatDate(row.business_date)}</td>
                    <td className={`py-2 pr-3 ${row.status === "completed" ? "text-emerald-700" : "text-amber-700"}`}>
                      {row.status === "completed" ? t.statusCompleted : t.statusRunning}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {row.summary?.stats ? `${row.summary.stats.occupancyPct.toLocaleString(locale)} %` : "—"}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.summary?.stats ? money(row.summary.stats.roomRevenueCents) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.summary?.stats ? money(row.summary.stats.adrCents) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.summary?.results?.postedNights ?? "—"}</td>
                    <td className="py-2 text-muted-foreground">
                      {row.completed_at ? new Date(row.completed_at).toLocaleString(locale, { timeZone: hotel.timezone }) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function IssueRow({ issue, t }: { issue: NightAuditIssue; t: (typeof nightAuditStrings)["tr"] }) {
  const blocker = issue.severity === "blocker";
  const who = [issue.roomNumber, issue.guestName].filter(Boolean).join(" · ");
  return (
    <li className={`rounded-xl border p-3 text-sm ${blocker ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}`}>
      <span className={`mr-2 text-xs font-semibold uppercase ${blocker ? "text-red-700" : "text-amber-800"}`}>
        {blocker ? t.blocker : t.warning}
      </span>
      {who ? (
        issue.reservationId ? (
          <Link className="font-medium underline" href={`/reservations?selected=${issue.reservationId}&tab=${issue.kind === "missing_room_price" ? "pricing" : "info"}`}>
            {who}
          </Link>
        ) : (
          <span className="font-medium">{who}</span>
        )
      ) : null}
      {who ? " — " : null}
      {fillText(t.issues[issue.kind], { n: issue.count ?? 0 })}
    </li>
  );
}

function Metric({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: "amber" | "green" }) {
  const color = tone === "amber" ? "text-amber-700" : tone === "green" ? "text-emerald-700" : "";
  return (
    <div className="min-w-0 rounded-2xl border bg-white p-3 sm:p-4">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-lg sm:text-xl" : "text-base sm:text-lg"} break-words font-semibold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}
