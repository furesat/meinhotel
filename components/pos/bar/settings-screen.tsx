"use client";

// Ayarlar screen: quick actions, printer/device status, user roles, active
// shift, discount permissions, menu sync and the recent transaction log.
// Recent transactions and the current user are real; shift/devices/sync run on
// badged sample data (no backend tables yet). Links out to the PMS POS admin.

import Link from "next/link";
import { useMemo, useState } from "react";
import { getDemoDevices, getDemoRoles } from "@/lib/pos/bar-demo";
import type { BarPosStrings } from "@/lib/pos/bar-i18n";
import type { BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosDot, PosRow, PosSectionTitle } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import { DEFAULT_POS_THEME, normalizeHex, posThemeStyle, POS_THEME_PRESETS, type PosThemeConfig, type PosThemePresetId } from "@/lib/pos/theme";


function sameTheme(a: PosThemeConfig, b: PosThemeConfig) {
  return a.preset === b.preset && a.customAccent === b.customAccent;
}

function ThemePreview({ theme, label, s }: { theme: PosThemeConfig; label: string; s: BarPosStrings }) {
  return (
    <div className="pos-theme-root rounded-2xl border border-[var(--pos-border-strong)] bg-[var(--pos-bg)] p-3 shadow-[var(--pos-card-shadow)]" style={posThemeStyle(theme)}>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{label}</p>
      <div className="grid grid-cols-[88px_1fr] gap-3">
        <div className="space-y-2 rounded-xl border border-[var(--pos-border)] bg-[var(--pos-panel)] p-2">
          <div className="rounded-lg border border-[var(--pos-border-strong)] bg-[var(--pos-accent-bg)] px-2 py-2 text-[10px] font-semibold text-[var(--pos-accent-text)]">● {s.settings.theme.previewSidebar}</div>
          <div className="rounded-lg bg-[var(--pos-card)] px-2 py-2 text-[10px] text-[var(--pos-text-dim)]">{s.nav.reports}</div>
        </div>
        <div className="space-y-2">
          <div className="rounded-xl border border-[var(--pos-border)] bg-[image:var(--pos-card-surface)] p-3 shadow-[var(--pos-card-shadow)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--pos-text)]">{s.settings.theme.previewOrder}</span>
              <span className="rounded-full border border-[var(--pos-accent-border)] bg-[var(--pos-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pos-accent-text)]">{s.settings.theme.previewBadge}</span>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" className="min-h-8 rounded-lg border border-[var(--pos-accent-border)] bg-[image:var(--pos-primary-button-bg)] px-3 text-xs font-semibold text-[var(--pos-primary-button-text)]">{s.payments.completePayment}</button>
              <button type="button" className="min-h-8 rounded-lg border border-[var(--pos-border-strong)] bg-[var(--pos-glass)] px-3 text-xs text-[var(--pos-text)]">{s.tables.split}</button>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              <span className="rounded-full border border-[var(--pos-accent-border)] bg-[var(--pos-accent-bg)] px-2 py-1 text-center text-[9px] font-semibold text-[var(--pos-accent-text)]">Bar</span>
              <span className="rounded-full border border-[var(--pos-border)] bg-[var(--pos-panel)] px-2 py-1 text-center text-[9px] text-[var(--pos-text-dim)]">Lounge</span>
              <span className="rounded-full border border-[var(--pos-border)] bg-[var(--pos-panel)] px-2 py-1 text-center text-[9px] text-[var(--pos-text-dim)]">VIP</span>
            </div>
            <div className="mt-3 rounded-lg border border-[var(--pos-border-active)] bg-[var(--pos-card2)] px-2 py-1.5 text-[11px] text-[var(--pos-text-dim)] shadow-[0_0_0_3px_var(--pos-focus-ring)]">{s.settings.theme.previewInput}</div>
            <div className="mt-3 flex h-8 items-end gap-1.5 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-panel)] px-2 pb-1.5">
              <span className="h-3 w-4 rounded-t bg-[image:var(--pos-chart-bar)]" />
              <span className="h-5 w-4 rounded-t bg-[image:var(--pos-chart-bar)] opacity-80" />
              <span className="h-7 w-4 rounded-t bg-[image:var(--pos-chart-bar)]" />
              <span className="ml-auto h-1.5 w-10 rounded-full bg-[var(--pos-accent)]" />
            </div>
          </div>
          <div className="rounded-xl border border-[var(--pos-accent-border)] bg-[var(--pos-receipt-bg)] px-3 py-2 text-[11px] font-semibold text-[#2a2417] shadow-[0_8px_22px_var(--pos-accent-glow)]">{s.settings.theme.previewReceipt} · €42,00 <span className="float-right text-[var(--pos-accent)]">{s.payments.completePayment}</span></div>
        </div>
      </div>
    </div>
  );
}

