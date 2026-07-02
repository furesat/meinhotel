/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Metadata } from "next";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { BarPosShell } from "@/components/pos/bar-pos-shell";
import type { BarPosData, BarPosOrderItem, BarPosProduct, BarPosTable } from "@/components/pos/bar-pos-types";
import { getAppLanguage } from "@/lib/i18n";
import { posCheckTotals, posLineGross } from "@/lib/pos/totals";

export const metadata: Metadata = {
  title: "Aurora Hotel Bar POS",
  robots: { index: false, follow: false },
};

function guestName(g: any): string {
  if (!g) return "Walk-in";
  return (g.company_name || [g.first_name, g.last_name].filter(Boolean).join(" ") || "Walk-in").trim();
}

function categoryFor(name?: string | null, category?: string | null) {
  const text = `${category ?? ""} ${name ?? ""}`.toLocaleLowerCase("tr");
  if (text.includes("şarap") || text.includes("wine")) return "Şarap";
  if (text.includes("bira") || text.includes("beer")) return "Bira";
  if (text.includes("kahve") || text.includes("coffee")) return "Kahve";
  if (text.includes("tatlı") || text.includes("dessert") || text.includes("cake")) return "Tatlı";
  if (text.includes("su") || text.includes("soft")) return "Soft Drink";
  if (text.includes("premium")) return "Premium";
  if (text.includes("sandwich") || text.includes("kuruyemiş")) return "Atıştırmalık";
  return "Kokteyller";
}

function iconFor(category: string, name: string) {
  const text = name.toLocaleLowerCase("tr");
  if (text.includes("martini")) return "🍸";
  if (text.includes("spritz")) return "🍷";
  if (text.includes("şarap")) return "🍷";
  if (text.includes("bira")) return "🍺";
  if (text.includes("kahve")) return "☕";
  if (text.includes("su")) return "🍾";
  if (text.includes("sandwich")) return "🥪";
  if (text.includes("cake") || text.includes("tatlı")) return "🍰";
  if (category === "Premium") return "🥃";
  return "🍹";
}

