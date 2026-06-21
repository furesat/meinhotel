"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatMoneyCents } from "@/lib/invoices/money";
import { postFolioChargeFromProduct } from "@/server/actions/folio";
import type { SaleProduct } from "@/components/front-office/reservation-detail";

type Strings = {
  sellProduct: string;
  product: string;
  selectProduct: string;
  addProduct: string;
  noProducts: string;
  quantity: string;
  postingDate: string;
  unitPrice: string;
  taxRate: string;
};

/**
 * Folio "sell article" form with a live gross/tax preview. The amount is still
 * resolved server-side from the product on submit; the preview is display-only.
 */
export function ProductChargePicker({
  reservationId,
  today,
  currency,
  products,
  strings,
}: {
  reservationId: string;
  today: string;
  currency: string;
  products: SaleProduct[];
  strings: Strings;
}) {
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState(1);

  const priceOf = (p: SaleProduct) => Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0);
  const selected = useMemo(() => products.find((p) => p.id === productId), [products, productId]);
  const lineGross = selected ? Math.round(priceOf(selected) * (Number.isFinite(quantity) ? quantity : 0)) : 0;
  const taxRate = Number(selected?.tax_rate_percent ?? 0);
  const taxCents = taxRate > 0 ? lineGross - Math.round(lineGross / (1 + taxRate / 100)) : 0;

  return (
    <form action={postFolioChargeFromProduct} className="grid gap-2 md:col-span-2">
      <input type="hidden" name="reservation_id" value={reservationId} />
      <input type="hidden" name="return_to" value={`/reservations?selected=${reservationId}&tab=folio`} />
      <h3 className="font-semibold">{strings.sellProduct}</h3>
      {products.length === 0 ? (
        <p className="text-xs text-muted-foreground">{strings.noProducts}</p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-[1fr_5rem_8rem_auto]">
            <select
              name="product_id"
              required
              aria-label={strings.product}
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="h-10 rounded-xl border px-3 text-sm"
            >
              <option value="" disabled>
                {strings.selectProduct}
              </option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {[p.code, p.name].filter(Boolean).join(" · ")} — {formatMoneyCents(priceOf(p), currency)}
                </option>
              ))}
            </select>
            <input
              name="quantity"
              type="number"
              step="0.01"
              min="0.01"
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              aria-label={strings.quantity}
              className="h-10 rounded-xl border px-3 text-sm"
            />
            <input
              name="posting_date"
              type="date"
              defaultValue={today}
              aria-label={strings.postingDate}
              className="h-10 rounded-xl border px-3 text-sm"
            />
            <Button type="submit" size="sm" disabled={!productId}>
              {strings.addProduct}
            </Button>
          </div>
          {selected && (
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground tabular-nums">{formatMoneyCents(lineGross, currency)}</span>
              {taxRate > 0 ? (
                <>
                  {" · "}
                  {strings.taxRate} {taxRate}% = {formatMoneyCents(taxCents, currency)}
                </>
              ) : null}
            </p>
          )}
        </>
      )}
    </form>
  );
}