function PosThemeStudio({ ctrl, open, onToggle }: { ctrl: BarPosController; open: boolean; onToggle: () => void }) {
  const { s, data } = ctrl;
  const [draft, setDraft] = useState<PosThemeConfig>(data.posTheme);
  const [customInput, setCustomInput] = useState(data.posTheme.customAccent);
  const [saving, setSaving] = useState(false);
  const normalizedCustom = normalizeHex(customInput);
  const customInvalid = draft.preset === "custom" && !normalizedCustom;
  const effectiveDraft = draft.preset === "custom" && normalizedCustom ? { ...draft, customAccent: normalizedCustom } : draft;
  const dirty = !sameTheme(effectiveDraft, data.posTheme);
  const canEdit = data.staff.canManagePosTheme;
  const canReset = canEdit && !saving && !ctrl.busy && !sameTheme(data.posTheme, DEFAULT_POS_THEME);

  async function save() {
    if (!canEdit) return ctrl.toastErr(s.settings.theme.permissionDenied);
    if (customInvalid) return ctrl.toastErr(s.settings.theme.invalidHex);
    if (!dirty) return ctrl.toastOk(s.settings.theme.noChanges);
    setSaving(true);
    const ok = await ctrl.savePosTheme(effectiveDraft);
    setSaving(false);
    if (ok) setDraft(effectiveDraft);
  }

  async function reset() {
    if (!canReset) return;
    if (!window.confirm(s.settings.theme.reset)) return;
    setDraft(DEFAULT_POS_THEME);
    setCustomInput(DEFAULT_POS_THEME.customAccent);
    setSaving(true);
    const ok = await ctrl.savePosTheme(DEFAULT_POS_THEME);
    setSaving(false);
    if (!ok) {
      setDraft(data.posTheme);
      setCustomInput(data.posTheme.customAccent);
    }
  }

  return (
    <div style={posThemeStyle(effectiveDraft)}>
      <PosCard glow={open} className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <PosSectionTitle>{s.settings.theme.title}</PosSectionTitle>
          <p className="max-w-2xl text-sm text-[var(--pos-text-dim)]">{s.settings.theme.description}</p>
          {open ? <p className="mt-2 text-xs text-[var(--pos-accent-text)]">{s.settings.theme.optimizedNotice}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty ? <PosBadge tone="gold">{s.settings.theme.unsaved}</PosBadge> : null}
          <PosButton onClick={onToggle}>{open ? s.topbar.close : s.settings.theme.openStudio}</PosButton>
        </div>
      </div>
      {!open ? null : <div className="mt-4 grid gap-4 2xl:grid-cols-[1.25fr_0.75fr]">
        <div className="space-y-4">
          <section>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--pos-text-faint)]">{s.settings.theme.presets}</h3>
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
              {POS_THEME_PRESETS.map((preset) => {
                const active = draft.preset === preset.id;
                const theme = { ...draft, preset: preset.id as PosThemePresetId, customAccent: preset.accent };
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      setDraft({ ...draft, preset: preset.id, customAccent: preset.accent });
                      setCustomInput(preset.accent);
                    }}
                    className={`rounded-2xl border p-3 text-left transition ${active ? "border-[var(--pos-border-active)] bg-[image:var(--pos-active-bg)] shadow-[0_0_24px_var(--pos-accent-glow)]" : "border-[var(--pos-border)] bg-[var(--pos-glass)] hover:border-[var(--pos-border-strong)]"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--pos-text)]">{preset.name}</span>
                      <span className="h-5 w-5 rounded-full border border-white/20" style={{ background: preset.accent }} />
                    </span>
                    <span className="mt-1 block min-h-8 text-xs text-[var(--pos-text-dim)]">{s.settings.theme.presetDescriptions[preset.id]}</span>
                    <span className="mt-3 grid grid-cols-3 gap-1" style={posThemeStyle(theme)}>
                      <span className="h-2 rounded-full bg-[var(--pos-accent)]" />
                      <span className="h-2 rounded-full bg-[var(--pos-accent-strong)]" />
                      <span className="h-2 rounded-full bg-[var(--pos-accent-muted)]" />
                    </span>
                    <span className="mt-3 block rounded-lg border border-[var(--pos-border)] bg-[var(--pos-panel)] p-1.5" style={posThemeStyle(theme)}>
                      <span className="block h-2 rounded bg-[var(--pos-accent-bg)]" />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-glass)] p-3">
            <label className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--pos-text-faint)]" htmlFor="pos-custom-accent">{s.settings.theme.customColor}</label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input id="pos-custom-accent" value={customInput} disabled={!canEdit} onChange={(e) => { setCustomInput(e.target.value); const n = normalizeHex(e.target.value); setDraft({ ...draft, preset: "custom", customAccent: n ?? e.target.value }); }} className="h-11 w-40 rounded-xl border px-3 font-mono text-sm outline-none focus:border-[var(--pos-border-active)] focus:shadow-[0_0_0_3px_var(--pos-focus-ring)]" placeholder={DEFAULT_POS_THEME.customAccent} />
              <input aria-label={s.settings.theme.customColor} type="color" disabled={!canEdit} value={normalizedCustom ?? DEFAULT_POS_THEME.customAccent} onChange={(e) => { setCustomInput(e.target.value); setDraft({ ...draft, preset: "custom", customAccent: normalizeHex(e.target.value) ?? e.target.value }); }} className="h-11 w-14 rounded-xl border border-[var(--pos-border)] p-1" />
              {customInvalid ? <span className="text-sm font-semibold text-[var(--pos-red)]">{s.settings.theme.invalidHex}</span> : normalizedCustom ? <PosBadge tone="gold">{normalizedCustom}</PosBadge> : null}
            </div>
            {!canEdit ? <p className="mt-2 text-xs text-[var(--pos-amber)]">{s.settings.theme.permissionDenied}</p> : null}
          </section>
          <div className="flex flex-wrap gap-2">
            <PosButton variant="gold" disabled={!canEdit || saving || !dirty || customInvalid || ctrl.busy} onClick={() => void save()}><PosIcon name="save" /> {saving ? s.order.sending : s.settings.theme.save}</PosButton>
            <PosButton disabled={!canReset} onClick={() => void reset()}>{s.settings.theme.reset}</PosButton>
          </div>
        </div>
        <ThemePreview theme={effectiveDraft} label={s.settings.theme.livePreview} s={s} />
      </div>}
      </PosCard>
    </div>
  );
}

export function SettingsScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money, data } = ctrl;
  const [shiftOpen, setShiftOpen] = useState(true);
  const [themeStudioOpen, setThemeStudioOpen] = useState(false);
  const devices = useMemo(() => getDemoDevices(data.language), [data.language]);
  const demoRoles = useMemo(() => getDemoRoles(s), [s]);
  const currentRole = s.roles[data.staff.role] ?? s.roles.staff;

  const collected = data.daily.byMethodCents.cash + data.daily.byMethodCents.card;
  const txLabel = (method: "room" | "cash" | "card") =>
    method === "room" ? s.settings.paymentRoomTx : method === "cash" ? s.settings.paymentCashTx : s.settings.paymentCardTx;

  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto">
      <PosThemeStudio ctrl={ctrl} open={themeStudioOpen} onToggle={() => setThemeStudioOpen((value) => !value)} />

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
                <td className="py-2.5 font-semibold text-[var(--pos-accent-text)]">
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
              className="rounded-lg border border-[var(--pos-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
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
                  <td className="py-2 text-right tabular-nums text-[var(--pos-accent-text)]">{max}</td>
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
            <Link href="/pos" className="font-semibold text-[var(--pos-accent-text)] underline-offset-2 hover:underline">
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
