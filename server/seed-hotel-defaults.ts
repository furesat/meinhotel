/* eslint-disable @typescript-eslint/no-explicit-any */
import type { createClient } from "@/lib/supabase/server";
import {
  DEFAULT_BOARD_TYPES,
  DEFAULT_CURRENCIES,
  DEFAULT_DEPARTMENTS,
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_POS_OUTLETS,
  DEFAULT_POS_TABLES,
  DEFAULT_PRODUCTS,
  DEFAULT_RATE_TYPES,
  DEFAULT_REVENUE_CODES,
  DEFAULT_TAXES,
} from "@/lib/defaults/master-data";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Seed a freshly created hotel with editable default master data (taxes,
 * departments, revenue codes, products, POS outlets, board & rate types) so the
 * property is operational immediately. Best-effort: never throws, so hotel
 * creation succeeds even if a table is not migrated yet. Idempotent — skips when
 * the hotel already has departments.
 */
export async function seedHotelDefaults(supabase: SupabaseClient, hotelId: string, currency: string): Promise<void> {
  const db = supabase as any;
  try {
    const { data: existing } = await db.from("departments").select("id").eq("hotel_id", hotelId).limit(1);
    if (existing && existing.length > 0) return; // already seeded
  } catch {
    return; // definitions schema not available
  }

  const insertReturning = async (table: string, rows: any[]): Promise<any[]> => {
    if (rows.length === 0) return [];
    const { data, error } = await db.from(table).insert(rows.map((r) => ({ ...r, hotel_id: hotelId }))).select();
    if (error) throw error;
    return (data ?? []) as any[];
  };

  try {
    // Independent definitions first (failures here must not abort the rest).
    await insertReturning("board_types", DEFAULT_BOARD_TYPES.map((b) => ({ code: b.code, name: b.name }))).catch(() => []);
    await insertReturning("rate_types", DEFAULT_RATE_TYPES.map((r) => ({ code: r.code, name: r.name, currency, is_default: r.is_default }))).catch(() => []);
    // Guarantee the hotel's primary currency is present and the single default.
    const currencyRows = DEFAULT_CURRENCIES.some((c) => c.code === currency)
      ? DEFAULT_CURRENCIES
      : [{ code: currency, symbol: "", decimals: 2, exchange_rate: 1, auto_update: true }, ...DEFAULT_CURRENCIES];
    await insertReturning(
      "currencies",
      currencyRows.map((c) => ({ code: c.code, symbol: c.symbol, decimals: c.decimals, exchange_rate: c.exchange_rate, auto_update: c.auto_update, is_default: c.code === currency })),
    ).catch(() => []);
    await insertReturning(
      "payment_methods",
      DEFAULT_PAYMENT_METHODS.map((m, i) => ({ code: m.code, name: m.name, kind: m.kind, is_active: true, sort_order: i })),
    ).catch(() => []);

    // Taxes → map by name.
    const taxRows = await insertReturning(
      "tax_rates",
      DEFAULT_TAXES.map((t) => ({ name: t.name, rate_percent: t.rate_percent, kind: t.kind, is_active: true })),
    );
    const taxIdByKey = new Map<string, string>();
    for (const t of DEFAULT_TAXES) {
      const row = taxRows.find((r) => r.name === t.name);
      if (row) taxIdByKey.set(t.key, row.id);
    }

    // Departments → map by code.
    const deptRows = await insertReturning(
      "departments",
      DEFAULT_DEPARTMENTS.map((d) => ({ code: d.code, name: d.name, type: d.type, is_active: true })),
    );
    const deptIdByCode = new Map<string, string>();
    for (const row of deptRows) deptIdByCode.set(row.code, row.id);

    // Revenue codes → link department + tax; map by code.
    const revRows = await insertReturning(
      "revenue_codes",
      DEFAULT_REVENUE_CODES.map((rc) => ({
        code: rc.code,
        name: rc.name,
        department_id: deptIdByCode.get(rc.departmentCode) ?? null,
        tax_rate_id: taxIdByKey.get(rc.taxKey) ?? null,
        kind: rc.kind,
        default_price_cents: 0,
        is_active: true,
        posts_to_folio: true,
      })),
    );
    const revIdByCode = new Map<string, string>();
    for (const row of revRows) revIdByCode.set(row.code, row.id);

    // Products → link department + revenue code + tax.
    await insertReturning(
      "products",
      DEFAULT_PRODUCTS.map((p) => ({
        code: p.code,
        name: p.name,
        department_id: deptIdByCode.get(p.departmentCode) ?? null,
        revenue_code_id: revIdByCode.get(p.revenueCode) ?? null,
        tax_rate_id: taxIdByKey.get(p.taxKey) ?? null,
        kind: p.kind,
        price_gross_cents: p.price_gross_cents,
        unit_price_gross_cents: p.price_gross_cents,
        is_active: true,
      })),
    ).catch(() => []);

    // POS outlets → link default department + revenue code.
    const outletRows = await insertReturning(
      "pos_outlets",
      DEFAULT_POS_OUTLETS.map((o) => ({
        code: o.code,
        name: o.name,
        default_department_id: deptIdByCode.get(o.departmentCode) ?? null,
        default_revenue_code_id: revIdByCode.get(o.revenueCode) ?? null,
        active: true,
      })),
    ).catch(() => [] as any[]);

    // POS tables → attached to the first outlet (e.g. Restaurant).
    const firstOutletId = outletRows[0]?.id ?? null;
    await insertReturning(
      "pos_tables",
      DEFAULT_POS_TABLES.map((t, i) => ({ outlet_id: firstOutletId, name: t.name, capacity: t.capacity, active: true, sort_order: i })),
    ).catch(() => []);
  } catch {
    // Seeding is best-effort; the hotel is already created. Leave partial data
    // in place — the operator can complete setup in Settings.
  }
}
