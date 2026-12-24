"use client";

import { safeHotelTimeZone } from "@/lib/dates/safe-time-zone";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AppLanguage } from "@/lib/i18n";

// Design tokens map to the global --pms-* CSS variables so the dashboard tracks
// the app theme (dark/light) exactly like the reference design.
type Tone =
  | "accent"
  | "green"
  | "amber"
  | "red"
  | "purple"
  | "blue"
  | "gray";
const v = (tone: Tone) => `var(--pms-${tone})`;
const soft = (tone: Tone) => `var(--pms-${tone}-soft)`;

export type Kpi = {
  label: string;
  glyph: string;
  value: string;
  sub: string;
  tone: Tone;
  delta?: string;
  deltaTone?: Tone;
  href: string;
};
export type OpStat = {
  label: string;
  value: string;
  tone: Tone;
  href: string;
};
export type Arrival = {
  id: string;
  initials: string;
  guest: string;
  detail: string;
  tag: string;
  tone: Tone;
  vip: boolean;
  href: string;
};
export type TrendDay = { date: string; pct: number; today: boolean };
export type HkStat = { label: string; value: number; tone: Tone };
export type MixRow = { label: string; pct: number; tone: Tone };
export type Alert = {
  glyph: string;
  title: string;
  sub: string;
  tone: Tone;
  href: string;
};

export type DashboardData = {
  hotelName: string;
  kpis: Kpi[];
  opStats: OpStat[];
  arrivals: Arrival[];
  trend: TrendDay[];
  hk: { total: number; stats: HkStat[] };
  mix: { title: string; rows: MixRow[] };
  alerts: Alert[];
  occupancyAvg: number;
};

export type DashboardUiStrings = {
  greetingMorning: string;
  greetingDay: string;
  greetingEvening: string;
  welcome: string;
  shiftMorning: string;
  shiftEvening: string;
  shiftNight: string;
  openRoomPlan: string;
  todayOperations: string;
  occupancyTrend: string;
  averageShort: string;
  realizedConfirmed: string;
  housekeeping: string;
  all: string;
  roomsUnit: string;
  current: string;
  noData: string;
  alertsTasks: string;
  upcomingArrivals: string;
  noUpcomingArrivals: string;
};

