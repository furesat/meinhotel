"use client";

// Masalar screen: area tabs + status legend + visual floor map on the left,
// selected table detail panel with actions on the right, quick product strip
// at the bottom. Table status is derived from real open checks (a table with
// an open check is occupied; "Hesabı Kapat" marks it as awaiting the bill).

import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { BarPosFloorElement, BarPosFloorLayout, BarPosTable, BarPosTableArea, BarPosTableShape } from "@/lib/pos/bar-types";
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
const SHAPES: BarPosTableShape[] = ["round", "square", "rectangle", "banquet", "highTop", "sofa"];

export function TablesScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money } = ctrl;
  const [area, setArea] = useState<BarPosTableArea>("salon");
  const [editMode, setEditMode] = useState(false);
  const [draftLayout, setDraftLayout] = useState<BarPosFloorLayout>(ctrl.data.tableLayout);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [, forceTick] = useState(0);

  // Re-render every 30s so the "open for" duration in the detail panel ticks.
  useEffect(() => {
    const id = window.setInterval(() => forceTick((value) => value + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => setDraftLayout(ctrl.data.tableLayout), [ctrl.data.tableLayout]);

  const layoutTables = editMode ? draftLayout.tables : ctrl.data.tables;
  const layoutElements = editMode ? draftLayout.elements : ctrl.data.tableLayout.elements;

  const statusOf = (table: BarPosTable): TableStatus => {
    const check = ctrl.checkForTable(table.name);
    if (!check) return "free";
    return ctrl.billRequested.has(table.name) ? "bill" : "occupied";
  };

  const query = ctrl.searchQuery.trim().toLocaleLowerCase("tr");
  const areaTables = useMemo(() => {
    const source = query
      ? layoutTables.filter((table) => table.name.toLocaleLowerCase("tr").includes(query))
      : layoutTables.filter((table) => table.area === area);
    return source;
  }, [layoutTables, area, query]);

  const selected = layoutTables.find((table) => table.id === ctrl.selectedTableId) ?? null;
  const selectedElement = editMode ? draftLayout.elements.find((element) => element.id === selectedElementId) ?? null : null;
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

  function updateDraftTable(id: string, patch: Partial<BarPosTable>) {
    setDraftLayout((current) => ({ ...current, tables: current.tables.map((table) => table.id === id ? { ...table, ...patch } : table) }));
  }

  function updateDraftElement(id: string, patch: Partial<BarPosFloorElement>) {
    setDraftLayout((current) => ({ ...current, elements: current.elements.map((element) => element.id === id ? { ...element, ...patch } : element) }));
  }

  function addDraftTable() {
    const id = `custom-${Date.now()}`;
    const table: BarPosTable = { id, demo: true, name: `T${draftLayout.tables.length + 1}`, capacity: 4, area, shape: "round", x: 12, y: 14, w: 16, h: 16, zone: s.areas[area] };
    setDraftLayout((current) => ({ ...current, tables: [...current.tables, table] }));
    setSelectedElementId(null);
    ctrl.setSelectedTableId(id);
  }

  function addElement(kind: BarPosFloorElement["kind"]) {
    const label = kind === "zone" || kind === "label" ? s.areas[area] : "";
    const element: BarPosFloorElement = { id: `${kind}-${Date.now()}`, kind, label, x: 8, y: kind === "wall" ? 4 : 8, w: kind === "wall" || kind === "divider" ? 72 : 28, h: kind === "wall" || kind === "divider" ? 3 : 10 };
    setDraftLayout((current) => ({ ...current, elements: [...current.elements, element] }));
    setSelectedElementId(element.id);
    ctrl.setSelectedTableId(null);
  }

  function duplicateSelected() {
    if (!selected) return;
    const copy = { ...selected, id: `custom-${Date.now()}`, name: `${selected.name} 2`, x: Math.min(92, (selected.x ?? 10) + 5), y: Math.min(92, (selected.y ?? 10) + 5), demo: true };
    setDraftLayout((current) => ({ ...current, tables: [...current.tables, copy] }));
    setSelectedElementId(null);
    ctrl.setSelectedTableId(copy.id);
  }

  function deleteSelected() {
    if (selectedElement) {
      if (!window.confirm(s.tables.delete)) return;
      setDraftLayout((current) => ({ ...current, elements: current.elements.filter((element) => element.id !== selectedElement.id) }));
      setSelectedElementId(null);
      return;
    }
    if (!selected || !window.confirm(s.tables.delete)) return;
    setDraftLayout((current) => ({ ...current, tables: current.tables.filter((table) => table.id !== selected.id) }));
    ctrl.setSelectedTableId(null);
  }

  async function saveLayout() {
    const ok = await ctrl.saveTableLayout(draftLayout);
    if (ok) setEditMode(false);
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
            <PosButton className="min-h-9 px-3 text-xs" onClick={() => { ctrl.setCartTableName(s.order.walkIn); ctrl.goto("order"); }}><PosIcon name="bolt" /> {s.tables.quickSale}</PosButton>
            <PosButton className="min-h-9 px-3 text-xs" onClick={() => setEditMode((value) => !value)}><PosIcon name="sliders" /> {editMode ? s.tables.serviceMode : s.tables.editLayout}</PosButton>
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
          {editMode ? (
            <div className="relative z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-panel-glass)] p-2">
              <PosButton className="min-h-9 px-3 text-xs" onClick={addDraftTable}><PosIcon name="plus" /> {s.tables.addTable}</PosButton>
              <PosButton className="min-h-9 px-3 text-xs" onClick={() => addElement("wall")}><PosIcon name="minus" /> {s.tables.addWall}</PosButton>
              <PosButton className="min-h-9 px-3 text-xs" onClick={() => addElement("divider")}><PosIcon name="minus" /> {s.tables.addDivider}</PosButton>
              <PosButton className="min-h-9 px-3 text-xs" onClick={() => addElement("zone")}><PosIcon name="map" /> {s.tables.addZone}</PosButton>
              <PosButton className="min-h-9 px-3 text-xs" onClick={() => addElement("label")}><PosIcon name="edit" /> {s.tables.addLabel}</PosButton>
              <PosButton className="min-h-9 px-3 text-xs" disabled={!selected} onClick={duplicateSelected}>{s.tables.duplicate}</PosButton>
              <PosButton className="min-h-9 px-3 text-xs" disabled={!selected && !selectedElement} onClick={deleteSelected}>{s.tables.delete}</PosButton>
              <PosButton variant="gold" className="ml-auto min-h-9 px-3 text-xs" disabled={ctrl.busy} onClick={() => void saveLayout()}>{s.tables.saveLayout}</PosButton>
              <PosButton className="min-h-9 px-3 text-xs" onClick={() => { setDraftLayout(ctrl.data.tableLayout); setEditMode(false); }}>{s.tables.discardLayout}</PosButton>
            </div>
          ) : null}
          <div className="relative min-h-[24rem]">
            {layoutElements.filter(() => !query).map((element) => (
              <div
                key={element.id}
                role={editMode ? "button" : undefined}
                tabIndex={editMode ? 0 : undefined}
                onClick={() => {
                  if (!editMode) return;
                  setSelectedElementId(element.id);
                  ctrl.setSelectedTableId(null);
                }}
                onKeyDown={(event) => {
                  if (!editMode || (event.key !== "Enter" && event.key !== " ")) return;
                  setSelectedElementId(element.id);
                  ctrl.setSelectedTableId(null);
                }}
                className={cn(
                  "absolute rounded-xl border text-[11px] font-semibold uppercase tracking-[0.14em]",
                  element.kind === "zone" ? "border-[var(--pos-border)] bg-[var(--pos-accent-bg)] text-[var(--pos-accent-text)]" : "border-[var(--pos-border-strong)] bg-[var(--pos-panel)] text-[var(--pos-text-dim)]",
                  editMode && selectedElementId === element.id && "border-[var(--pos-border-active)] shadow-[0_0_0_3px_var(--pos-accent-bg)]",
                )}
                style={{ left: `${element.x}%`, top: `${element.y}%`, width: `${element.w}%`, height: `${element.h}%` }}
              >
                <span className="p-2">{element.label}</span>
              </div>
            ))}
            {areaTables.map((table) => {
              const status = statusOf(table);
              const style = STATUS_STYLE[status];
              const check = ctrl.checkForTable(table.name);
              const isSelected = ctrl.selectedTableId === table.id;
              const seats = Math.min(Math.max(table.capacity, 2), 8);
              return (
                <div key={table.id} className="absolute" style={{ left: `${table.x ?? 10}%`, top: `${table.y ?? 10}%`, width: `${table.w ?? 16}%`, height: `${table.h ?? 16}%` }}>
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
                    onClick={() => {
                      setSelectedElementId(null);
                      ctrl.setSelectedTableId(table.id);
                    }}
                    className={cn(
                      "absolute inset-1 flex flex-col items-center justify-center gap-0.5 border-2 bg-[radial-gradient(120%_120%_at_35%_20%,#241c12,#120e09_70%)] shadow-[inset_0_1px_0_var(--pos-focus-ring),0_10px_26px_rgba(0,0,0,0.5)] transition-all duration-150 hover:scale-[1.05]",
                      (table.shape ?? "round") === "round" || (table.shape ?? "round") === "highTop" ? "rounded-full" : (table.shape ?? "round") === "sofa" ? "rounded-[2rem]" : "rounded-xl",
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
        {!selected && !selectedElement ? (
          <p className="p-6 text-center text-sm text-[var(--pos-text-dim)]">{s.tables.selectPrompt}</p>
        ) : selectedElement ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--pos-border)] px-4 py-3.5">
              <h2 className="bar-pos-serif text-xl text-[var(--pos-text)]">{s.tables.element}</h2>
              <PosBadge tone="dim">{selectedElement.kind}</PosBadge>
            </div>
            <div className="grid gap-2 px-4 py-3">
              <label className="text-[11px] text-[var(--pos-text-dim)]">{s.tables.elementLabel}<input value={selectedElement.label} onChange={(event) => updateDraftElement(selectedElement.id, { label: event.target.value })} className="mt-1 h-10 w-full rounded-xl border px-3 text-sm" /></label>
              <div className="grid grid-cols-4 gap-1.5">
                <PosButton className="min-h-9" onClick={() => updateDraftElement(selectedElement.id, { y: Math.max(0, selectedElement.y - 4) })}>↑</PosButton>
                <PosButton className="min-h-9" onClick={() => updateDraftElement(selectedElement.id, { x: Math.max(0, selectedElement.x - 4) })}>←</PosButton>
                <PosButton className="min-h-9" onClick={() => updateDraftElement(selectedElement.id, { x: Math.min(96, selectedElement.x + 4) })}>→</PosButton>
                <PosButton className="min-h-9" onClick={() => updateDraftElement(selectedElement.id, { y: Math.min(96, selectedElement.y + 4) })}>↓</PosButton>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <PosButton className="min-h-9 text-xs" onClick={() => updateDraftElement(selectedElement.id, { w: Math.max(4, selectedElement.w - 4), h: Math.max(2, selectedElement.h - 2) })}>{s.tables.resizeSmaller}</PosButton>
                <PosButton className="min-h-9 text-xs" onClick={() => updateDraftElement(selectedElement.id, { w: Math.min(100, selectedElement.w + 4), h: Math.min(100, selectedElement.h + 2) })}>{s.tables.resizeLarger}</PosButton>
              </div>
            </div>
          </div>
        ) : selected ? (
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
              {editMode && selected ? (
                <div className="grid gap-2 rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-card)]/45 p-3">
                  <label className="text-[11px] text-[var(--pos-text-dim)]">{s.tables.tableName}<input value={selected.name} onChange={(event) => updateDraftTable(selected.id, { name: event.target.value })} className="mt-1 h-10 w-full rounded-xl border px-3 text-sm" /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-[var(--pos-text-dim)]">{s.tables.tableCapacity}<input value={selected.capacity} type="number" min={1} max={40} onChange={(event) => updateDraftTable(selected.id, { capacity: Number(event.target.value) })} className="mt-1 h-10 w-full rounded-xl border px-3 text-sm" /></label>
                    <label className="text-[11px] text-[var(--pos-text-dim)]">{s.tables.tableShape}<select value={selected.shape ?? "round"} onChange={(event) => updateDraftTable(selected.id, { shape: event.target.value as BarPosTableShape })} className="mt-1 h-10 w-full rounded-xl border px-3 text-sm">{SHAPES.map((shape) => <option key={shape} value={shape}>{s.tables.shapes[shape]}</option>)}</select></label>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    <PosButton className="min-h-9" onClick={() => updateDraftTable(selected.id, { y: Math.max(0, (selected.y ?? 0) - 4) })}>↑</PosButton>
                    <PosButton className="min-h-9" onClick={() => updateDraftTable(selected.id, { x: Math.max(0, (selected.x ?? 0) - 4) })}>←</PosButton>
                    <PosButton className="min-h-9" onClick={() => updateDraftTable(selected.id, { x: Math.min(92, (selected.x ?? 0) + 4) })}>→</PosButton>
                    <PosButton className="min-h-9" onClick={() => updateDraftTable(selected.id, { y: Math.min(92, (selected.y ?? 0) + 4) })}>↓</PosButton>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <PosButton className="min-h-9 text-xs" onClick={() => updateDraftTable(selected.id, { w: Math.max(8, (selected.w ?? 16) - 2), h: Math.max(8, (selected.h ?? 16) - 2) })}>{s.tables.resizeSmaller}</PosButton>
                    <PosButton className="min-h-9 text-xs" onClick={() => updateDraftTable(selected.id, { w: Math.min(40, (selected.w ?? 16) + 2), h: Math.min(40, (selected.h ?? 16) + 2) })}>{s.tables.resizeLarger}</PosButton>
                  </div>
                </div>
              ) : null}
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
        ) : null}
      </PosCard>
    </div>
  );
}
