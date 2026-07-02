/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getPosStrings } from "@/lib/pos-i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { hotelToday } from "@/lib/front-office/metrics";
import { posCheckTotals } from "@/lib/pos/totals";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createPosOutletAction,
  deletePosOutletAction,
  openPosCheckAction,
  updatePosOutletAction,
} from "@/server/actions/pos";
import { createPosTableAction, deletePosTableAction, updatePosTableAction } from "@/server/actions/master-data";

function guestName(g: any): string {
  if (!g) return "—";
  return (g.company_name || [g.first_name, g.last_name].filter(Boolean).join(" ") || "—").trim();
}
function opt(rows: any[], label = (r: any) => [r.code, r.name].filter(Boolean).join(" · ")): [string, string][] {
  return [["", "—"], ...rows.map((r) => [r.id, label(r)] as [string, string])];
}

export default async function PosPage() {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const language = await getAppLanguage();
  const s = getPosStrings(language);
  const supabase = await createClient();
  const today = hotelToday(hotel.timezone);
  // settled_at is timestamptz; "today" must be resolved in the hotel timezone.
  // Fetch a safe UTC window (±1 day) and filter precisely by the hotel-local date.
  const noonUtc = new Date(`${today}T12:00:00Z`).getTime();
  const settledFrom = new Date(noonUtc - 86400000).toISOString();
  const settledTo = new Date(noonUtc + 86400000).toISOString();
  const localDate = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: hotel.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

  const [outletsRes, departmentsRes, revenueCodesRes, openRes, settledRes, reservationsRes] = await Promise.all([
    (supabase.from("pos_outlets" as never) as any).select("*, departments(name), revenue_codes(code,name)").eq("hotel_id", hotel.id).order("code"),
    (supabase.from("departments" as never) as any).select("id, code, name").eq("hotel_id", hotel.id).order("code"),
    (supabase.from("revenue_codes" as never) as any).select("id, code, name").eq("hotel_id", hotel.id).order("code"),
    (supabase.from("pos_checks" as never) as any).select("*, pos_outlets(name), reservations(rooms(number), guests(first_name,last_name,company_name)), pos_check_items(quantity, unit_price_gross_cents, tax_rate_percent, line_gross_cents)").eq("hotel_id", hotel.id).eq("status", "open").order("opened_at", { ascending: false }),
    (supabase.from("pos_checks" as never) as any).select("settlement_method, settled_at, pos_check_items(line_gross_cents, unit_price_gross_cents, quantity, tax_rate_percent)").eq("hotel_id", hotel.id).eq("status", "settled").gte("settled_at", settledFrom).lte("settled_at", settledTo),
    supabase.from("reservations").select("id, status, rooms(number), guests(first_name,last_name,company_name)").eq("hotel_id", hotel.id).in("status", ["confirmed", "checked_in"]).order("check_in", { ascending: false }).limit(300),
  ]);
  const { data: tablesData } = await (supabase.from("pos_tables" as never) as any).select("*, pos_outlets(name)").eq("hotel_id", hotel.id).order("sort_order").order("name");

  const outlets = (outletsRes.data ?? []) as any[];
  const departments = (departmentsRes.data ?? []) as any[];
  const revenueCodes = (revenueCodesRes.data ?? []) as any[];
  const openChecks = (openRes.data ?? []) as any[];
  const inHouse = (reservationsRes.data ?? []) as any[];
  const tables = (tablesData ?? []) as any[];

  const settled = ((settledRes.data ?? []) as any[]).filter((c) => c.settled_at && localDate(c.settled_at) === today);
  const byMethod = new Map<string, number>();
  let todayTotal = 0;
  for (const c of settled) {
    const total = posCheckTotals(c.pos_check_items ?? []).grossCents;
    byMethod.set(c.settlement_method, (byMethod.get(c.settlement_method) ?? 0) + total);
    todayTotal += total;
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border bg-card p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{s.eyebrow}</p>
          <h1 className="text-3xl font-semibold">{s.title}</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{s.subtitle}</p>
        </div>
        <Link
          href="/bar-pos"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-b from-[#e9c887] to-[#c99a4b] px-5 text-sm font-semibold text-[#241a09] shadow-sm transition hover:from-[#f0d49b] hover:to-[#d3a558]"
        >
          🍸 {s.openTerminal}
        </Link>
      </header>

      <section className="grid gap-3 sm:grid-cols-4">
        <Metric label={s.todaySales} value={formatMoneyCents(todayTotal, hotel.currency)} strong />
        {(["room", "cash", "card"] as const).map((m) => (
          <Metric key={m} label={s.settledMethods[m]} value={formatMoneyCents(byMethod.get(m) ?? 0, hotel.currency)} />
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>{s.openChecks}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {outlets.length === 0 ? (
              <p className="text-sm text-muted-foreground">{s.noOutlets}</p>
            ) : (
              <form action={openPosCheckAction} className="grid gap-2 rounded-xl border bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                <Field label={s.outlet}>
                  <select name="outlet_id" required className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
                    {outlets.filter((o) => o.active).map((o) => (
                      <option key={o.id} value={o.id}>{[o.code, o.name].filter(Boolean).join(" · ")}</option>
                    ))}
                  </select>
                </Field>
                <Field label={s.tableLabel}>
                  {tables.filter((tb) => tb.active).length > 0 ? (
                    <input name="table_label" list="pos-table-options" placeholder={s.tablePlaceholder} className="h-10 w-full rounded-xl border px-3 text-sm" />
                  ) : (
                    <input name="table_label" placeholder={s.tablePlaceholder} className="h-10 w-full rounded-xl border px-3 text-sm" />
                  )}
                  <datalist id="pos-table-options">
                    {tables.filter((tb) => tb.active).map((tb) => (
                      <option key={tb.id} value={tb.name} />
                    ))}
                  </datalist>
                </Field>
                <Field label={s.linkRoom}>
                  <select name="reservation_id" defaultValue="" className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
                    <option value="">{s.noRoom}</option>
                    {inHouse.map((r) => (
                      <option key={r.id} value={r.id}>{(r.rooms?.number ? `${r.rooms.number} · ` : "")}{guestName(r.guests)}</option>
                    ))}
                  </select>
                </Field>
                <SubmitButton>{s.open}</SubmitButton>
              </form>
            )}
            {openChecks.length === 0 ? (
              <p className="pt-2 text-sm text-muted-foreground">{s.noOpenChecks}</p>
            ) : (
              <div className="grid gap-2">
                {openChecks.map((c) => {
                  const totals = posCheckTotals(c.pos_check_items ?? []);
                  return (
                    <Link key={c.id} href={`/pos/checks/${c.id}`} className="flex items-center justify-between rounded-xl border p-3 text-sm hover:border-blue-300 hover:bg-blue-50">
                      <div>
                        <p className="font-semibold">{c.pos_outlets?.name ?? "—"}{c.table_label ? ` · ${c.table_label}` : ""}</p>
                        <p className="text-xs text-muted-foreground">
                          {c.reservations ? `${c.reservations.rooms?.number ?? ""} ${guestName(c.reservations.guests)}` : s.walkIn} · {totals.itemCount} {s.items}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums">{formatMoneyCents(totals.grossCents, hotel.currency)}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{s.outlets}</CardTitle>
            <CardDescription>{s.newOutlet}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <OutletForm action={createPosOutletAction} hotelId={hotel.id} departments={departments} revenueCodes={revenueCodes} s={s} submit={s.add} />
            {outlets.map((o) => (
              <div key={o.id} className="rounded-xl border p-3">
                <OutletForm action={updatePosOutletAction} hotelId={hotel.id} departments={departments} revenueCodes={revenueCodes} s={s} submit={s.save} row={o} />
                <form action={deletePosOutletAction} className="mt-2">
                  <input type="hidden" name="id" value={o.id} />
                  <ConfirmSubmit variant="secondary" message={`${s.remove}?`}>{s.remove}</ConfirmSubmit>
                </form>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{s.tables}</CardTitle>
          <CardDescription>{s.tablesHint}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form action={createPosTableAction} className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr_auto] sm:items-end">
            <input type="hidden" name="hotel_id" value={hotel.id} />
            <Field label={s.tableName}><input name="name" required className="h-10 w-full rounded-xl border px-3 text-sm" /></Field>
            <Field label={s.capacity}><input name="capacity" type="number" min="1" defaultValue="4" className="h-10 w-full rounded-xl border px-3 text-sm" /></Field>
            <Field label={s.outlet}>
              <select name="outlet_id" defaultValue="" className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
                <option value="">—</option>
                {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
            <Button type="submit">{s.add}</Button>
          </form>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {tables.map((tb) => (
              <div key={tb.id} className="rounded-xl border p-3">
                <form action={updatePosTableAction} className="grid gap-2">
                  <input type="hidden" name="id" value={tb.id} />
                  <input type="hidden" name="hotel_id" value={hotel.id} />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={s.tableName}><input name="name" defaultValue={tb.name} className="h-10 w-full rounded-xl border px-3 text-sm" /></Field>
                    <Field label={s.capacity}><input name="capacity" type="number" min="1" defaultValue={tb.capacity} className="h-10 w-full rounded-xl border px-3 text-sm" /></Field>
                  </div>
                  <Field label={s.outlet}>
                    <select name="outlet_id" defaultValue={tb.outlet_id ?? ""} className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
                      <option value="">—</option>
                      {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </Field>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={tb.active} />{s.active}</label>
                  <div className="flex gap-2">
                    <Button type="submit" size="sm">{s.save}</Button>
                  </div>
                </form>
                <form action={deletePosTableAction} className="mt-2">
                  <input type="hidden" name="id" value={tb.id} />
                  <input type="hidden" name="hotel_id" value={hotel.id} />
                  <ConfirmSubmit variant="secondary" message={`${s.remove}?`}>{s.remove}</ConfirmSubmit>
                </form>
              </div>
            ))}
            {tables.length === 0 ? <p className="text-sm text-muted-foreground">{s.noTables}</p> : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function OutletForm({ action, hotelId, departments, revenueCodes, s, submit, row }: any) {
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="hotel_id" value={hotelId} />
      {row ? <input type="hidden" name="id" value={row.id} /> : null}
      <div className="grid grid-cols-2 gap-2">
        <Field label={s.outletCode}><input name="code" defaultValue={row?.code ?? ""} required className="h-10 w-full rounded-xl border px-3 text-sm" /></Field>
        <Field label={s.outletName}><input name="name" defaultValue={row?.name ?? ""} required className="h-10 w-full rounded-xl border px-3 text-sm" /></Field>
      </div>
      <Field label={s.defaultDepartment}>
        <select name="default_department_id" defaultValue={row?.default_department_id ?? ""} className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
          {opt(departments).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      <Field label={s.defaultRevenueCode}>
        <select name="default_revenue_code_id" defaultValue={row?.default_revenue_code_id ?? ""} className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
          {opt(revenueCodes).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={row ? row.active : true} />{s.active}</label>
      <Button type="submit" size="sm">{submit}</Button>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl border bg-white p-4">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`${strong ? "text-2xl" : "text-lg"} font-semibold tabular-nums`}>{value}</p>
    </div>
  );
}
