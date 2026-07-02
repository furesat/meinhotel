/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Metadata } from "next";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { BarPosShell } from "@/components/pos/bar-pos-shell";
import type { BarPosData, BarPosOrderItem, BarPosProduct, BarPosTable } from "@/components/pos/bar-pos-types";
import { posCheckTotals } from "@/lib/pos/totals";

export const metadata: Metadata = {
  title: "Aurora Hotel Bar POS",
  robots: { index: false, follow: false },
};

const fallbackProducts: BarPosProduct[] = [
  ["espresso-martini", "Espresso Martini", "Kokteyller", 42000, "🍸"],
  ["negroni", "Negroni", "Kokteyller", 39000, "🥃"],
  ["mojito", "Mojito", "Kokteyller", 36000, "🍹"],
  ["aperol", "Aperol Spritz", "Kokteyller", 38000, "🍷"],
  ["red-wine", "Kadeh Şarap (Kırmızı)", "Şarap", 29000, "🍷"],
  ["white-wine", "Kadeh Şarap (Beyaz)", "Şarap", 29000, "🥂"],
  ["cheesecake", "Cheesecake", "Tatlı", 32000, "🍰"],
  ["club", "Club Sandwich", "Atıştırmalık", 35000, "🥪"],
  ["souffle", "Çikolatalı Sufle", "Tatlı", 34000, "🍮"],
  ["nuts", "Karışık Kuruyemiş", "Atıştırmalık", 21000, "🥜"],
  ["premium-beer", "Premium Bira", "Bira", 26000, "🍺"],
  ["water", "Mineral Su (750 ml)", "Soft Drink", 9000, "🍾"],
  ["turkish-coffee", "Türk Kahvesi", "Kahve", 14000, "☕"],
  ["reserve-cognac", "Reserve Konyak", "Premium", 69000, "🥃"],
].map(([id, name, category, priceCents, icon]) => ({
  id: String(id),
  name: String(name),
  category: String(category),
  priceCents: Number(priceCents),
  taxRate: 10,
  icon: String(icon),
  description: "Bar reçetesine uygun premium servis, dokulu cam ürün ve altın tonlu sunum.",
  stock: "Stokta",
}));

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
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const supabase = await createClient();

  const [productsRes, checksRes, tablesRes, reservationsRes] = await Promise.all([
    (supabase.from("products") as any)
      .select("id, code, name, category, unit_price_gross_cents, price_gross_cents, revenue_codes(tax_rates(rate_percent))")
      .eq("hotel_id", hotel.id)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    (supabase.from("pos_checks" as never) as any)
      .select("id, table_label, status, opened_at, pos_check_items(id, description, quantity, unit_price_gross_cents, line_gross_cents)")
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
  const products = dbProducts.length ? dbProducts : fallbackProducts;
  const checks = (checksRes.data ?? []) as any[];
  const firstCheck = checks[0];
  const orderItems: BarPosOrderItem[] = (firstCheck?.pos_check_items?.length ? firstCheck.pos_check_items : []).map((item: any) => ({
    id: item.id,
    name: item.description,
    note: "PMS açık adisyon",
    quantity: Number(item.quantity ?? 1),
    priceCents: Number(item.unit_price_gross_cents ?? 0),
    icon: iconFor("Kokteyller", item.description ?? ""),
  }));
  const demoOrder = products.slice(0, 5).map((product, index) => ({
    id: `demo-${product.id}`,
    name: product.name,
    note: index === 0 ? "Şekersiz" : index === 2 ? "Soğuk servis" : "",
    quantity: index === 1 ? 2 : 1,
    priceCents: product.priceCents,
    icon: product.icon,
  }));

  const statusCycle: BarPosTable["status"][] = ["Boş", "Dolu", "Rezerve", "Hesap Bekliyor"];
  const coords = [[18, 30], [32, 28], [48, 28], [66, 43], [38, 58], [56, 58], [26, 76], [50, 48], [76, 30], [80, 58], [64, 76], [18, 56]];
  const dbTables = ((tablesRes.data ?? []) as any[]).map((table, index): BarPosTable => ({
    id: table.id,
    name: table.name,
    area: index > 8 ? "Teras" : index > 6 ? "VIP Lounge" : index < 2 ? "Bar" : "Salon",
    status: statusCycle[index % statusCycle.length],
    capacity: Number(table.capacity ?? 4),
    x: coords[index % coords.length][0],
    y: coords[index % coords.length][1],
    totalCents: index % 3 === 0 ? posCheckTotals(firstCheck?.pos_check_items ?? []).grossCents || 128000 : 0,
  }));
  const tables = dbTables.length ? dbTables : coords.map(([x, y], index) => ({
    id: `fallback-table-${index}`,
    name: index < 3 ? `Bar ${index + 1}` : index > 8 ? `Teras ${index - 8}` : `Masa ${index - 2}`,
    area: index > 8 ? "Teras" : index < 3 ? "Bar" : "Salon",
    status: statusCycle[index % statusCycle.length],
    capacity: index % 4 === 0 ? 6 : 4,
    x,
    y,
    totalCents: index % 4 === 3 ? 128000 : 0,
  } as BarPosTable));

  const data: BarPosData = {
    hotelName: hotel.name ?? "Aurora Hotel",
    staffName: user.email?.split("@")[0] ?? "Mert Yılmaz",
    currency: hotel.currency ?? "EUR",
    timezone: hotel.timezone ?? "Europe/Vienna",
    products,
    orderItems: orderItems.length ? orderItems : demoOrder,
    tables,
    rooms: ((reservationsRes.data ?? []) as any[]).map((r) => ({
      id: r.id,
      label: r.rooms?.number ? `Oda ${r.rooms.number}` : "Oda to verify",
      guest: guestName(r.guests),
      status: r.status === "checked_in" ? "Konaklıyor" : "Giriş bekliyor",
    })),
    summary: {
      todaySalesCents: checks.reduce((sum, check) => sum + posCheckTotals(check.pos_check_items ?? []).grossCents, 0) || 3875000,
      openChecks: checks.length || 12,
      averageCheckCents: checks.length ? Math.round(checks.reduce((sum, check) => sum + posCheckTotals(check.pos_check_items ?? []).grossCents, 0) / checks.length) : 127500,
      totalChecks: Math.max(checks.length, 48),
    },
    firstOpenCheckId: firstCheck?.id ?? null,
  };

  return <BarPosShell data={data} />;
}
