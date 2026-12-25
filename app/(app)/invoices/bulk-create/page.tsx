import { HotelDate } from "@/components/i18n/hotel-date";
import { LIST_LIMIT, ListLimitNote } from "@/components/system/list-limit";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { ActionFeedback, type FeedbackParams } from "@/components/system/action-feedback";
import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { getInvoiceStrings } from "@/lib/invoices-i18n";
import { bulkCreateInvoices } from "@/server/actions/invoices";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function BulkCreateInvoicesPage({ searchParams }: { searchParams: Promise<FeedbackParams> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const strings = getInvoiceStrings(await getAppLanguage());
  const t = await getTranslations();
  if (!hotel) return null;
  const supabase = await createClient();
  const { data } = await fetchAllRows((from, to) => supabase
    .from("reservations")
    .select("id, check_in, check_out, rooms(number), guests(first_name, last_name, company_name), invoices!invoices_reservation_id_fkey(id, type)")
    .eq("hotel_id", hotel.id)
    .in("status", ["confirmed", "checked_in", "checked_out"])
    .order("check_out", { ascending: false })
    .order("id")
    .range(from, to));
  const rows = data.filter((r) => !(r.invoices ?? []).some((i: { type: string }) => i.type === "invoice"));
  return <div className="space-y-4">
    <ActionFeedback params={await searchParams} />
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight">{strings.bulkCreate.title}</h1><p className="text-sm text-muted-foreground">{strings.bulkCreate.subtitle}</p></div>
      <Button asChild variant="secondary"><Link href="/invoices">{strings.back}</Link></Button>
    </header>
    <Card><CardHeader><CardTitle className="text-base">{strings.bulkCreate.candidates}</CardTitle></CardHeader><CardContent className="p-0">
      <form action={bulkCreateInvoices}>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="p-3">✓</th><th className="p-3">{strings.columns.recipient}</th><th className="p-3">{strings.serviceDate}</th><th className="p-3">{t.reservationForm.room}</th><th className="p-3">ID</th></tr></thead><tbody>
          {rows.slice(0, LIST_LIMIT).map((r) => <tr key={r.id} className="border-b"><td className="p-3"><input type="checkbox" name="reservation_id" value={r.id} /></td><td className="p-3 font-medium">{guestName(r.guests)}</td><td className="p-3 tabular-nums"><HotelDate value={r.check_in} to={r.check_out} /></td><td className="p-3">{r.rooms?.number ?? "—"}</td><td className="p-3 text-muted-foreground">{r.id.slice(0, 8)}</td></tr>)}
          {!rows.length ? <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">{strings.bulkCreate.empty}</td></tr> : null}
        </tbody></table></div>
        <ListLimitNote total={rows.length} search={false} />
        <div className="border-t p-3"><Button type="submit" disabled={!rows.length}>{strings.bulkCreate.submit}</Button></div>
      </form>
    </CardContent></Card>
  </div>;
}
function guestName(guest: { first_name?: string | null; last_name?: string | null; company_name?: string | null } | null) { return guest ? ([guest.first_name, guest.last_name].filter(Boolean).join(" ") || guest.company_name || "—") : "—"; }
