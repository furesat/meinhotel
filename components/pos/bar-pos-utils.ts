import type { BarPosOrderItem } from "@/components/pos/bar-pos-types";

export function formatPosMoney(cents: number, currency: string) {
  try {
    return new Intl.NumberFormat("tr-TR", { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ${currency}`;
  }
}

export function orderSubtotal(items: BarPosOrderItem[]) {
  return items.reduce((sum, item) => sum + item.lineGrossCents, 0);
}

export function orderTotals(items: BarPosOrderItem[]) {
  const subtotal = orderSubtotal(items);
  const net = items.reduce((sum, item) => {
    const divisor = 1 + Number(item.taxRate ?? 0) / 100;
    return sum + Math.round(item.lineGrossCents / (divisor > 0 ? divisor : 1));
  }, 0);
  const tax = Math.max(0, subtotal - net);
  return { subtotal, service: 0, tax, discount: 0, total: Math.max(0, subtotal) };
}
