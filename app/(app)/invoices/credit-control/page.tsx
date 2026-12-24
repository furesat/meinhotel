import { HotelDate } from "@/components/i18n/hotel-date";
import { LIST_LIMIT, ListLimitNote } from "@/components/system/list-limit";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getInvoiceStrings } from "@/lib/invoices-i18n";
import { invoiceBalance } from "@/lib/payments/balances";
import { formatMoneyCents } from "@/lib/invoices/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function CreditControlPage() {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const strings = getInvoiceStrings(await getAppLanguage());
  if (!hotel) return null;
  const supabase = await createClient();
  const { data } = await fetchAllRows((from, to) => supabase.from("invoices").select("id, invoice_number, bill_to_name, total_gross_cents, currency, issued_at, created_at, status, payments!payments_invoice_id_fkey(type, amount_cents)").eq("hotel_id", hotel.id).neq("status", "cancelled").order("created_at", { ascending: false }).order("id").range(from, to));
  const open = data.map((invoice) => ({ ...invoice, balance: invoiceBalance(invoice.total_gross_cents, invoice.payments ?? []) })).filter((invoice) => invoice.balance > 0);
  return <div className="space-y-4"><header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">{strings.creditControl.title}</h1><p className="text-sm text-muted-foreground">{strings.creditControl.subtitle}</p></div><Button asChild variant="secondary"><Link href="/invoices">{strings.back}</Link></Button></header><Card><CardContent className="p-0"><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="p-3">{strings.columns.number}</th><th className="p-3">{strings.columns.recipient}</th><th className="p-3">{strings.columns.date}</th><th className="p-3 text-right">{strings.columns.total}</th><th className="p-3 text-right">{strings.creditControl.openBalance}</th><th className="p-3"></th></tr></thead><tbody>{open.slice(0, LIST_LIMIT).map((invoice) => <tr key={invoice.id} className="border-b"><td className="p-3 font-medium">{invoice.invoice_number ?? strings.draftNumber}</td><td className="p-3">{invoice.bill_to_name ?? "—"}</td><td className="p-3 tabular-nums"><HotelDate value={invoice.issued_at ?? invoice.created_at} /></td><td className="p-3 text-right tabular-nums">{formatMoneyCents(invoice.total_gross_cents, invoice.currency)}</td><td className="p-3 text-right font-semibold tabular-nums text-rose-700">{formatMoneyCents(invoice.balance, invoice.currency)}</td><td className="p-3 text-right"><Link className="underline" href={`/invoices/${invoice.id}`}>{strings.creditControl.open}</Link></td></tr>)}{!open.length ? <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">{strings.creditControl.empty}</td></tr> : null}</tbody></table></div><ListLimitNote total={open.length} search={false} /></CardContent></Card></div>;
}
