/** Unknown financial data is not zero. */
export function hasCompleteRows(result: { data?: unknown; error?: unknown; count?: number | null }): boolean {
  return !result.error && Array.isArray(result.data) &&
    typeof result.count === "number" && Number.isSafeInteger(result.count) &&
    result.count === result.data.length;
}
export function exactOpenBalance(data: unknown): number | null {
  if (!data || typeof data !== "object" || !("open_cents" in data)) return null;
  const amount = data.open_cents;
  return typeof amount === "number" && Number.isSafeInteger(amount) ? amount : null;
}
