// The bar menu was first priced in Turkish lira. In a euro hotel the same
// numbers meant € 380 for an Aperol Spritz and € 50 for an extra shot. The
// relative price list is kept; one divisor turns it into euro start prices the
// hotel can adjust (380 → 9.50, 160 → 4.00, 260 → 6.50).
export const LIRA_LIST_DIVISOR = 40;

export function barListPriceCents(listCents: number, currency: string | null | undefined): number {
  if ((currency ?? "").toUpperCase() === "TRY") return listCents;
  return Math.round(listCents / LIRA_LIST_DIVISOR / 10) * 10;
}