export function DashboardScreen({
  data,
  language,
  ui,
  hotelTimezone = "UTC",
}: {
  data: DashboardData;
  language: AppLanguage;
  ui: DashboardUiStrings;
  hotelTimezone?: string;
}) {
  const router = useRouter();
  const locale =
    language === "en" ? "en-US" : language === "tr" ? "tr-TR" : "de-DE";
  const [now, setNow] = useState<Date | null>(null);
  // The green entry only says "nothing pending"; it must not count as open.
  const openAlerts = data.alerts.filter((alert) => alert.tone !== "green").length;

  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(id);
  }, []);

  // Time-derived text must not render before mount: the server clock (UTC on
  // Vercel) and the visitor's clock produce different text, which breaks
  // hydration (React #418). `now` stays null during SSR and the first client
  // render, so a stable placeholder is shown until the effect sets it.
  const header = useMemo(() => {
    if (!now) return null;
    const d = now;
    const timeZone = safeHotelTimeZone(hotelTimezone);
    const hr = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(d));
    return {
      clock: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(d),
      dateStr: new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        weekday: "short",
        timeZone,
      }).format(d),
      operationDateStr: new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone,
      }).format(d),
      greeting:
        hr < 12
          ? ui.greetingMorning
          : hr < 18
            ? ui.greetingDay
            : ui.greetingEvening,
      shift:
        hr >= 7 && hr < 15
          ? ui.shiftMorning
          : hr >= 15 && hr < 23
            ? ui.shiftEvening
            : ui.shiftNight,
    };
  }, [locale, now, ui, hotelTimezone]);

  const hkTotal = Math.max(1, data.hk.total);
  let acc = 0;
  const ringSegments = data.hk.stats
    .map((stat) => {
      const start = (acc / hkTotal) * 360;
      acc += stat.value;
      const end = (acc / hkTotal) * 360;
      return `${v(stat.tone)} ${start}deg ${end}deg`;
    })
    .join(", ");
  const hkRing =
    data.hk.total > 0
      ? `conic-gradient(${ringSegments})`
      : "var(--pms-card2)";

  return (
    <div className="flex flex-col gap-3.5">
      {/* top bar */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex-1">
          <div className="text-[19px] font-bold tracking-[0.2px]">
            {header ? header.greeting : ui.welcome}
          </div>
          <div className="mt-0.5 flex min-h-[21px] items-center gap-2 text-[12.5px] text-[var(--pms-text-dim)]">
            {header ? (
              <>
                <span>{header.dateStr}</span>
                <span className="h-[3px] w-[3px] rounded-full bg-[var(--pms-text-faint)]" />
                <span className="font-semibold tabular-nums text-[var(--pms-text)]">
                  {header.clock}
                </span>
                <span className="rounded-md bg-[var(--pms-accent-soft)] px-2 py-0.5 font-semibold text-[var(--pms-accent)]">
                  {header.shift}
                </span>
              </>
            ) : (
              <span>&nbsp;</span>
            )}
          </div>
        </div>
        <Link
          href="/room-rack"
          className="flex h-[38px] items-center gap-2 rounded-[10px] bg-[var(--pms-accent-fill)] px-4 text-[13px] font-semibold text-white"
        >
          ▦ {ui.openRoomPlan}
        </Link>
      </div>

      {/* KPI hero */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        {data.kpis.map((k) => (
          <Link
            key={k.label}
            href={k.href}
            className="relative overflow-hidden rounded-[15px] border border-[var(--pms-border)] bg-[var(--pms-card)] p-[16px_17px] transition hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-[var(--pms-text-dim)]">
                {k.label}
              </span>
              <span
                className="flex h-[30px] w-[30px] items-center justify-center rounded-[9px] text-[15px]"
                style={{ background: soft(k.tone), color: v(k.tone) }}
              >
                {k.glyph}
              </span>
            </div>
            <div className="mt-2.5 text-[28px] font-bold leading-none tabular-nums">
              {k.value}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              {k.delta ? (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold"
                  style={{
                    color: v(k.deltaTone ?? "green"),
                    background: soft(k.deltaTone ?? "green"),
                  }}
                >
                  {k.delta}
                </span>
              ) : null}
              <span className="text-[11px] text-[var(--pms-text-faint)]">
                {k.sub}
              </span>
            </div>
          </Link>
        ))}
      </div>

      {/* ROW 2 */}
      <div className="grid gap-3.5 xl:grid-cols-[1.15fr_1fr]">
        {/* today operations */}
        <div className="rounded-[15px] border border-[var(--pms-border)] bg-[var(--pms-card)] p-[17px_18px]">
          <div className="mb-3.5 flex items-center justify-between">
            <span className="text-sm font-semibold">{ui.todayOperations}</span>
            <span className="text-[11px] text-[var(--pms-text-dim)]">
              {header ? header.operationDateStr : " "}
            </span>
          </div>
          <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {data.opStats.map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => router.push(o.href)}
                className="rounded-[11px] border border-[var(--pms-border)] p-[12px_6px] text-center"
                style={{ background: soft(o.tone) }}
              >
                <div
                  className="text-[22px] font-bold leading-none tabular-nums"
                  style={{ color: v(o.tone) }}
                >
                  {o.value}
                </div>
                <div className="mt-1.5 text-[10.5px] text-[var(--pms-text-dim)]">
                  {o.label}
                </div>
              </button>
            ))}
          </div>
          <div className="mb-2 text-[11px] uppercase tracking-[0.8px] text-[var(--pms-text-faint)]">
            {ui.upcomingArrivals}
          </div>
          {data.arrivals.length ? (
            data.arrivals.map((a) => (
              <Link
                key={a.id}
                href={a.href}
                className="flex items-center gap-3 border-b border-[var(--pms-border)] p-[9px_4px] last:border-b-0 hover:bg-[var(--pms-card2)]"
              >
                <div className="flex h-8 w-8 flex-none items-center justify-center rounded-[9px] bg-[var(--pms-accent-soft)] text-xs font-bold text-[var(--pms-accent)]">
                  {a.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium">
                    {a.vip ? (
                      <span className="text-[var(--pms-purple)]">♛</span>
                    ) : null}
                    <span className="truncate">{a.guest}</span>
                  </div>
                  <div className="text-[11px] text-[var(--pms-text-dim)]">
                    {a.detail}
                  </div>
                </div>
                <span
                  className="flex-none rounded-[20px] px-2.5 py-[3px] text-[11px] font-semibold"
                  style={{ background: soft(a.tone), color: v(a.tone) }}
                >
                  {a.tag}
                </span>
              </Link>
            ))
          ) : (
            <p className="py-4 text-center text-[12px] text-[var(--pms-text-dim)]">
              {ui.noUpcomingArrivals}
            </p>
          )}
        </div>

        {/* occupancy trend */}
        <div className="flex flex-col rounded-[15px] border border-[var(--pms-border)] bg-[var(--pms-card)] p-[17px_18px]">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-sm font-semibold">{ui.occupancyTrend}</span>
            <span className="text-[12px] font-semibold text-[var(--pms-green)]">
              {new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(data.occupancyAvg / 100)} {ui.averageShort}
            </span>
          </div>
          <div className="mb-4 text-[11.5px] text-[var(--pms-text-dim)]">
            {ui.realizedConfirmed}
          </div>
          <div className="flex min-h-[170px] flex-1 items-end gap-2.5">
            {data.trend.map((t) => {
              const d = new Date(`${t.date}T00:00:00`);
              return (
                <div
                  key={t.date}
                  className="flex h-full flex-1 flex-col items-center justify-end gap-2"
                >
                  <div className="text-[11px] font-bold tabular-nums">
                    {new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(t.pct / 100)}
                  </div>
                  <div
                    className="w-full rounded-[7px_7px_3px_3px]"
                    style={{
                      height: `${Math.max(6, Math.min(100, t.pct))}%`,
                      background: t.today
                        ? "var(--pms-accent)"
                        : "var(--pms-blue-soft)",
                    }}
                  />
                  <div
                    className="text-[10.5px]"
                    style={{
                      color: t.today
                        ? "var(--pms-accent)"
                        : "var(--pms-text-faint)",
                      fontWeight: t.today ? 700 : 500,
                    }}
                  >
                    {new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ROW 3 */}
      <div className="grid gap-3.5 lg:grid-cols-3">
        {/* housekeeping */}
        <div className="rounded-[15px] border border-[var(--pms-border)] bg-[var(--pms-card)] p-[17px_18px]">
          <div className="mb-3.5 flex items-center justify-between">
            <span className="text-sm font-semibold">{ui.housekeeping}</span>
            <Link
              href="/housekeeping"
              className="text-[11.5px] font-semibold text-[var(--pms-accent)]"
            >
              {ui.all} →
            </Link>
          </div>
          <div className="flex items-end gap-3.5">
            <div className="relative h-24 w-24 flex-none">
              <div
                className="absolute inset-0 rounded-full"
                style={{ background: hkRing }}
              />
              <div className="absolute inset-3 flex flex-col items-center justify-center rounded-full bg-[var(--pms-card)]">
                <span className="text-[21px] font-bold leading-none tabular-nums">
                  {data.hk.total}
                </span>
                <span className="text-[9.5px] text-[var(--pms-text-dim)]">
                  {ui.roomsUnit}
                </span>
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-2">
              {data.hk.stats.map((h) => (
                <div key={h.label} className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ background: v(h.tone) }}
                  />
                  <span className="flex-1 text-[12px] text-[var(--pms-text-dim)]">
                    {h.label}
                  </span>
                  <span className="text-[12px] font-semibold tabular-nums">
                    {h.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* mix */}
        <div className="rounded-[15px] border border-[var(--pms-border)] bg-[var(--pms-card)] p-[17px_18px]">
          <div className="mb-4 flex items-center justify-between">
            <span className="text-sm font-semibold">{data.mix.title}</span>
            <span className="text-[11px] text-[var(--pms-text-dim)]">{ui.current}</span>
          </div>
          <div className="flex flex-col gap-3">
            {data.mix.rows.length ? (
              data.mix.rows.map((c) => (
                <div key={c.label}>
                  <div className="mb-1 flex justify-between">
                    <span className="text-[12px]">{c.label}</span>
                    <span className="text-[12px] tabular-nums text-[var(--pms-text-dim)]">
                      %{c.pct}
                    </span>
                  </div>
                  <div className="h-[7px] overflow-hidden rounded-[4px] bg-[var(--pms-card2)]">
                    <div
                      className="h-full rounded-[4px]"
                      style={{ width: `${c.pct}%`, background: v(c.tone) }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-[12px] text-[var(--pms-text-dim)]">
                {ui.noData}
              </p>
            )}
          </div>
        </div>

        {/* alerts */}
        <div className="rounded-[15px] border border-[var(--pms-border)] bg-[var(--pms-card)] p-[17px_18px]">
          <div className="mb-3.5 flex items-center justify-between">
            <span className="text-sm font-semibold">{ui.alertsTasks}</span>
            {openAlerts > 0 ? (
              <span className="flex h-5 min-w-[20px] items-center justify-center rounded-[10px] bg-rose-600 px-1.5 text-[11px] font-bold text-white">
                {openAlerts}
              </span>
            ) : null}
          </div>
          <div className="flex flex-col gap-2.5">
            {data.alerts.map((al) => (
              <Link
                key={al.title}
                href={al.href}
                className="flex gap-2.5 rounded-[10px] border border-[var(--pms-border)] bg-[var(--pms-card2)] p-[10px_11px] hover:border-[var(--pms-border-strong)]"
              >
                <span
                  className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[7px] text-[13px]"
                  style={{ background: soft(al.tone), color: v(al.tone) }}
                >
                  {al.glyph}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium">{al.title}</div>
                  <div className="mt-px text-[11px] text-[var(--pms-text-dim)]">
                    {al.sub}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
