import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { methodSummary } from "@/lib/payments/balances";
import type { Payment } from "@/types/domain";
import { fiscalSettings } from "@/lib/fiscalization";
import { recordPayment } from "@/server/actions/payments";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default async function PaymentsPage() {
  const user = await requireUser(); const hotel = await getCurrentHotel(user.id); const lang = await getAppLanguage(); const s = getPaymentStrings(lang); if (!hotel) return null;
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0,10);
  const { data } = await supabase.from("payments").select("*").eq("hotel_id", hotel.id).order("paid_at", { ascending: false }).limit(100);
  const payments = (data ?? []) as Payment[];
  const daily = payments.filter(p => String(p.paid_at).slice(0,10) === today);
  const summary = methodSummary(daily);
  const fs = fiscalSettings(hotel.settings);
  const methods = (["cash","card","bank_transfer","online"] as const).filter(m => m !== "cash" || fs.cash_handling_enabled);
  return <div className="space-y-4"><div><h1 className="text-2xl font-semibold tracking-tight">{s.title}</h1><p className="text-sm text-muted-foreground">{s.subtitle}</p></div>
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{s.notOfficial}</div>
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]"><Card><CardHeader><CardTitle>{s.record}</CardTitle><CardDescription>{s.advanceVat}</CardDescription></CardHeader><CardContent><form action={recordPayment} className="space-y-3"><input type="hidden" name="return_to" value="/payments"/><input type="hidden" name="currency" value={hotel.currency}/><Field name="reservation_id" label="Reservation ID"/><Field name="invoice_id" label="Invoice ID"/><Select name="type" label={s.type} options={[["charge",s.types.charge],["refund",s.types.refund]]}/><Select name="method" label={s.method} options={methods.map(m=>[m,s.methods[m]])}/><Field name="amount_cents" type="number" label={s.amount}/><Field name="reference" label={s.reference}/><Field name="notes" label={s.notes}/><Button>{s.record}</Button>{!fs.cash_handling_enabled ? <p className="text-xs text-muted-foreground">{s.cashDisabled}</p> : null}</form></CardContent></Card>
    <div className="space-y-4"><Card><CardHeader><CardTitle>{s.daily}</CardTitle></CardHeader><CardContent className="grid gap-2 sm:grid-cols-4">{(["cash","card","bank_transfer","online"] as const).map(m=><div key={m} className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">{s.methods[m]}</p><p className="font-semibold">{formatMoneyCents(summary[m]??0, hotel.currency)}</p></div>)}</CardContent></Card><Card><CardHeader><CardTitle>{s.recent}</CardTitle></CardHeader><CardContent><div className="overflow-x-auto"><table className="w-full min-w-[780px] text-sm"><tbody>{payments.map(p=><tr key={p.id} className="border-t"><td className="p-2">{String(p.paid_at).slice(0,16).replace('T',' ')}</td><td className="p-2">{s.types[p.type as 'charge'|'refund']}</td><td className="p-2">{s.methods[p.method as 'cash']}</td><td className="p-2 text-right">{formatMoneyCents(p.amount_cents, p.currency)}</td><td className="p-2">{p.fiscal_status ? s.fiscal[p.fiscal_status as 'not_required'] : '—'}</td><td className="p-2">{p.reference ?? '—'}</td><td className="p-2"><Link className="underline" href={`/payments/${p.id}/receipt`}>{s.receipt}</Link></td></tr>)}{!payments.length?<tr><td className="p-6 text-center text-muted-foreground" colSpan={7}>{s.noPayments}</td></tr>:null}</tbody></table></div></CardContent></Card></div></div></div>;
}
function Field(p:{name:string;label:string;type?:string}){return <div><Label htmlFor={p.name}>{p.label}</Label><Input id={p.name} name={p.name} type={p.type}/></div>}
function Select(p:{name:string;label:string;options:[string,string][]}){return <div><Label htmlFor={p.name}>{p.label}</Label><select id={p.name} name={p.name} className="h-10 w-full rounded-xl border bg-white px-3 text-sm">{p.options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div>}
