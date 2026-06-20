import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMoneyCents } from "@/lib/invoices/money";
import { hotelToday } from "@/lib/front-office/metrics";

export default async function FrontCashPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;
  const params = (await searchParams) ?? {};
  const date = typeof params.date === "string" ? params.date : hotelToday(hotel.timezone);
  const supabase = await createClient();
  const { data } = await supabase.from("payments").select("*, reservations(id, rooms(number), guests(first_name,last_name))").eq("hotel_id", hotel.id).gte("paid_at", `${date}T00:00:00`).lt("paid_at", `${date}T23:59:59`).order("paid_at", { ascending: false });
  const payments = data ?? [];
  const methods = ["cash", "card", "bank_transfer", "online"] as const;
  const total = (method: string) => payments.filter((p) => p.method === method && p.type === "charge").reduce((s, p) => s + p.amount_cents, 0);
  const refunds = payments.filter((p) => p.type === "refund").reduce((s, p) => s + p.amount_cents, 0);
  const received = payments.filter((p) => p.type === "charge").reduce((s, p) => s + p.amount_cents, 0);
  return <div className="space-y-4"><header className="rounded-2xl border bg-card p-5"><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Frontkasse / Ön Kasa</p><h1 className="text-3xl font-semibold">Front Cash</h1><p className="text-sm text-muted-foreground">Selected-date cash desk totals. User split is TODO until payment rows carry a cashier id.</p></header><form className="flex flex-wrap gap-2 rounded-2xl border bg-white p-4"><input type="date" name="date" defaultValue={date} className="h-10 rounded-xl border px-3"/><button className="rounded-xl bg-primary px-4 text-primary-foreground">Refresh</button><Link className="rounded-xl border px-4 py-2" href="/payments">Payments</Link></form><section className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">{methods.map((m) => <Metric key={m} label={m} value={formatMoneyCents(total(m), hotel.currency)} />)}<Metric label="Refunds / İadeler" value={formatMoneyCents(refunds, hotel.currency)} /><Metric label="Net total / Net toplam" value={formatMoneyCents(received - refunds, hotel.currency)} strong /></section><section className="rounded-2xl border bg-white p-4"><h2 className="font-semibold">Cash transaction details</h2><div className="mt-3 grid gap-2">{payments.map((p) => <div key={p.id} className="grid gap-2 rounded-xl border p-3 text-sm md:grid-cols-6"><span>{String(p.paid_at).slice(11,16)}</span><span>{p.reservations?.guests ? `${p.reservations.guests.first_name ?? ""} ${p.reservations.guests.last_name ?? ""}`.trim() : "—"}</span><span>{p.reservations?.rooms?.number ?? "—"}</span><span>{p.method}</span><span className="font-semibold">{p.type === "refund" ? "−" : ""}{formatMoneyCents(p.amount_cents, p.currency)}</span><span className="text-muted-foreground">User TODO</span></div>)}{!payments.length ? <p className="text-sm text-muted-foreground">No transactions for this date.</p> : null}</div></section></div>;
}
function Metric({ label, value, strong }: { label: string; value: string; strong?: boolean }) { return <div className="rounded-2xl border bg-white p-4"><p className="text-xs uppercase text-muted-foreground">{label}</p><p className={`${strong ? "text-xl" : "text-lg"} font-semibold tabular-nums`}>{value}</p></div>; }
