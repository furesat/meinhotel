import { LIST_LIMIT, ListLimitNote } from "@/components/system/list-limit";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { getInvoiceStrings } from "@/lib/invoices-i18n";
import { getTodayInTimeZone } from "@/lib/dates";
import { formatHotelDate } from "@/lib/dates/format";
import { formatMoneyCents } from "@/lib/invoices/money";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RowLink } from "@/components/ui/row-link";
import { createStandaloneInvoice } from "@/server/actions/invoices";
import type { Invoice } from "@/types/domain";

const filters = ["all", "draft", "issued", "cancelled", "credit_note"] as const;
type Filter = (typeof filters)[number];

function toFilter(value?: string): Filter {
  return filters.includes(value as Filter) ? (value as Filter) : "all";
}

export default async function InvoicesPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = (await searchParams) ?? {};
  const filter = toFilter(typeof params.filter === "string" ? params.filter : undefined);
  const q = typeof params.q === "string" ? params.q : "";
  const error = typeof params.error === "string" ? params.error : undefined;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const language = await getAppLanguage();
  const s = getInvoiceStrings(language);
  if (!hotel) {
    return <Card><CardHeader><CardTitle>{s.title}</CardTitle><CardDescription>{s.subtitle}</CardDescription></CardHeader></Card>;
  }

  const supabase = await createClient();
  const { data, error: loadError } = await fetchAllRows((from, to) => supabase
    .from("invoices")
    .select("id, type, status, invoice_number, issued_at, created_at, bill_to_name, total_gross_cents, currency, cancels_invoice_id")
    .eq("hotel_id", hotel.id)
    .order("issued_at", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, to));

  let invoices = (data ?? []) as Pick<Invoice, "id" | "type" | "status" | "invoice_number" | "issued_at" | "created_at" | "bill_to_name" | "total_gross_cents" | "currency" | "cancels_invoice_id">[];
  if (filter === "credit_note") invoices = invoices.filter((i) => i.type === "credit_note");
  else if (filter !== "all") invoices = invoices.filter((i) => i.status === filter);
  if (q.trim()) {
    const needle = q.trim().toLowerCase();
    invoices = invoices.filter((i) => (i.bill_to_name ?? "").toLowerCase().includes(needle) || (i.invoice_number ?? "").toLowerCase().includes(needle));
  }

  return <div className="space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight">{s.title}</h1><p className="max-w-2xl text-sm text-muted-foreground">{s.subtitle}</p></div>
      <div className="flex flex-wrap gap-2"><Button asChild variant="secondary"><Link href="/invoices/bulk-create">{s.bulkCreate.title}</Link></Button><Button asChild variant="secondary"><Link href="/invoices/credit-control">{s.creditControl.title}</Link></Button></div>
    </header>
    <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{s.advisorNote}</p>
    {error ? <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{translateActionMessage(error, language)}</p> : null}
    {loadError ? <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{s.loadError(loadError.message)}</p> : null}

    <Card><CardHeader><CardTitle className="text-base">{s.newStandalone}</CardTitle></CardHeader><CardContent>
      <form action={createStandaloneInvoice} className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2"><Label htmlFor="bill_to_name">{s.recipient.name}</Label><Input id="bill_to_name" name="bill_to_name" required /></div>
        <div><Label htmlFor="bill_to_tax_id">{s.recipient.taxId}</Label><Input id="bill_to_tax_id" name="bill_to_tax_id" /></div>
        <div className="sm:col-span-3"><Label htmlFor="bill_to_address">{s.recipient.address}</Label><Input id="bill_to_address" name="bill_to_address" /></div>
        <Button className="self-end">{s.new}</Button>
      </form>
    </CardContent></Card>

    <div className="flex flex-wrap items-center gap-2">
      {filters.map((key) => <Link key={key} href={`/invoices?filter=${key}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`rounded-xl px-3 py-1.5 text-sm font-medium ${filter === key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/80"}`}>{s.filters[key]}</Link>)}
      <form className="ml-auto flex gap-2" action="/invoices"><input type="hidden" name="filter" value={filter} /><Input name="q" defaultValue={q} placeholder={s.searchPlaceholder} className="h-9 w-56" /><Button size="sm" variant="secondary">{s.actions.search}</Button></form>
    </div>

    <Card><CardContent className="p-0">
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
        <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
          <th className="p-3">{s.columns.number}</th><th className="p-3">{s.columns.date}</th><th className="p-3">{s.columns.recipient}</th><th className="p-3">{s.columns.type}</th><th className="p-3 text-right">{s.columns.total}</th><th className="p-3">{s.columns.status}</th>
        </tr></thead>
        <tbody>
          {invoices.slice(0, LIST_LIMIT).map((inv) => <RowLink key={inv.id} href={`/invoices/${inv.id}`} className="cursor-pointer border-b transition hover:bg-muted/50">
            <td className="p-3 font-medium">{inv.invoice_number ?? <span className="text-muted-foreground">{s.draftNumber}</span>}</td>
            <td className="p-3 text-muted-foreground">{formatHotelDate(getTodayInTimeZone(hotel.timezone, new Date(inv.issued_at ?? inv.created_at)), language)}</td>
            <td className="p-3">{inv.bill_to_name ?? "—"}</td>
            <td className="p-3">{s.type[inv.type]}</td>
            <td className="p-3 text-right tabular-nums">{formatMoneyCents(inv.total_gross_cents, inv.currency)}</td>
            <td className="p-3"><StatusBadge status={inv.status} label={s.status[inv.status]} /></td>
          </RowLink>)}
          {!invoices.length ? <tr><td colSpan={6} className="p-6 text-center text-sm text-muted-foreground">{q || filter !== "all" ? s.noMatch : s.empty}</td></tr> : null}
        </tbody>
      </table></div>
      <ListLimitNote total={invoices.length} />
    </CardContent></Card>
  </div>;
}

function StatusBadge({ status, label }: { status: "draft" | "issued" | "cancelled"; label: string }) {
  const styles: Record<string, string> = {
    draft: "bg-slate-100 text-slate-700",
    issued: "bg-emerald-50 text-emerald-700",
    cancelled: "bg-red-50 text-red-700",
  };
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${styles[status]}`}>{label}</span>;
}
