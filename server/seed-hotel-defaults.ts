/* eslint-disable @typescript-eslint/no-explicit-any */
import type { createClient } from "@/lib/supabase/server";
import { defaultNameAliases, defaultsLanguage, localizeDefaults } from "@/lib/defaults/localize";
import { getCountryDefaults } from "@/lib/defaults/master-data";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Seed a hotel with the editable default master data of its country pack
 * (taxes, departments, revenue codes, products, POS, board/rate types, room
 * types, age bands, rate plans) so the property is operational immediately.
 *
 * Idempotent per row: for each table only the rows whose code/name is missing
 * are inserted, so it works both for a freshly created hotel and as a backfill
 * for an existing hotel that predates newer default sets. Existing rows are
 * never modified. Best-effort: never throws, so hotel creation succeeds even
 * if a table is not migrated yet.
 */
export async function seedHotelDefaults(
  supabase: SupabaseClient,
  hotelId: string,
  currency: string,
  country?: string | null,
): Promise<void> {
  const db = supabase as any;
  const defaults = localizeDefaults(getCountryDefaults(country), defaultsLanguage(country));

  // Insert the rows whose `keyCol` value is not present yet; return all rows
  // (existing + inserted) so id maps can be built for cross-table links.
  const syncByKey = async (table: string, keyCol: string, rows: any[]): Promise<any[]> => {
    const { data: existing, error: selectError } = await db.from(table).select("*").eq("hotel_id", hotelId);
    if (selectError) throw selectError;
    const have = new Set(((existing ?? []) as any[]).map((r) => r[keyCol]));
    // Name-keyed rows also count as present under their other-language spelling.
    const spellings = (value: string) => (keyCol === "name" ? defaultNameAliases(value) : [value]);
    const missing = rows.filter((r) => !spellings(r[keyCol]).some((value) => have.has(value)));
    if (missing.length === 0) return (existing ?? []) as any[];
    const { data: inserted, error: insertError } = await db
      .from(table)
      .insert(missing.map((r) => ({ ...r, hotel_id: hotelId })))
      .select();
    if (insertError) throw insertError;
    return [...((existing ?? []) as any[]), ...((inserted ?? []) as any[])];
  };
  // Per-table failures (e.g. schema not migrated yet) must not abort the rest.
  const trySync = (table: string, keyCol: string, rows: any[]) => syncByKey(table, keyCol, rows).catch(() => [] as any[]);

  try {
    // Independent definitions first.
    await trySync("board_types", "code", defaults.boardTypes.map((b) => ({ code: b.code, name: b.name })));

    // Only one default rate type / currency may exist: when the hotel already
    // has a default, backfilled rows are inserted as non-default.
    const { data: existingRateTypes } = await db.from("rate_types").select("id").eq("hotel_id", hotelId).eq("is_default", true).limit(1);
    const hasDefaultRateType = Boolean(existingRateTypes && existingRateTypes.length > 0);
    await trySync(
      "rate_types",
      "code",
      defaults.rateTypes.map((r) => ({ code: r.code, name: r.name, currency, is_default: hasDefaultRateType ? false : r.is_default })),
    );

    // Guarantee the hotel's primary currency is present and the single default.
    const currencyRows = defaults.currencies.some((c) => c.code === currency)
      ? defaults.currencies
      : [{ code: currency, symbol: "", decimals: 2, exchange_rate: 1, auto_update: true }, ...defaults.currencies];
    const { data: existingDefaultCurrency } = await db.from("currencies").select("id").eq("hotel_id", hotelId).eq("is_default", true).limit(1);
    const hasDefaultCurrency = Boolean(existingDefaultCurrency && existingDefaultCurrency.length > 0);
    await trySync(
      "currencies",
      "code",
      currencyRows.map((c) => ({ code: c.code, symbol: c.symbol, decimals: c.decimals, exchange_rate: c.exchange_rate, auto_update: c.auto_update, is_default: hasDefaultCurrency ? false : c.code === currency })),
    );

    await trySync(
      "payment_methods",
      "code",
      defaults.paymentMethods.map((m, i) => ({ code: m.code, name: m.name, kind: m.kind, is_active: true, sort_order: i })),
    );

    // Room type capacity skeleton + guest age bands + rate plans. Rate plan
    // meal_plan codes reference board type codes so meal posting stays linked.
    await trySync(
      "room_types",
      "code",
      defaults.roomTypes.map((rt) => ({
        code: rt.code,
        name: rt.name,
        standard_occupancy: rt.standard_occupancy,
        max_adults: rt.max_adults,
        max_children: rt.max_children,
        max_total: rt.max_total,
        max_infants: rt.max_infants,
        allows_extra_bed: rt.allows_extra_bed,
        extra_bed_price_cents: 0,
        active: true,
      })),
    );
    await trySync(
      "age_bands",
      "name",
      defaults.ageBands.map((b) => ({
        name: b.name,
        min_age: b.min_age,
        max_age: b.max_age,
        guest_type: b.guest_type,
        counts_as_occupant: b.counts_as_occupant,
        counts_as_adult: b.counts_as_adult,
        sort_order: b.sort_order,
      })),
    );
    await trySync(
      "rate_plans",
      "code",
      defaults.ratePlans.map((p) => ({
        code: p.code,
        name: p.name,
        meal_plan: p.meal_plan,
        pricing_model: p.pricing_model,
        is_refundable: p.is_refundable,
        active: true,
      })),
    );

    // Taxes → map by name (tax_rates has no code column).
    const taxRows = await syncByKey(
      "tax_rates",
      "name",
      defaults.taxes.map((t) => ({ name: t.name, rate_percent: t.rate_percent, kind: t.kind, is_active: true })),
    );
    const taxIdByKey = new Map<string, string>();
    for (const t of defaults.taxes) {
      const row = taxRows.find((r) => r.name === t.name);
      if (row) taxIdByKey.set(t.key, row.id);
    }

    // Departments → map by code.
    const deptRows = await syncByKey(
      "departments",
      "code",
      defaults.departments.map((d) => ({ code: d.code, name: d.name, type: d.type, is_active: true })),
    );
    const deptIdByCode = new Map<string, string>();
    for (const row of deptRows) deptIdByCode.set(row.code, row.id);

    // Revenue codes → link department + tax; map by code.
    const revRows = await syncByKey(
      "revenue_codes",
      "code",
      defaults.revenueCodes.map((rc) => ({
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
    await trySync(
      "products",
      "code",
      defaults.products.map((p) => ({
        code: p.code,
        name: p.name,
        category: p.category ?? null,
        department_id: deptIdByCode.get(p.departmentCode) ?? null,
        revenue_code_id: revIdByCode.get(p.revenueCode) ?? null,
        tax_rate_id: taxIdByKey.get(p.taxKey) ?? null,
        kind: p.kind,
        price_gross_cents: p.price_gross_cents,
        unit_price_gross_cents: p.price_gross_cents,
        is_active: true,
      })),
    );

    // POS outlets → link default department + revenue code.
    const outletRows = await trySync(
      "pos_outlets",
      "code",
      defaults.posOutlets.map((o) => ({
        code: o.code,
        name: o.name,
        default_department_id: deptIdByCode.get(o.departmentCode) ?? null,
        default_revenue_code_id: revIdByCode.get(o.revenueCode) ?? null,
        active: true,
      })),
    );

    // POS tables → attached to the Bar outlet when present (they form the bar
    // floor plan); only seeded when the hotel has none yet (table names are
    // free-form, not stable codes).
    const firstOutletId = outletRows.find((o) => o.code === "BAR")?.id ?? outletRows[0]?.id ?? null;
    try {
      const { data: existingTables } = await db.from("pos_tables").select("id").eq("hotel_id", hotelId).limit(1);
      if (!existingTables || existingTables.length === 0) {
        await db
          .from("pos_tables")
          .insert(defaults.posTables.map((t, i) => ({ hotel_id: hotelId, outlet_id: firstOutletId, name: t.name, capacity: t.capacity, active: true, sort_order: i })));
      }
    } catch {
      // pos_tables not migrated yet — skip.
    }

    // Reservation classification & rules → so market/segment/source dropdowns
    // and the reason/cancellation lists come up populated. trySync is
    // best-effort: skipped when the tables are not migrated yet.
    await trySync("markets", "code", defaults.markets.map((m) => ({ code: m.code, name: m.name, is_active: true })));
    const segGroupRows = await trySync("segment_groups", "name", defaults.segmentGroups.map((g) => ({ name: g.name, is_active: true })));
    const segGroupIdByName = new Map<string, string>();
    for (const row of segGroupRows) segGroupIdByName.set(row.name, row.id);
    await trySync("segments", "code", defaults.segments.map((s) => ({ code: s.code, name: s.name, segment_group_id: defaultNameAliases(s.groupName).map((name) => segGroupIdByName.get(name)).find(Boolean) ?? null, is_active: true })));
    await trySync("source_codes", "code", defaults.sourceCodes.map((s) => ({ code: s.code, name: s.name, category: s.category, is_active: true })));
    await trySync("reasons", "code", defaults.reasons.map((r) => ({ code: r.code, name: r.name, reason_type: r.reason_type, is_active: true })));
    await trySync("cancellation_rules", "code", defaults.cancellationRules.map((c) => ({ code: c.code, name: c.name, days_before_arrival: c.days_before_arrival, penalty_type: c.penalty_type, penalty_value: c.penalty_value, option_days: c.option_days, is_active: true })));
  } catch {
    // Seeding is best-effort; the hotel is already created. Leave partial data
    // in place — the operator can complete setup in Settings.
  }
}
