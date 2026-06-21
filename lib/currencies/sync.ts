/* eslint-disable @typescript-eslint/no-explicit-any */
import type { createClient } from "@/lib/supabase/server";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type CurrencyRow = { id: string; code: string; auto_update: boolean; is_default: boolean };
export type CurrencyRateUpdate = { id: string; exchange_rate: number };

/**
 * Map fetched FX rates (units of currency per 1 primary) onto exchange-rate
 * updates. Pure so it is unit tested. The primary currency is pinned to 1; only
 * auto_update currencies with a known rate are updated.
 */
export function buildCurrencyRateUpdates(
  currencies: CurrencyRow[],
  rates: Record<string, number>,
  primaryCode: string,
): CurrencyRateUpdate[] {
  const updates: CurrencyRateUpdate[] = [];
  for (const currency of currencies) {
    if (currency.code === primaryCode) {
      updates.push({ id: currency.id, exchange_rate: 1 });
      continue;
    }
    if (!currency.auto_update) continue;
    const rate = rates[currency.code];
    if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
      updates.push({ id: currency.id, exchange_rate: rate });
    }
  }
  return updates;
}

/**
 * Fetch daily FX rates (exchangerate.host) for a hotel's primary currency and
 * persist them. Returns the number of currencies updated. Best-effort: returns
 * 0 on any failure rather than throwing.
 */
export async function syncHotelCurrencyRates(supabase: SupabaseClient, hotelId: string): Promise<number> {
  const db = supabase as any;
  const { data, error } = await db.from("currencies").select("id, code, auto_update, is_default").eq("hotel_id", hotelId);
  if (error || !data || data.length === 0) return 0;
  const currencies = data as CurrencyRow[];
  const primary = currencies.find((c) => c.is_default) ?? currencies[0];
  if (!primary) return 0;
  const symbols = currencies.filter((c) => c.code !== primary.code).map((c) => c.code);
  if (symbols.length === 0) return 0;

  let rates: Record<string, number> = {};
  try {
    const url = `https://api.exchangerate.host/latest?base=${encodeURIComponent(primary.code)}&symbols=${encodeURIComponent(symbols.join(","))}`;
    const res = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store" });
    if (!res.ok) return 0;
    const json = (await res.json()) as { rates?: Record<string, number> };
    rates = json.rates ?? {};
  } catch {
    return 0;
  }

  const updates = buildCurrencyRateUpdates(currencies, rates, primary.code);
  let updated = 0;
  for (const u of updates) {
    const { error: updateError } = await db.from("currencies").update({ exchange_rate: u.exchange_rate }).eq("id", u.id).eq("hotel_id", hotelId);
    if (!updateError) updated += 1;
  }
  return updated;
}
