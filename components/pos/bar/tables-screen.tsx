"use client";

// Masalar screen: area tabs + status legend + visual floor map on the left,
// selected table detail panel with actions on the right, quick product strip
// at the bottom. Table status is derived from real open checks (a table with
// an open check is occupied; "Hesabı Kapat" marks it as awaiting the bill).

import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { BarPosTable, BarPosTableArea } from "@/lib/pos/bar-types";
import { checkTotalsOf, type BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosChip, PosDot, PosRow } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";
import { ProductCard } from "@/components/pos/bar/order-screen";

type TableStatus = "free" | "occupied" | "bill";

const STATUS_STYLE: Record<TableStatus, { ring: string; text: string; tone: "green" | "red" | "amber" }> = {
  free: { ring: "border-[rgba(57,182,122,0.55)]", text: "text-[var(--pos-green)]", tone: "green" },
  occupied: { ring: "border-[rgba(224,119,106,0.6)]", text: "text-[var(--pos-red)]", tone: "red" },
  bill: { ring: "border-[rgba(229,169,61,0.65)]", text: "text-[var(--pos-amber)]", tone: "amber" },
};

const AREAS: BarPosTableArea[] = ["salon", "terrace", "vip", "bar"];

export function TablesScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money } = ctrl;
  const [area, setArea] = useState<BarPosTableArea>("salon");
  const [, forceTick] = useState(0);

  // Re-render every 30s so the "open for" duration in the detail panel ticks.
  useEffect(() => {
    const id = window.setInterval(() => forceTick((value) => value + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const statusOf = (table: BarPosTable): TableStatus => {
    const check = ctrl.checkForTable(table.name);
    if (!check) return "free";
    return ctrl.billRequested.has(table.name) ? "bill" : "occupied";
  };

  const query = ctrl.searchQuery.trim().toLocaleLowerCase("tr");
  const areaTables = useMemo(() => {
    const source = query
      ? ctrl.data.tables.filter((table) => table.name.toLocaleLowerCase("tr").includes(query))
      : ctrl.data.tables.filter((table) => table.area === area);
    return source;
  }, [ctrl.data.tables, area, query]);

  const selected = ctrl.data.tables.find((table) => table.id === ctrl.selectedTableId) ?? null;
  const selectedCheck = selected ? ctrl.checkForTable(selected.name) : undefined;
  const selectedStatus: TableStatus | null = selected ? statusOf(selected) : null;
  const selectedTotals = selectedCheck ? checkTotalsOf(selectedCheck) : null;

  const quickProducts = ctrl.data.products.filter((product) => product.popular).slice(0, 4);
  const quickList = quickProducts.length > 0 ? quickProducts : ctrl.data.products.slice(0, 4);

  function openFor(openedAt: string): string {
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(openedAt).getTime()) / 60000));
    const hours = Math.floor(minutes / 60);
    return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }

  return (
    <div className="grid h-full min-h-0 gap-3 xl:grid-cols-[1fr_minmax(330px,390px)]">
      <div className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5">
            {AREAS.map((key) => (
              <PosChip key={key} active={!query && key === area} onClick={() => setArea(key)}>
                {s.areas[key]}
              </PosChip>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-[var(--pos-text-dim)]">
            <span className="flex items-center gap-1.5">
              <PosDot tone="green" /> {s.tables.statuses.free}
            </span>
            <span className="flex items-center gap-1.5">
              <PosDot tone="red" /> {s.tables.statuses.occupied}
            </span>
            <span className="flex items-center gap-1.5">
              <PosDot tone="purple" /> {s.tables.statuses.reserved}
            </span>
            <span className="flex items-center gap-1.5">
              <PosDot tone="amber" /> {s.tables.statuses.bill}
            </span>
            {ctrl.data.tablesAreDemo ? <PosBadge tone="dim">{s.demoBadge}</PosBadge> : null}
          </div>
        </div>

        {/* Floor map: blueprint grid + vignette, area headline, seat markers */}
        <PosCard className="relative min-h-[300px] flex-1 overflow-auto p-6">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-2xl"
            style={{
              backgroundImage:
                "linear-gradient(var(--pos-accent-bg) 1px, transparent 1px), linear-gradient(90deg, var(--pos-accent-bg) 1px, transparent 1px), radial-gradient(80% 90% at 50% 10%, transparent 55%, rgba(0,0,0,0.4) 100%)",
              backgroundSize: "44px 44px, 44px 44px, 100% 100%",
            }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-3 rounded-2xl border border-dashed border-[var(--pos-border)]"
          />
          <p aria-hidden className="bar-pos-serif pointer-events-none absolute right-6 top-4 text-2xl uppercase tracking-[0.35em] text-[var(--pos-accent)]/25">
            {query ? "" : s.areas[area]}
          </p>
          {area === "bar" && !query ? (
            <div className="bar-pos-serif relative mb-6 flex h-14 w-60 items-center justify-center rounded-b-[2.5rem] rounded-t-lg border border-[var(--pos-border-strong)] bg-gradient-to-b from-[var(--pos-card2)] to-[var(--pos-panel)] text-sm tracking-[0.35em] text-[var(--pos-accent)] shadow-[inset_0_1px_0_var(--pos-focus-ring),0_12px_28px_rgba(0,0,0,0.45)]">
              BAR
            </div>
          ) : null}
          <div className="relative grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-6 py-2">
            {areaTables.map((table) => {
              const status = statusOf(table);
              const style = STATUS_STYLE[status];
              const check = ctrl.checkForTable(table.name);
              const isSelected = ctrl.selectedTableId === table.id;
              const seats = Math.min(Math.max(table.capacity, 2), 8);
              return (
                <div key={table.id} className="relative mx-auto h-[8.6rem] w-[8.6rem]">
                  {/* seat markers around the table */}
                  {Array.from({ length: seats }, (_, index) => (
                    <span
                      key={index}
                      aria-hidden
                      className="absolute left-1/2 top-1/2 h-[7px] w-7 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--pos-card2)] shadow-[inset_0_1px_0_var(--pos-focus-ring)]"
                      style={{ transform: `translate(-50%,-50%) rotate(${(index * 360) / seats}deg) translateY(-4.05rem)` }}
                    />
                  ))}
                  <button
                    type="button"
                    onClick={() => ctrl.setSelectedTableId(table.id)}
                    className={cn(
                      "absolute inset-2 flex flex-col items-center justify-center gap-0.5 rounded-full border-2 bg-[radial-gradient(120%_120%_at_35%_20%,#241c12,#120e09_70%)] shadow-[inset_0_1px_0_var(--pos-focus-ring),0_10px_26px_rgba(0,0,0,0.5)] transition-all duration-150 hover:scale-[1.05]",
                      style.ring,
                      isSelected && "scale-[1.05] border-[var(--pos-border-active)] shadow-[inset_0_1px_0_var(--pos-focus-ring),0_0_0_4px_var(--pos-accent-bg),0_14px_34px_rgba(0,0,0,0.55),0_0_30px_var(--pos-accent-glow)]",
                    )}
                    aria-pressed={isSelected}
                  >
                    <span className="max-w-[6.4rem] truncate text-sm font-semibold text-[var(--pos-text)]">{table.name}</span>
                    <span className={cn("text-[11px] font-medium", style.text)}>{s.tables.statuses[status]}</span>
                    {check ? (
                      <span className="text-[10px] tabular-nums text-[var(--pos-text-dim)]">{money(checkTotalsOf(check).grossCents)}</span>
                    ) : (
                      <span className="text-[10px] text-[var(--pos-text-faint)]">
                        {table.capacity} {s.tables.person}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </PosCard>

        {/* Quick product strip */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {quickList.map((product) => (
            <ProductCard key={product.id} ctrl={ctrl} product={product} compact />
          ))}
        </div>
      </div>

      {/* Detail panel */}
      <PosCard glow className="flex min-h-0 flex-col overflow-auto">
        {!selected ? (
          <p className="p-6 text-center text-sm text-[var(--pos-text-dim)]">{s.tables.selectPrompt}</p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-4 py-3.5">
              <h2 className="bar-pos-serif text-xl text-[var(--pos-text)]">{selected.name}</h2>
              {selectedStatus ? (
                <PosBadge tone={STATUS_STYLE[selectedStatus].tone}>{s.tables.statuses[selectedStatus]}</PosBadge>
              ) : null}
            </div>

            <div className="space-y-2 px-4 py-3">
              <PosRow
                label={s.tables.guestCount}
                value={`${selected.capacity} ${s.tables.person}`}
              />
              <PosRow label={s.tables.staff} value={ctrl.data.staff.name} />
              {selectedCheck ? (
                <>
                  <PosRow label={s.tables.openedAt} value={ctrl.formatTime(selectedCheck.openedAt)} />
                  <PosRow label={s.tables.openFor} value={openFor(selectedCheck.openedAt)} />
                  <div className="flex items-center justify-between border-t border-[var(--pos-border)] pt-2">
                    <span className="text-sm font-semibold">{s.tables.totalAmount}</span>
                    <span className="bar-pos-serif text-xl font-semibold tabular-nums text-[var(--pos-accent-text)]">
                      {money(selectedTotals?.grossCents ?? 0)}
                    </span>
                  </div>
                </>
              ) : (
                <p className="pt-1 text-sm text-[var(--pos-text-dim)]">{s.tables.emptyTableHint}</p>
              )}
            </div>

            {selectedCheck && selectedCheck.items.length > 0 ? (
              <div className="min-h-0 flex-1 overflow-auto border-t border-[var(--pos-border)] px-4 py-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{s.tables.orderSummary}</p>
                <ul className="space-y-1.5">
                  {selectedCheck.items.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate text-[var(--pos-text)]">{item.description}</span>
                      <span className="shrink-0 tabular-nums text-[var(--pos-text-dim)]">
                        {item.quantity} × <span className="text-[var(--pos-text)]">{money(item.lineGrossCents)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="grid gap-2 border-t border-[var(--pos-border)] px-4 py-3.5">
              <PosButton
                variant="gold"
                className="min-h-12 text-base"
                onClick={() => {
                  ctrl.setCartTableName(selected.name);
                  ctrl.goto("order");
                }}
              >
                <PosIcon name="receipt" /> {s.tables.openOrder}
              </PosButton>
              <div className="grid grid-cols-2 gap-2">
                <PosButton
                  disabled={!selectedCheck || ctrl.busy}
                  onClick={() => {
                    if (!selectedCheck) return;
                    const next = window.prompt(s.tables.moveTable, selected.name);
                    if (next && next.trim() && next.trim() !== selected.name) void ctrl.moveCheck(selectedCheck.id, next.trim());
                  }}
                >
                  <PosIcon name="move" /> {s.tables.moveTable}
                </PosButton>
                <PosButton onClick={() => ctrl.toastErr(s.tables.comingSoon)}><PosIcon name="merge" /> {s.tables.merge}</PosButton>
                <PosButton onClick={() => ctrl.toastErr(s.tables.comingSoon)}><PosIcon name="split" /> {s.tables.split}</PosButton>
                <PosButton
                  disabled={!selectedCheck}
                  onClick={() => {
                    if (!selectedCheck) return;
                    ctrl.setPayCheckId(selectedCheck.id);
                    ctrl.goto("roomCharge");
                  }}
                >
                  <PosIcon name="bell" /> {s.tables.transferRoom}
                </PosButton>
              </div>
              <PosButton
                variant="danger"
                disabled={!selectedCheck}
                onClick={() => {
                  if (!selectedCheck) return;
                  ctrl.requestBill(selected.name);
                  ctrl.setPayCheckId(selectedCheck.id);
                  ctrl.goto("payments");
                }}
              >
                ✕ {s.tables.closeBill}
              </PosButton>
            </div>
          </div>
        )}
      </PosCard>
    </div>
  );
}
