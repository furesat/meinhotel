import type { BarPosOrderItem } from "@/components/pos/bar-pos-types";

export function formatPosMoney(cents: number, currency: string) {
  try {
    return new Intl.NumberFormat("tr-TR", { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ${currency}`;
  }
}

export function orderSubtotal(items: BarPosOrderItem[]) {
  return items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
}

export function orderTotals(items: BarPosOrderItem[]) {
  const subtotal = orderSubtotal(items);
  const service = Math.round(subtotal * 0.1);
  const tax = Math.round((subtotal + service) * 0.1);
  const discount = items.length > 4 ? 20000 : 0;
  return { subtotal, service, tax, discount, total: subtotal + service + tax - discount };
}
