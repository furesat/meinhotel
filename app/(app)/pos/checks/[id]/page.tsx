/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getPosStrings } from "@/lib/pos-i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { canSettlePosCheck, posCheckTotals, posLineGross } from "@/lib/pos/totals";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import {
  addPosItemManualAction,
  removePosItemAction,
  settlePosCheckAction,
  updatePosItemQuantityAction,
  voidPosCheckAction,
} from "@/server/actions/pos";
import { PosAddItemForm } from "@/components/pos/pos-add-item-form";

function guestName(g: any): string {
  if (!g) return "—";
  return (g.company_name || [g.first_name, g.last_name].filter(Boolean).join(" ") || "—").trim();
}

export default async function PosCheckPage({ params }: { params: Promise<{ id: string }> }) {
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

  const [productsRes, inHouseRes] = await Promise.all([
    (supabase.from("products") as any).select("id, code, name, unit_price_gross_cents, price_gross_cents, revenue_codes(tax_rates(rate_percent))").eq("hotel_id", hotel.id).eq("is_active", true).order("name"),
    supabase.from("reservations").select("id, rooms(number), guests(first_name,last_name,company_name)").eq("hotel_id", hotel.id).in("status", ["confirmed", "checked_in"]).order("check_in", { ascending: false }).limit(300),
  ]);
  const products = (productsRes.data ?? []) as any[];
  const inHouse = (inHouseRes.data ?? []) as any[];

  const items = ((check.pos_check_items ?? []) as any[]).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const totals = posCheckTotals(items);
  const money = (c: number) => formatMoneyCents(c, hotel.currency);
  const isOpen = check.status === "open";
  const linkedReservationId = check.reservations?.id ?? check.reservation_id ?? null;
  const productPrice = (p: any) => Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0);
  const openedAtStr = new Intl.DateTimeFormat(language, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: hotel.timezone,
  }).format(new Date(check.opened_at));

  return (
    <div className="space-y-4">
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

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-3 rounded-2xl border bg-white p-4">
          <h2 className="font-semibold">{s.items}</h2>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{s.noItems}</p>
          ) : (
            <div className="divide-y">
              {items.map((it) => {
                const qty = Number(it.quantity);
                return (
                  <div key={it.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{it.description}</p>
                      <p className="text-xs text-muted-foreground">{money(it.unit_price_gross_cents)} / {s.quantity.toLowerCase()}{Number(it.tax_rate_percent) > 0 ? ` · ${s.tax} ${Number(it.tax_rate_percent)}%` : ""}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isOpen ? (
                        <div className="flex items-center gap-1">
                          <form action={updatePosItemQuantityAction}>
                            <input type="hidden" name="check_id" value={check.id} />
                            <input type="hidden" name="item_id" value={it.id} />
                            <input type="hidden" name="quantity" value={Math.max(0, qty - 1)} />
                            <Button type="submit" size="sm" variant="ghost" disabled={qty <= 1} className="h-8 w-8 px-0">−</Button>
                          </form>
                          <span className="w-6 text-center tabular-nums">{qty}</span>
                          <form action={updatePosItemQuantityAction}>
                            <input type="hidden" name="check_id" value={check.id} />
                            <input type="hidden" name="item_id" value={it.id} />
                            <input type="hidden" name="quantity" value={qty + 1} />
                            <Button type="submit" size="sm" variant="ghost" className="h-8 w-8 px-0">+</Button>
                          </form>
                        </div>
                      ) : (
                        <span className="tabular-nums text-muted-foreground">{qty} ×</span>
                      )}
                      <span className="w-20 text-right font-semibold tabular-nums">{money(posLineGross(it))}</span>
                      {isOpen ? (
                        <form action={removePosItemAction}>
                          <input type="hidden" name="check_id" value={check.id} />
                          <input type="hidden" name="item_id" value={it.id} />
                          <Button type="submit" size="sm" variant="ghost">✕</Button>
                        </form>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="grid gap-1 border-t pt-3 text-sm">
            <Row label={s.net} value={money(totals.netCents)} />
            <Row label={s.tax} value={money(totals.taxCents)} />
            <Row label={s.total} value={money(totals.grossCents)} strong />
          </div>
        </div>

        <div className="space-y-3">
          {isOpen ? (
            <>
              <div className="space-y-2 rounded-2xl border bg-white p-4">
                <h2 className="font-semibold">{s.addItem}</h2>
                {products.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{s.selectProduct}</p>
                ) : (
                  <PosAddItemForm
                    checkId={check.id}
                    products={products.map((p) => ({ id: p.id, code: p.code, name: p.name, price_gross_cents: productPrice(p) }))}
                    currency={hotel.currency}
                    searchPlaceholder={s.selectProduct}
                    emptyLabel={s.selectProduct}
                    changeProductLabel="✕"
                    addLabel={s.add}
                  />
                )}
                <details className="group text-sm">
                  <summary className="flex w-fit cursor-pointer items-center gap-1 rounded-lg px-2 py-1.5 font-medium text-blue-700 hover:bg-blue-50">
                    <span className="text-base leading-none group-open:hidden">+</span>
                    {s.manualItem}
                  </summary>
                  <form action={addPosItemManualAction} className="mt-2 grid gap-2">
                    <input type="hidden" name="check_id" value={check.id} />
                    <input name="description" required placeholder={s.description} aria-label={s.description} className="h-10 rounded-xl border px-3 text-sm" />
                    <div className="grid grid-cols-3 gap-2">
                      <input name="quantity" type="number" step="0.01" min="0.01" defaultValue="1" aria-label={s.quantity} className="h-10 rounded-xl border px-3 text-sm" />
                      <input name="unit_price" placeholder={s.unitPrice} aria-label={s.unitPrice} className="h-10 rounded-xl border px-3 text-sm" />
                      <input name="tax_rate_percent" type="number" step="0.01" defaultValue="0" aria-label={s.taxRate} className="h-10 rounded-xl border px-3 text-sm" />
                    </div>
                    <Button type="submit" size="sm" variant="secondary" className="w-fit">{s.add}</Button>
                  </form>
                </details>
              </div>

              <div className="space-y-2 rounded-2xl border bg-white p-4">
                <h2 className="font-semibold">{s.settle}</h2>
                <form action={settlePosCheckAction} className="grid gap-2">
                  <input type="hidden" name="check_id" value={check.id} />
                  <input type="hidden" name="method" value="room" />
                  <select name="reservation_id" defaultValue={linkedReservationId ?? ""} className="h-10 rounded-xl border bg-white px-3 text-sm">
                    <option value="">{s.noRoom}</option>
                    {inHouse.map((r) => (
                      <option key={r.id} value={r.id}>{(r.rooms?.number ? `${r.rooms.number} · ` : "")}{guestName(r.guests)}</option>
                    ))}
                  </select>
                  <Button type="submit" size="sm" disabled={!canSettlePosCheck(check.status, totals.itemCount)}>{s.settleRoom}</Button>
                  {!linkedReservationId ? <p className="text-xs text-muted-foreground">{s.needRoomForSettle}</p> : null}
                </form>
                <div className="grid grid-cols-2 gap-2">
                  <form action={settlePosCheckAction}>
                    <input type="hidden" name="check_id" value={check.id} />
                    <input type="hidden" name="method" value="cash" />
                    <Button type="submit" size="sm" variant="secondary" className="w-full" disabled={!canSettlePosCheck(check.status, totals.itemCount)}>{s.settleCash}</Button>
                  </form>
                  <form action={settlePosCheckAction}>
                    <input type="hidden" name="check_id" value={check.id} />
                    <input type="hidden" name="method" value="card" />
                    <Button type="submit" size="sm" variant="secondary" className="w-full" disabled={!canSettlePosCheck(check.status, totals.itemCount)}>{s.settleCard}</Button>
                  </form>
                </div>
                <form action={voidPosCheckAction}>
                  <input type="hidden" name="check_id" value={check.id} />
                  <ConfirmSubmit variant="ghost" message={s.confirmVoid}>{s.voidCheck}</ConfirmSubmit>
                </form>
              </div>
            </>
          ) : (
            <div className="rounded-2xl border bg-slate-50 p-4 text-sm text-muted-foreground">
              {s.statuses[check.status as "open" | "settled" | "void"]}
              {check.settlement_method ? ` · ${s.settledMethods[check.settlement_method as "room" | "cash" | "card"]}` : ""}
            </div>
          )}
        </div>
      </div>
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
