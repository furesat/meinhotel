"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ProductSearchPicker, type PickerProduct } from "@/components/pos/product-search-picker";
import { addPosItemFromProductAction } from "@/server/actions/pos";

export function PosAddItemForm({
  checkId,
  products,
  currency,
  searchPlaceholder,
  emptyLabel,
  changeProductLabel,
  addLabel,
}: {
  checkId: string;
  products: PickerProduct[];
  currency: string;
  searchPlaceholder: string;
  emptyLabel: string;
  changeProductLabel: string;
  addLabel: string;
}) {
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const hasSelection = useMemo(() => products.some((p) => p.id === productId), [products, productId]);

  return (
    <form action={addPosItemFromProductAction} className="grid gap-2">
      <input type="hidden" name="check_id" value={checkId} />
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="quantity" value={quantity} />
      <ProductSearchPicker
        products={products}
        currency={currency}
        productId={productId}
        quantity={quantity}
        onProductChange={setProductId}
        onQuantityChange={setQuantity}
        searchPlaceholder={searchPlaceholder}
        emptyLabel={emptyLabel}
        changeProductLabel={changeProductLabel}
      />
      <Button type="submit" size="sm" disabled={!hasSelection} className="w-fit">
        {addLabel}
      </Button>
    </form>
  );
}
