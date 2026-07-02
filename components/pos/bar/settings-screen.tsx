"use client";

// Ayarlar screen: quick actions, printer/device status, user roles, active
// shift, discount permissions, menu sync and the recent transaction log.
// Recent transactions and the current user are real; shift/devices/sync run on
// badged sample data (no backend tables yet). Links out to the PMS POS admin.

import Link from "next/link";
import { useMemo, useState } from "react";
import { getDemoDevices, getDemoRoles } from "@/lib/pos/bar-demo";
import type { BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosDot, PosRow, PosSectionTitle } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";

export function SettingsScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money, data } = ctrl;
  const [shiftOpen, setShiftOpen] = useState(true);
  const devices = useMemo(() => getDemoDevices(data.language), [data.language]);
  const demoRoles = useMemo(() => getDemoRoles(s), [s]);
  const currentRole = s.roles[data.staff.role] ?? s.roles.staff;

  const collected = data.daily.byMethodCents.cash + data.daily.byMethodCents.card;
  const txLabel = (method: "room" | "cash" | "card") =>
    method === "room" ? s.settings.paymentRoomTx : method === "cash" ? s.settings.paymentCashTx : s.settings.paymentCardTx;

  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto">
      {/* Quick actions */}
      <PosCard className="p-4">
        <PosSectionTitle right={<PosBadge tone="dim">{s.settings.demoNote}</PosBadge>}>{s.settings.quickActions}</PosSectionTitle>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <PosButton
            variant="success"
            disabled={shiftOpen}
            onClick={() => {
              setShiftOpen(true);
              ctrl.toastOk(`${s.settings.openShift} ✓`);
            }}
          >
            <PosIcon name="clock" /> {s.settings.openShift}
          </PosButton>
          <PosButton
            variant="danger"
            disabled={!shiftOpen}
            onClick={() => {
              setShiftOpen(false);
              ctrl.toastOk(`${s.settings.closeShift} ✓`);
            }}
          >
            <PosIcon name="power" /> {s.settings.closeShift}
          </PosButton>
          <PosButton onClick={() => ctrl.goto("stock")}><PosIcon name="box" /> {s.settings.updateStock}</PosButton>
          <PosButton onClick={() => ctrl.toastOk(`${s.settings.printerTest} ✓`)}><PosIcon name="printer" /> {s.settings.printerTest}</PosButton>
          <PosButton disabled={ctrl.busy} onClick={() => void ctrl.syncMenu()}><PosIcon name="sync" /> {s.settings.syncMenu}</PosButton>
          <PosButton onClick={() => ctrl.toastErr(s.tables.comingSoon)}><PosIcon name="key" /> {s.settings.grantAccess}</PosButton>
        </div>
      </PosCard>

      <div className="grid gap-3 xl:grid-cols-3">
        {/* Devices */}
        <PosCard className="p-4">
          <PosSectionTitle right={<PosBadge tone="dim">{s.demoBadge}</PosBadge>}>{s.settings.devices}</PosSectionTitle>
          <ul className="space-y-1.5 text-sm">
            {devices.map((device) => (
              <li key={device.name} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--pos-border)] px-3 py-2.5">
                <span className="flex min-w-0 items-center gap-2 truncate text-[var(--pos-text)]">
                  <PosIcon name={device.icon} className="h-4 w-4 shrink-0 text-[var(--pos-text-faint)]" />
                  <span className="truncate">{device.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold">
                  {device.status === "connected" ? (
                    <>
                      <span className="text-[var(--pos-text-dim)]">{s.settings.connected}</span> <PosDot tone="green" />
                    </>
                  ) : device.status === "paperLow" ? (
                    <>
                      <span className="text-[var(--pos-amber)]">{s.settings.paperLow}</span> <PosDot tone="amber" />
                    </>
                  ) : (
                    <>
                      <span className="text-[var(--pos-red)]">{s.settings.offline}</span> <PosDot tone="red" />
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <PosButton className="mt-3 w-full" onClick={() => ctrl.toastOk(`${s.settings.printerTest} ✓`)}>
            <PosIcon name="printer" /> {s.settings.runPrinterTest}
          </PosButton>
        </PosCard>

        {/* User roles */}
        <PosCard className="p-4">
          <PosSectionTitle>{s.settings.userRoles}</PosSectionTitle>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                <th className="pb-2 font-medium">{s.settings.userCol}</th>
                <th className="pb-2 font-medium">{s.settings.roleCol}</th>
                <th className="pb-2 text-right font-medium">{s.settings.statusCol}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pos-border)]">
              <tr>
                <td className="py-2.5 font-semibold text-[var(--pos-gold-strong)]">
                  <span className="inline-flex items-center gap-2">
                    <PosIcon name="user" className="h-4 w-4" />
                    {data.staff.name}
                  </span>
                </td>
                <td className="py-2.5 text-[var(--pos-text)]">{currentRole}</td>
                <td className="py-2.5 text-right">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pos-green)]">
                    <PosDot tone="green" /> {s.settings.active}
                  </span>
                </td>
              </tr>
              {demoRoles.map((row) => (
                <tr key={row.name} className="opacity-75">
                  <td className="py-2.5 text-[var(--pos-text)]">
                    <span className="inline-flex items-center gap-2">
                      <PosIcon name="user" className="h-4 w-4 text-[var(--pos-text-faint)]" />
                      {row.name}
                    </span>
                  </td>
                  <td className="py-2.5 text-[var(--pos-text-dim)]">{row.role}</td>
                  <td className="py-2.5 text-right">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pos-green)]">
                      <PosDot tone="green" /> {s.settings.active}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 flex items-center justify-between">
            <PosBadge tone="dim">{s.demoBadge}</PosBadge>
            <Link
              href="/settings"
              className="rounded-lg border border-[var(--pos-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-gold)] hover:text-[var(--pos-gold-strong)]"
            >
              {s.settings.roleManagement}
            </Link>
          </div>
        </PosCard>

        {/* Active shift */}
        <PosCard className="p-4">
          <PosSectionTitle right={<PosBadge tone="dim">{s.demoBadge}</PosBadge>}>{s.settings.activeShift}</PosSectionTitle>
          <div className="space-y-2">
            <PosRow label={s.settings.shift} value={shiftOpen ? "#2026-07-02" : "—"} tone="gold" />
            <PosRow label={s.settings.shiftOpenedAt} value={shiftOpen ? "15:02" : "—"} />
            <PosRow label={s.settings.shiftOpenedBy} value={shiftOpen ? data.staff.name : "—"} />
            <PosRow label={s.settings.openingBalance} value={money(500000)} />
            <PosRow label={s.settings.totalSales} value={money(data.daily.totalCents)} strong />
            <PosRow label={s.settings.collected} value={money(collected)} />
            <PosRow label={s.settings.closingBalance} value={shiftOpen ? "—" : money(500000 + collected)} />
          </div>
          <PosButton className="mt-3 w-full" onClick={() => ctrl.toastErr(s.tables.comingSoon)}>
            <PosIcon name="receipt" /> {s.settings.shiftReport}
          </PosButton>
        </PosCard>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        {/* Discount permissions */}
        <PosCard className="p-4">
          <PosSectionTitle right={<PosBadge tone="dim">{s.demoBadge}</PosBadge>}>{s.settings.discountPerms}</PosSectionTitle>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                <th className="pb-2 font-medium">{s.settings.roleCol}</th>
                <th className="pb-2 text-right font-medium">{s.settings.maxDiscount}</th>
                <th className="pb-2 text-right font-medium">{s.settings.approvalNeeded}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pos-border)]">
              {[
                [s.roles.owner, "%100", false],
                [s.roles.manager, "%50", false],
                [s.roles.staff, "%20", true],
                [s.roles.accounting, "%10", true],
                [s.roles.front_office, "%0", true],
              ].map(([role, max, approval]) => (
                <tr key={String(role)}>
                  <td className="py-2 text-[var(--pos-text)]">{role}</td>
                  <td className="py-2 text-right tabular-nums text-[var(--pos-gold-strong)]">{max}</td>
                  <td className="py-2 text-right text-[var(--pos-text-dim)]">{approval ? s.settings.yes : s.settings.no}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <PosButton className="mt-3 w-full" onClick={() => ctrl.toastErr(s.tables.comingSoon)}>
            <PosIcon name="pencil" /> {s.settings.editPerms}
          </PosButton>
        </PosCard>

        {/* Menu sync */}
        <PosCard className="p-4">
          <PosSectionTitle right={<PosBadge tone="dim">{s.demoBadge}</PosBadge>}>{s.settings.menuSync}</PosSectionTitle>
          <div className="space-y-2">
            <PosRow label={s.settings.lastSync} value="—" />
            <PosRow
              label={s.settings.syncStatus}
              value={
                <span className="flex items-center gap-1.5 text-[var(--pos-green)]">
                  <PosDot tone="green" /> {s.settings.syncOk}
                </span>
              }
            />
            <PosRow label={s.settings.changedProducts} value={String(Math.min(3, data.products.length))} />
            <PosRow label={s.settings.addedProducts} value="1" />
            <PosRow label={s.settings.removedProducts} value="0" />
          </div>
          <PosButton className="mt-3 w-full" disabled={ctrl.busy} onClick={() => void ctrl.syncMenu()}>
            <PosIcon name="sync" /> {s.settings.syncNow}
          </PosButton>
          <p className="mt-3 border-t border-[var(--pos-border)] pt-3 text-xs text-[var(--pos-text-dim)]">
            {s.settings.posAdminHint}{" "}
            <Link href="/pos" className="font-semibold text-[var(--pos-gold-strong)] underline-offset-2 hover:underline">
              {s.settings.posAdmin}
            </Link>
          </p>
        </PosCard>

        {/* Recent transactions (real settled checks today) */}
        <PosCard className="p-4">
          <PosSectionTitle>{s.settings.recentTx}</PosSectionTitle>
          {data.daily.recent.length === 0 ? (
            <p className="text-sm text-[var(--pos-text-dim)]">{s.reports.noSalesYet}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                  <th className="pb-2 font-medium">{s.settings.timeCol}</th>
                  <th className="pb-2 font-medium">{s.settings.txCol}</th>
                  <th className="pb-2 text-right font-medium">{s.settings.amountCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pos-border)]">
                {data.daily.recent.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2 tabular-nums text-[var(--pos-text-dim)]">{ctrl.formatTime(entry.settledAt)}</td>
                    <td className="py-2 text-[var(--pos-text)]">
                      {txLabel(entry.method)}
                      {entry.tableLabel ? <span className="text-[var(--pos-text-dim)]"> · {entry.tableLabel}</span> : null}
                    </td>
                    <td className="py-2 text-right font-semibold tabular-nums">{money(entry.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <PosButton className="mt-3 w-full" onClick={() => ctrl.goto("reports")}>
            {s.settings.allLogs}
          </PosButton>
        </PosCard>
      </div>
    </div>
  );
}
