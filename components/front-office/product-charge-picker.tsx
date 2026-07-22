"use client";

import { useMemo, useRef, useState } from "react";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatMoneyCents } from "@/lib/invoices/money";
import { postFolioChargeFromProduct } from "@/server/actions/folio";
import { usePendingFolio } from "@/components/front-office/folio-pending";
import { ProductSearchPicker } from "@/components/pos/product-search-picker";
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
  changeProduct?: string;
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
  const [postingDate, setPostingDate] = useState(today);
  const pendingFolio = usePendingFolio();
  // Stable per-operation idempotency token (client-only, reused on retry).
  const idemToken = useRef<string | null>(null);

  const priceOf = (p: SaleProduct) => Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0);
  const pickerProducts = useMemo(() => products.map((p) => ({ id: p.id, code: p.code, name: p.name, price_gross_cents: priceOf(p) })), [products]);
  const selected = useMemo(() => products.find((p) => p.id === productId), [products, productId]);
  const lineGross = selected ? Math.round(priceOf(selected) * (Number.isFinite(quantity) ? quantity : 0)) : 0;
  const taxRate = Number(selected?.tax_rate_percent ?? 0);
  const taxCents = taxRate > 0 ? lineGross - Math.round(lineGross / (1 + taxRate / 100)) : 0;

  // Optimistic: show the row immediately; the server still resolves the real
  // price/tax from the product definition and the refreshed ledger replaces
  // the pending row when the action completes (or reverts it on error).
  const submit = async (formData: FormData) => {
    if (selected) {
      pendingFolio?.addPending({
        key: `product-${Date.now()}`,
        description: [selected.code, selected.name].filter(Boolean).join(" · ") || selected.name,
        amountCents: lineGross || null,
        postingDate,
      });
    }
    formData.set("idempotency_key", (idemToken.current ??= crypto.randomUUID()));
    await postFolioChargeFromProduct(formData);
  };

  return (
    <form action={submit} className="grid gap-2 md:col-span-2">
      <input type="hidden" name="reservation_id" value={reservationId} />
      <input type="hidden" name="return_to" value={`/reservations?selected=${reservationId}&tab=folio`} />
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="quantity" value={quantity} />
      <h3 className="font-semibold">{strings.sellProduct}</h3>
      {products.length === 0 ? (
        <p className="text-xs text-muted-foreground">{strings.noProducts}</p>
      ) : (
        <>
          <ProductSearchPicker
            products={pickerProducts}
            currency={currency}
            productId={productId}
            quantity={quantity}
            onProductChange={setProductId}
            onQuantityChange={setQuantity}
            searchPlaceholder={strings.selectProduct}
            emptyLabel={strings.noProducts}
            changeProductLabel={strings.changeProduct ?? "✕"}
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              name="posting_date"
              type="date"
              value={postingDate}
              onChange={(e) => setPostingDate(e.target.value)}
              aria-label={strings.postingDate}
              className="h-9 rounded-xl border px-3 text-sm"
            />
            <SubmitButton size="sm" disabled={!productId} className="w-fit">
              {strings.addProduct}
            </SubmitButton>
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
