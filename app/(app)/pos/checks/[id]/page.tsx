/* eslint-disable @typescript-eslint/no-explicit-any */
import { ActionFeedback, type FeedbackParams } from "@/components/system/action-feedback";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getPosStrings } from "@/lib/pos-i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { posCheckTotals, posLineGross } from "@/lib/pos/totals";
import { PosCheckPanel } from "@/components/pos/pos-check-panel";
import type { PosQuickItem } from "@/server/actions/pos";

function guestName(g: any): string {
  if (!g) return "—";
  return (g.company_name || [g.first_name, g.last_name].filter(Boolean).join(" ") || "—").trim();
}

export default async function PosCheckPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<FeedbackParams> }) {
  const { id } = await params;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const language = await getAppLanguage();
  const s = getPosStrings(language);
  const supabase = await createClient();

  const { data: check } = await (supabase.from("pos_checks" as never) as any)
    .select("*, pos_outlets(name), reservations(id, rooms(number), guests(first_name,last_name,company_name)), pos_check_items(*)")
    .eq("id", id)
    .eq("hotel_id", hotel.id)
    .maybeSingle();
  if (!check) notFound();

  const isOpen = check.status === "open";
  const items = ((check.pos_check_items ?? []) as any[]).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const money = (c: number) => formatMoneyCents(c, hotel.currency);
  const linkedReservationId = check.reservations?.id ?? check.reservation_id ?? null;
  const openedAtStr = new Intl.DateTimeFormat(language, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: hotel.timezone,
  }).format(new Date(check.opened_at));

  let panelProducts: { id: string; code: string | null; name: string | null; price_gross_cents: number; tax_rate_percent: number }[] = [];
  let rooms: { id: string; label: string }[] = [];
  if (isOpen) {
    const [productsRes, inHouseRes] = await Promise.all([
      (supabase.from("products") as any)
        .select("id, code, name, unit_price_gross_cents, price_gross_cents, revenue_codes(tax_rates(rate_percent))")
        .eq("hotel_id", hotel.id)
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("reservations")
        .select("id, rooms(number), guests(first_name,last_name,company_name)")
        .eq("hotel_id", hotel.id)
        .in("status", ["confirmed", "checked_in"])
        .order("check_in", { ascending: false })
        .limit(300),
    ]);
    panelProducts = ((productsRes.data ?? []) as any[]).map((p) => ({
      id: p.id,
      code: p.code ?? null,
      name: p.name ?? null,
      price_gross_cents: Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0),
      tax_rate_percent: Number(p.revenue_codes?.tax_rates?.rate_percent ?? 0),
    }));
    rooms = ((inHouseRes.data ?? []) as any[]).map((r) => ({
      id: r.id,
      label: `${r.rooms?.number ? `${r.rooms.number} · ` : ""}${guestName(r.guests)}`,
    }));
  }

  return (
    <div className="space-y-4">
      <ActionFeedback params={await searchParams} />
      <div className="flex items-center justify-between">
        <Link href="/pos" className="text-sm text-blue-700 hover:underline">← {s.back}</Link>
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${check.status === "open" ? "bg-emerald-100 text-emerald-800" : check.status === "settled" ? "bg-slate-200 text-slate-700" : "bg-red-100 text-red-700"}`}>
          {s.statuses[check.status as "open" | "settled" | "void"]}
          {check.settlement_method ? ` · ${s.settledMethods[check.settlement_method as "room" | "cash" | "card"]}` : ""}
        </span>
      </div>

      <header className="rounded-2xl border bg-card p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{s.check}</p>
        <h1 className="text-2xl font-semibold">{check.pos_outlets?.name ?? "—"}{check.table_label ? ` · ${check.table_label}` : ""}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {check.reservations ? `${check.reservations.rooms?.number ?? ""} ${guestName(check.reservations.guests)}` : s.walkIn} · {s.openedAt} {openedAtStr}
        </p>
      </header>

      {isOpen ? (
        <PosCheckPanel
          checkId={check.id}
          currency={hotel.currency}
          initialItems={items as PosQuickItem[]}
          products={panelProducts}
          rooms={rooms}
          linkedReservationId={linkedReservationId}
          strings={s}
        />
      ) : (
        <ClosedCheck items={items} money={money} s={s} statusLabel={`${s.statuses[check.status as "open" | "settled" | "void"]}${check.settlement_method ? ` · ${s.settledMethods[check.settlement_method as "room" | "cash" | "card"]}` : ""}`} />
      )}
    </div>
  );
}

function ClosedCheck({ items, money, s, statusLabel }: { items: any[]; money: (c: number) => string; s: ReturnType<typeof getPosStrings>; statusLabel: string }) {
  const totals = posCheckTotals(items);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-3 rounded-2xl border bg-white p-4">
        <h2 className="font-semibold">{s.items}</h2>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{s.noItems}</p>
        ) : (
          <div className="divide-y">
            {items.map((it) => (
              <div key={it.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{it.description}</p>
                  <p className="text-xs text-muted-foreground">{money(it.unit_price_gross_cents)} / {s.quantity.toLowerCase()}{Number(it.tax_rate_percent) > 0 ? ` · ${s.tax} ${Number(it.tax_rate_percent)}%` : ""}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-muted-foreground">{Number(it.quantity)} ×</span>
                  <span className="w-20 text-right font-semibold tabular-nums">{money(posLineGross(it))}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="grid gap-1 border-t pt-3 text-sm">
          <Row label={s.net} value={money(totals.netCents)} />
          <Row label={s.tax} value={money(totals.taxCents)} />
          <Row label={s.total} value={money(totals.grossCents)} strong />
        </div>
      </div>
      <div className="h-fit rounded-2xl border bg-slate-50 p-4 text-sm text-muted-foreground">{statusLabel}</div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between ${strong ? "text-base font-semibold" : "text-muted-foreground"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
