"use client";

// Raporlar screen: daily KPI cards, hourly revenue chart, top sellers, stock
// highlights (demo — no inventory tables yet), menu performance and menu
// management. Sales figures come from today's real settled checks; when the
// day has no sales yet a clearly-badged sample dataset keeps the layout alive.

import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { getDemoStock } from "@/lib/pos/bar-demo";
import { BAR_POS_CATEGORIES } from "@/lib/pos/bar-types";
import type { BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosSectionTitle } from "@/components/pos/bar/primitives";

const DEMO_HOURLY = [0, 0, 0, 0, 0, 0, 0, 0, 120, 260, 340, 520, 780, 640, 560, 720, 980, 1240, 1560, 1880, 1620, 1140, 680, 240].map(
  (value) => value * 100,
);
const DEMO_TOP = [
  { description: "Espresso Martini", quantity: 23, lineGrossCents: 966000 },
  { description: "Aperol Spritz", quantity: 18, lineGrossCents: 684000 },
  { description: "Negroni", quantity: 14, lineGrossCents: 546000 },
  { description: "Mojito", quantity: 12, lineGrossCents: 432000 },
  { description: "Margarita", quantity: 9, lineGrossCents: 324000 },
];

export function ReportsScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money, data } = ctrl;
  const hasSales = data.daily.settledCount > 0;
  const hourly = hasSales ? data.daily.hourlyCents : DEMO_HOURLY;
  const topSellers = hasSales ? data.daily.topSellers : DEMO_TOP;
  const dayTotal = hasSales ? data.daily.totalCents : DEMO_HOURLY.reduce((sum, value) => sum + value, 0);
  const checkCount = hasSales ? data.daily.settledCount : 48;
  const avgCents = checkCount > 0 ? Math.round(dayTotal / checkCount) : 0;
  const maxHour = Math.max(1, ...hourly);
  const openTotal = ctrl.checks.reduce(
    (sum, check) => sum + check.items.reduce((lineSum, item) => lineSum + item.lineGrossCents, 0),
    0,
  );
  const stock = useMemo(() => getDemoStock(data.language), [data.language]);
  const maxSeller = Math.max(1, ...topSellers.map((item) => item.quantity));

  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto">
      {/* KPI row */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_minmax(220px,260px)]">
        <KpiCard icon="🪙" label={s.reports.dailyRevenue} value={money(dayTotal)} sub={!hasSales ? s.demoBadge : `${s.reports.today}`} accent />
        <KpiCard icon="🧾" label={s.reports.openChecks} value={String(ctrl.checks.length)} sub={`${s.reports.totalAmount}: ${money(openTotal)}`} />
        <KpiCard icon="📈" label={s.reports.avgCheck} value={money(avgCents)} sub={!hasSales ? s.demoBadge : s.reports.today} />
        <KpiCard icon="🧮" label={s.reports.totalChecks} value={String(checkCount)} sub={!hasSales ? s.demoBadge : s.reports.today} />
        <PosCard className="p-4">
          <PosSectionTitle>{s.reports.topSellers}</PosSectionTitle>
          <ol className="space-y-1.5 text-sm">
            {topSellers.slice(0, 3).map((item, index) => (
              <li key={item.description} className="flex items-center gap-2">
                <span className="w-4 shrink-0 text-[var(--pos-gold-strong)]">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[var(--pos-text)]">{item.description}</span>
                <span className="shrink-0 tabular-nums text-[var(--pos-text-dim)]">{item.quantity}</span>
              </li>
            ))}
          </ol>
        </PosCard>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.15fr_1fr]">
        {/* Hourly revenue chart */}
        <PosCard className="p-4">
          <PosSectionTitle
            right={
              <span className="flex items-center gap-3 text-[11px] text-[var(--pos-text-dim)]">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-[var(--pos-gold)]" /> {s.reports.today}
                </span>
                <span className="rounded-lg border border-[var(--pos-border)] px-2 py-1">{s.reports.hourly} ▾</span>
                {!hasSales ? <PosBadge tone="dim">{s.demoBadge}</PosBadge> : null}
              </span>
            }
          >
            {s.reports.revenueChart}
          </PosSectionTitle>
          <div className="flex h-44 items-end gap-[3px]" role="img" aria-label={s.reports.revenueChart}>
            {hourly.map((value, hour) => (
              <div key={hour} className="group relative flex-1">
                <div
                  className={cn("w-full rounded-t-sm", value > 0 ? "bg-gradient-to-t from-[#9a7433] to-[#e2b667]" : "bg-[var(--pos-card2)]")}
                  style={{ height: `${Math.max(value > 0 ? 6 : 2, Math.round((value / maxHour) * 160))}px` }}
                />
                <span className="pointer-events-none absolute -top-6 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-[var(--pos-panel)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--pos-text)] shadow group-hover:block">
                  {money(value)}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] tabular-nums text-[var(--pos-text-faint)]">
            {["00:00", "04:00", "08:00", "12:00", "16:00", "20:00", "24:00"].map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        </PosCard>

        {/* Stock highlights (demo) */}
        <PosCard className="p-4">
          <PosSectionTitle right={<PosBadge tone="dim">{s.demoBadge}</PosBadge>}>{s.reports.stockHighlights}</PosSectionTitle>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                <th className="pb-2 font-medium">{s.reports.product}</th>
                <th className="pb-2 text-right font-medium">{s.reports.onHand}</th>
                <th className="pb-2 pl-3 font-medium">{s.reports.unit}</th>
                <th className="pb-2 pl-3 font-medium">{s.reports.status}</th>
                <th className="pb-2 text-right font-medium">{s.reports.suggestedOrder}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pos-border)]">
              {stock.slice(0, 6).map((row) => (
                <tr key={row.name}>
                  <td className="py-2 text-[var(--pos-text)]">
                    <span aria-hidden className="mr-1.5">{row.icon}</span>
                    {row.name}
                  </td>
                  <td className="py-2 text-right tabular-nums">{row.onHand}</td>
                  <td className="py-2 pl-3 text-[var(--pos-text-dim)]">{row.unit}</td>
                  <td className="py-2 pl-3">
                    <StockStatus ctrl={ctrl} status={row.status} />
                  </td>
                  <td className="py-2 text-right">
                    {row.suggested ? (
                      <span className="rounded-lg border border-[var(--pos-border)] px-2 py-1 text-xs tabular-nums">{row.suggested}</span>
                    ) : (
                      <span className="text-[var(--pos-text-faint)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PosCard>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.15fr_1fr]">
        {/* Menu performance */}
        <PosCard className="p-4">
          <PosSectionTitle right={!hasSales ? <PosBadge tone="dim">{s.demoBadge}</PosBadge> : undefined}>
            {s.reports.menuPerformance}
          </PosSectionTitle>
          {topSellers.length === 0 ? (
            <p className="text-sm text-[var(--pos-text-dim)]">{s.reports.noSalesYet}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                  <th className="pb-2 font-medium">{s.reports.product}</th>
                  <th className="pb-2 text-right font-medium">{s.reports.salesCount}</th>
                  <th className="pb-2 text-right font-medium">{s.reports.revenue}</th>
                  <th className="pb-2 pl-4 font-medium">{s.reports.popularity}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pos-border)]">
                {topSellers.map((item) => (
                  <tr key={item.description}>
                    <td className="max-w-0 truncate py-2 text-[var(--pos-text)]">{item.description}</td>
                    <td className="py-2 text-right tabular-nums">{item.quantity}</td>
                    <td className="py-2 text-right tabular-nums text-[var(--pos-gold-strong)]">{money(item.lineGrossCents)}</td>
                    <td className="py-2 pl-4">
                      <Stars value={Math.max(1, Math.round((item.quantity / maxSeller) * 5))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </PosCard>

        {/* Menu management */}
        <PosCard className="p-4">
          <PosSectionTitle right={data.productsAreDemo ? <PosBadge tone="dim">{s.demoBadge}</PosBadge> : undefined}>
            {s.reports.menuManagement}
          </PosSectionTitle>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                <th className="pb-2 font-medium">{s.reports.categoryCol}</th>
                <th className="pb-2 text-right font-medium">{s.reports.productCount}</th>
                <th className="pb-2 text-right font-medium">{s.reports.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pos-border)]">
              {BAR_POS_CATEGORIES.filter((key) => (data.categoryCounts[key] ?? 0) > 0).map((key) => (
                <tr key={key}>
                  <td className="py-2.5 text-[var(--pos-text)]">{s.categories[key]}</td>
                  <td className="py-2.5 text-right tabular-nums">{data.categoryCounts[key]}</td>
                  <td className="py-2.5 text-right">
                    <a
                      href="/settings"
                      className="rounded-lg border border-[var(--pos-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-gold)] hover:text-[var(--pos-gold-strong)]"
                    >
                      {s.reports.edit}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <PosButton onClick={() => ctrl.goto("stock")}>📦 {s.reports.updateStock}</PosButton>
            <PosButton onClick={() => ctrl.toastErr(s.tables.comingSoon)}>⤓ {s.reports.downloadReport}</PosButton>
          </div>
        </PosCard>
      </div>
    </div>
  );
}

function KpiCard({ icon, label, value, sub, accent }: { icon: string; label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <PosCard glow={accent} className="p-4">
      <p className="flex items-center gap-2 text-[12px] font-medium text-[var(--pos-text-dim)]">
        <span
          aria-hidden
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--pos-border)] bg-[var(--pos-gold-softer)] text-base"
        >
          {icon}
        </span>
        {label}
      </p>
      <p className={cn("bar-pos-serif mt-2 text-3xl tabular-nums", accent ? "text-[var(--pos-gold-strong)]" : "text-[var(--pos-text)]")}>{value}</p>
      {sub ? <p className="mt-1 text-[11px] text-[var(--pos-text-faint)]">{sub}</p> : null}
    </PosCard>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span aria-label={`${value}/5`} className="text-[13px] tracking-[0.15em] text-[var(--pos-gold-strong)]">
      {"★".repeat(value)}
      <span className="text-[var(--pos-text-faint)]">{"★".repeat(Math.max(0, 5 - value))}</span>
    </span>
  );
}

export function StockStatus({ ctrl, status }: { ctrl: BarPosController; status: "low" | "critical" | "ok" }) {
  const { s } = ctrl;
  if (status === "ok") return <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--pos-green)]">● {s.reports.ok}</span>;
  if (status === "critical")
    return <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--pos-red)]">◉ {s.reports.critical}</span>;
  return <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--pos-amber)]">● {s.reports.low}</span>;
}