export default async function PosPage() {
  const language = await getAppLanguage();
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const supabase = await createClient();

  const [productsRes, checksRes, tablesRes, reservationsRes, outletsRes] = await Promise.all([
    (supabase.from("products") as any)
      .select("id, code, name, category, unit_price_gross_cents, price_gross_cents, revenue_codes(tax_rates(rate_percent))")
      .eq("hotel_id", hotel.id)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    (supabase.from("pos_checks" as never) as any)
      .select("id, table_label, status, opened_at, pos_check_items(id, product_id, description, quantity, unit_price_gross_cents, line_gross_cents, tax_rate_percent)")
      .eq("hotel_id", hotel.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false }),
    (supabase.from("pos_tables" as never) as any)
      .select("id, name, capacity, sort_order, active")
      .eq("hotel_id", hotel.id)
      .eq("active", true)
      .order("sort_order")
      .order("name"),
    supabase
      .from("reservations")
      .select("id, status, check_in, check_out, rooms(number), guests(first_name,last_name,company_name)")
      .eq("hotel_id", hotel.id)
      .in("status", ["confirmed", "checked_in"])
      .order("check_in", { ascending: false })
      .limit(8),
    (supabase.from("pos_outlets" as never) as any)
      .select("id")
      .eq("hotel_id", hotel.id)
      .eq("active", true)
      .order("sort_order")
      .limit(1),
  ]);

  const dbProducts = ((productsRes.data ?? []) as any[]).map((p): BarPosProduct => {
    const category = categoryFor(p.name, p.category);
    const name = p.name ?? "Ürün";
    return {
      id: p.id,
      code: p.code ?? null,
      name,
      category,
      priceCents: Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0),
      taxRate: Number(p.revenue_codes?.tax_rates?.rate_percent ?? 10),
      icon: iconFor(category, name),
      description: "PMS ürün kataloğundan gelen bar ürünü. Reçete, alerjen ve görsel detayları backend menü modülünde zenginleştirilecek.",
      stock: "PMS kataloğu",
    };
  });
  const products = dbProducts;
  const checks = (checksRes.data ?? []) as any[];
  const firstCheck = checks[0];
  const orderItems: BarPosOrderItem[] = (firstCheck?.pos_check_items?.length ? firstCheck.pos_check_items : []).map((item: any) => {
    const name = item.description ?? "Açık Sipariş Ürünü";
    const quantity = Number(item.quantity ?? 1);
    const priceCents = Number(item.unit_price_gross_cents ?? 0);
    const lineGrossCents = posLineGross({
      quantity,
      unit_price_gross_cents: priceCents,
      line_gross_cents: item.line_gross_cents,
      tax_rate_percent: item.tax_rate_percent,
    });
    return {
      id: item.id,
      productId: item.product_id ?? null,
      name,
      note: "PMS açık adisyon",
      quantity,
      priceCents,
      lineGrossCents,
      taxRate: Number(item.tax_rate_percent ?? 0),
      icon: iconFor("Kokteyller", name),
    };
  });

  const tableCheckTotals = new Map<string, number>();
  for (const check of checks) {
    const label = String(check.table_label ?? "").trim().toLocaleLowerCase("tr");
    if (!label) continue;
    tableCheckTotals.set(label, (tableCheckTotals.get(label) ?? 0) + posCheckTotals(check.pos_check_items ?? []).grossCents);
  }

  const coords = [[18, 30], [32, 28], [48, 28], [66, 43], [38, 58], [56, 58], [26, 76], [50, 48], [76, 30], [80, 58], [64, 76], [18, 56]];
  const tables = ((tablesRes.data ?? []) as any[]).map((table, index): BarPosTable => {
    const row = Math.floor(index / coords.length);
    const [baseX, baseY] = coords[index % coords.length];
    const x = Math.min(90, baseX + row * 4);
    const y = Math.min(88, baseY + row * 5);
    const totalCents = tableCheckTotals.get(String(table.name ?? "").trim().toLocaleLowerCase("tr")) ?? 0;
    return {
      id: table.id,
      name: table.name ?? `Masa ${index + 1}`,
      area: index > 8 ? "Teras" : index > 6 ? "VIP Lounge" : index < 2 ? "Bar" : "Salon",
      status: totalCents > 0 ? "Dolu" : "Boş",
      capacity: Number(table.capacity ?? 4),
      x,
      y,
      totalCents,
    };
  });

  const data: BarPosData = {
    hotelName: hotel.name ?? "Aurora Hotel",
    staffName: user.email?.split("@")[0] ?? "POS",
    currency: hotel.currency ?? "EUR",
    timezone: hotel.timezone ?? "Europe/Vienna",
    language,
    products,
    orderItems,
    tables,
    rooms: ((reservationsRes.data ?? []) as any[]).map((r) => ({
      id: r.id,
      label: r.rooms?.number ? `Oda ${r.rooms.number}` : "Oda to verify",
      guest: guestName(r.guests),
      status: r.status === "checked_in" ? "Konaklıyor" : "Giriş bekliyor",
      checkIn: r.check_in ?? "",
      checkOut: r.check_out ?? "",
    })),
    summary: {
      todaySalesCents: checks.reduce((sum, check) => sum + posCheckTotals(check.pos_check_items ?? []).grossCents, 0),
      openChecks: checks.length,
      averageCheckCents: checks.length ? Math.round(checks.reduce((sum, check) => sum + posCheckTotals(check.pos_check_items ?? []).grossCents, 0) / checks.length) : 0,
      totalChecks: checks.length,
    },
    firstOpenCheckId: firstCheck?.id ?? null,
    firstOutletId: ((outletsRes.data ?? []) as any[])[0]?.id ?? null,
  };

  return <BarPosShell data={data} />;
}
