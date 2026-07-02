"use client";

// Stok screen: low-stock alerts, reorder suggestions and recipe cost analysis.
// There are no inventory/recipe tables in the PMS yet, so this module runs on
// clearly-badged sample data (backend work documented in the handoff notes).

import { useMemo } from "react";
import { getDemoStock, getDemoSupplies } from "@/lib/pos/bar-demo";
import type { BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosRow, PosSectionTitle, ProductGlyph } from "@/components/pos/bar/primitives";
import { DrinkIcon, PosIcon } from "@/components/pos/bar/icons";
import { StockStatus } from "@/components/pos/bar/reports-screen";

export function StockScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money, data } = ctrl;
  const stock = useMemo(() => getDemoStock(data.language), [data.language]);
  const supplies = useMemo(() => getDemoSupplies(data.language), [data.language]);
  const spritz = data.products.find((product) => product.name === "Aperol Spritz") ?? data.products[0];
  const salePriceCents = spritz?.priceCents ?? 38000;
  const costCents = Math.round(salePriceCents * 0.2854);
  const profitCents = salePriceCents - costCents;
  const margin = salePriceCents > 0 ? ((profitCents / salePriceCents) * 100).toFixed(2) : "0";

  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto">
      <div className="flex items-center gap-2">
        <PosBadge tone="dim">{s.demoBadge}</PosBadge>
        <p className="text-xs text-[var(--pos-text-dim)]">{s.stock.backendNote}</p>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.2fr_1fr]">
        <PosCard className="p-4">
          <PosSectionTitle>{s.stock.lowStockAlerts}</PosSectionTitle>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                <th className="pb-2 font-medium">{s.reports.product}</th>
                <th className="pb-2 text-right font-medium">{s.reports.onHand}</th>
                <th className="pb-2 pl-3 text-right font-medium">{s.stock.minimum}</th>
                <th className="pb-2 pl-4 font-medium">{s.reports.status}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pos-border)]">
              {stock.map((row) => (
                <tr key={row.name}>
                  <td className="py-2.5 text-[var(--pos-text)]">
                    <span className="inline-flex items-center gap-2">
                      <DrinkIcon name={row.icon} className="h-5 w-5 text-[var(--pos-accent)]" />
                      {row.name}
                    </span>
                  </td>
                  <td className="py-2.5 text-right tabular-nums">
                    {row.onHand} {row.unit}
                  </td>
                  <td className="py-2.5 pl-3 text-right tabular-nums text-[var(--pos-text-dim)]">{row.minimum}</td>
                  <td className="py-2.5 pl-4">
                    <StockStatus ctrl={ctrl} status={row.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <PosButton className="mt-3 w-full" onClick={() => ctrl.toastErr(s.tables.comingSoon)}>
            {s.stock.fullList}
          </PosButton>
        </PosCard>

        <div className="flex flex-col gap-3">
          <PosCard className="p-4">
            <PosSectionTitle>{s.stock.recipeCost}</PosSectionTitle>
            <div className="flex items-center gap-4">
              <ProductGlyph icon={spritz?.icon ?? "spritz"} className="h-24 w-24 shrink-0 text-4xl" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="bar-pos-serif text-lg text-[var(--pos-text)]">{spritz?.name ?? "Aperol Spritz"}</p>
                <PosRow label={s.stock.salePrice} value={money(salePriceCents)} />
                <PosRow label={s.stock.cost} value={money(costCents)} />
                <PosRow label={s.stock.profit} value={money(profitCents)} tone="green" />
                <PosRow label={s.stock.margin} value={`%${margin.replace(".", ",")}`} tone="gold" strong />
              </div>
            </div>
            <PosButton className="mt-3 w-full" onClick={() => ctrl.toastErr(s.tables.comingSoon)}>
              {s.stock.allRecipes}
            </PosButton>
          </PosCard>

          <PosCard className="p-4">
            <PosSectionTitle>{s.stock.supplierSuggestions}</PosSectionTitle>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
                  <th className="pb-2 font-medium">{s.reports.product}</th>
                  <th className="pb-2 text-right font-medium">{s.stock.suggestedQty}</th>
                  <th className="pb-2 pl-3 font-medium">{s.stock.supplier}</th>
                  <th className="pb-2 pl-3 text-right font-medium">{s.stock.eta}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pos-border)]">
                {supplies.map((row) => (
                  <tr key={row.name}>
                    <td className="py-2 text-[var(--pos-text)]">
                      <span className="inline-flex items-center gap-2">
                        <DrinkIcon name={row.icon} className="h-5 w-5 text-[var(--pos-accent)]" />
                        {row.name}
                      </span>
                    </td>
                    <td className="py-2 text-right tabular-nums">{row.qty}</td>
                    <td className="py-2 pl-3 text-[var(--pos-text-dim)]">{row.supplier}</td>
                    <td className="py-2 pl-3 text-right tabular-nums text-[var(--pos-text-dim)]">{row.eta}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <PosButton variant="gold" className="mt-3 w-full" onClick={() => ctrl.toastErr(s.tables.comingSoon)}>
              <PosIcon name="box" /> {s.stock.createOrder}
            </PosButton>
          </PosCard>
        </div>
      </div>
    </div>
  );
}
