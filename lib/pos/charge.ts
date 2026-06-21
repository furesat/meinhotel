export type PosChargeProduct = {
  id: string;
  code?: string | null;
  name: string;
  unit_price_gross_cents?: number | null;
  price_gross_cents?: number | null;
  department_id?: string | null;
  revenue_code_id?: string | null;
  tax_rate_percent?: number | null;
};

export type PosChargeItemInput = { productId: string; quantity: number };

export type PosFolioEntryInsert = {
  hotel_id: string;
  reservation_id: string;
  entry_type: "charge";
  source: string;
  external_ref: string | null;
  product_id: string;
  revenue_code_id: string | null;
  department_id: string | null;
  description: string;
  quantity: number;
  unit_price_gross_cents: number;
  amount_cents: number;
  tax_rate_percent: number;
  posting_date: string;
  target_window: "main";
};

export type BuildPosFolioEntriesResult = {
  entries: PosFolioEntryInsert[];
  totalCents: number;
  missingProductIds: string[];
};

const productPrice = (p: PosChargeProduct) => Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0);

/**
 * Turn a list of POS line requests into folio charge inserts, resolving price,
 * tax and revenue routing from the (already loaded, hotel-scoped) products.
 * Pure so it can be unit tested; the API route handles auth and persistence.
 * Lines whose product is unknown are reported in `missingProductIds`; zero-value
 * lines are skipped (the folio rejects zero-amount rows).
 */
export function buildPosFolioEntries(params: {
  reservationId: string;
  hotelId: string;
  products: PosChargeProduct[];
  items: PosChargeItemInput[];
  postingDate: string;
  source?: string;
  externalRef?: string | null;
}): BuildPosFolioEntriesResult {
  const byId = new Map(params.products.map((p) => [p.id, p]));
  const entries: PosFolioEntryInsert[] = [];
  const missingProductIds: string[] = [];
  let totalCents = 0;

  for (const item of params.items) {
    const product = byId.get(item.productId);
    if (!product) {
      missingProductIds.push(item.productId);
      continue;
    }
    const quantity = item.quantity;
    const unitGross = productPrice(product);
    const amountCents = Math.round(unitGross * quantity);
    if (amountCents === 0) continue;
    entries.push({
      hotel_id: params.hotelId,
      reservation_id: params.reservationId,
      entry_type: "charge",
      source: params.source ?? "pos",
      external_ref: params.externalRef ?? null,
      product_id: product.id,
      revenue_code_id: product.revenue_code_id ?? null,
      department_id: product.department_id ?? null,
      description: [product.code, product.name].filter(Boolean).join(" · ") || product.name,
      quantity,
      unit_price_gross_cents: unitGross,
      amount_cents: amountCents,
      tax_rate_percent: Number(product.tax_rate_percent ?? 0),
      posting_date: params.postingDate,
      target_window: "main",
    });
    totalCents += amountCents;
  }

  return { entries, totalCents, missingProductIds };
}
