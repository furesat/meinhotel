/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { MoneyInput } from "@/components/ui/money-input";
import { notFound } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { getInvoiceStrings } from "@/lib/invoices-i18n";
import { DOCUMENT_LANGUAGES, documentLocale, missingInvoiceDetails, resolveDocumentLanguage } from "@/lib/invoices/document";
import { getTodayInTimeZone } from "@/lib/dates";
import { formatHotelDate } from "@/lib/dates/format";
import { computeInvoiceTotals, formatMoneyCents, resolveTaxRatePercent } from "@/lib/invoices/money";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { fiscalSettings } from "@/lib/fiscalization";
import { recordPayment } from "@/server/actions/payments";
import { randomUUID } from "node:crypto";
import { buildFolio } from "@/lib/payments/folio";
import { sellerForInvoice } from "@/lib/invoices/snapshot";
import { FolioCard } from "@/components/payments/folio-card";
import { PaymentForm } from "@/components/payments/payment-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import {
  addInvoiceItem,
  addInvoiceItemFromProduct,
  cancelInvoice,
  deleteInvoiceDraft,
  deleteInvoiceItem,
  issueInvoice,
  updateInvoiceItem,
  updateInvoiceRecipient,
} from "@/server/actions/invoices";
import type { Invoice, InvoiceItem, InvoiceItemKind, Payment } from "@/types/domain";

const itemKinds: InvoiceItemKind[] = ["accommodation", "food", "extra", "city_tax"];

export default async function InvoiceDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = (await searchParams) ?? {};
  const error = typeof sp.error === "string" ? sp.error : undefined;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const language = await getAppLanguage();
  const s = getInvoiceStrings(language);
  const ps = getPaymentStrings(language);
  if (!hotel) notFound();

  const supabase = await createClient();
  const { data: invoice } = await supabase.from("invoices").select("*").eq("id", id).eq("hotel_id", hotel.id).maybeSingle();
  if (!invoice) notFound();
  const inv = invoice as Invoice;

  const [{ data: itemsData }, { data: rates }, { data: paymentsData }, { data: productsData }] = await Promise.all([
    supabase.from("invoice_items").select("*").eq("invoice_id", id).eq("hotel_id", hotel.id).order("sort_order").order("description"),
    supabase.from("tax_rates").select("kind, rate_percent, is_active").eq("hotel_id", hotel.id),
    supabase.from("payments").select("*").eq("hotel_id", hotel.id).or(`invoice_id.eq.${id},and(reservation_id.eq.${inv.reservation_id ?? "00000000-0000-0000-0000-000000000000"},invoice_id.is.null)`).order("paid_at", { ascending: false }),
    (supabase.from("products") as any).select("id, code, name, category, unit_price_gross_cents, price_gross_cents, revenue_codes(code,name)").eq("hotel_id", hotel.id).eq("is_active", true).order("sort_order").order("name"),
  ]);
  const products = ((productsData ?? []) as unknown) as { id: string; code: string | null; name: string; category: string | null; unit_price_gross_cents: number; price_gross_cents?: number | null; revenue_codes?: { code?: string | null; name?: string | null } | null }[];
  const items = (itemsData ?? []) as InvoiceItem[];
  const taxRates = (rates ?? []) as { kind: string; rate_percent: number; is_active: boolean }[];
  const totals = computeInvoiceTotals(items.map((i) => ({ quantity: Number(i.quantity), unit_price_gross_cents: i.unit_price_gross_cents, tax_rate_percent: Number(i.tax_rate_percent) })));

  // Resolve the linked invoice (credit note <-> original) for cross-navigation.
  let linked: { id: string; number: string | null } | null = null;
  if (inv.type === "credit_note" && inv.cancels_invoice_id) {
    const { data } = await supabase.from("invoices").select("id, invoice_number").eq("id", inv.cancels_invoice_id).eq("hotel_id", hotel.id).maybeSingle();
    if (data) linked = { id: data.id, number: data.invoice_number };
  } else if (inv.type === "invoice" && inv.status === "cancelled") {
    const { data } = await supabase.from("invoices").select("id, invoice_number").eq("cancels_invoice_id", inv.id).eq("hotel_id", hotel.id).maybeSingle();
    if (data) linked = { id: data.id, number: data.invoice_number };
  }

  const isDraft = inv.status === "draft";
  // Stable per-render idempotency keys: a double click replays instead of
  // consuming a second invoice number / creating a second credit note.
  const issueKey = randomUUID();
  const creditKey = randomUUID();
  // Issued/cancelled invoices show the frozen seller snapshot; drafts show live.
  const seller = sellerForInvoice(inv, {
    name: hotel.name, legal_name: hotel.legal_name, legal_address: hotel.legal_address,
    address_street: hotel.address_street, address_zip: hotel.address_zip, address_city: hotel.address_city,
    country: hotel.country, tax_id: hotel.tax_id, iban: hotel.iban, bic: hotel.bic,
    invoice_footer: hotel.invoice_footer, contact_email: hotel.contact_email, contact_phone: hotel.contact_phone,
  });
  const missingRate = items.some((i) => resolveTaxRatePercent(i.kind, taxRates) === null);
  const currency = inv.currency;
  const fmt = (cents: number) => formatMoneyCents(cents, currency, documentLocale(language));
  const gaps = missingInvoiceDetails({
    status: inv.status,
    totalGrossCents: totals.total_gross_cents,
    sellerAddress: seller.legal_address ?? [seller.address_street, seller.address_city].filter(Boolean).join(" "),
    sellerTaxId: seller.tax_id,
    recipientName: inv.bill_to_name,
    recipientAddress: inv.bill_to_address,
  });
  const pdfLanguage = resolveDocumentLanguage(null, hotel.default_language);
  const payments = (paymentsData ?? []) as Payment[];
  const folioInvoice = { ...inv, total_gross_cents: inv.status === "draft" ? totals.total_gross_cents : inv.total_gross_cents };
  const folio = buildFolio({ invoices: [folioInvoice], invoiceItems: items, payments, currency, timezone: hotel.timezone, language });
  const paySettings = fiscalSettings(hotel.settings);
  const payMethods = (["cash","card","bank_transfer","online"] as const).filter((m) => m !== "cash" || paySettings.cash_handling_enabled);

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Button asChild variant="ghost" size="sm" href="/invoices">← {s.back}</Button>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary" size="sm" href={`/invoices/${inv.id}/pdf`}>{s.actions.downloadPdf} ({pdfLanguage.toUpperCase()})</Button>
        {DOCUMENT_LANGUAGES.filter((code) => code !== pdfLanguage).map((code) => <Button key={code} asChild variant="ghost" size="sm" href={`/invoices/${inv.id}/pdf?lang=${code}`} title={`${s.documentLanguage}: ${code.toUpperCase()}`}>{code.toUpperCase()}</Button>)}
        {isDraft ? <form action={issueInvoice}><input type="hidden" name="invoice_id" value={inv.id} /><input type="hidden" name="idempotency_key" value={issueKey} /><ConfirmSubmit variant="default" size="default" message={s.confirms.issue}>{s.actions.issue}</ConfirmSubmit></form> : null}
        {inv.type === "invoice" && inv.status === "issued" ? <form action={cancelInvoice}><input type="hidden" name="invoice_id" value={inv.id} /><input type="hidden" name="idempotency_key" value={creditKey} /><ConfirmSubmit variant="secondary" message={s.confirms.storno}>{s.actions.storno}</ConfirmSubmit></form> : null}
        {isDraft ? <form action={deleteInvoiceDraft}><input type="hidden" name="invoice_id" value={inv.id} /><ConfirmSubmit variant="ghost" message={s.confirms.delete}>{s.actions.delete}</ConfirmSubmit></form> : null}
      </div>
    </div>

    {error ? <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{translateActionMessage(error, language)}</p> : null}
    {isDraft ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{s.detailHint} {s.advisorNote}</p> : null}
    {gaps.length ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><strong>{s.gaps.title}</strong> {gaps.map((gap) => s.gaps[gap]).join(" · ")}</p> : null}
    {missingRate ? <p className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800">{s.missingTaxRate}</p> : null}
    {inv.type === "invoice" && inv.status === "cancelled" && linked ? <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{s.cancelledNotice(linked.number ?? "")} <Link className="font-semibold underline" href={`/invoices/${linked.id}`}>{s.viewCreditNote}</Link></p> : null}
    {inv.type === "credit_note" && linked ? <p className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">{s.creditNoteFor(linked.number ?? "")} <Link className="font-semibold underline" href={`/invoices/${linked.id}`}>{s.viewOriginal}</Link></p> : null}

    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader><CardTitle className="text-base">{s.issuer.title}</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
        <p className="font-semibold">{seller.legal_name ?? seller.name}</p>
        {seller.legal_address ? <p className="whitespace-pre-line text-muted-foreground">{seller.legal_address}</p> : <p className="whitespace-pre-line text-muted-foreground">{[seller.address_street, [seller.address_zip, seller.address_city].filter(Boolean).join(" "), seller.country].filter(Boolean).join("\n")}</p>}
        {seller.tax_id ? <p className="text-muted-foreground">{s.issuer.taxId}: {seller.tax_id}</p> : null}
      </CardContent></Card>

      <Card><CardHeader><CardTitle className="text-base">{s.recipient.title}</CardTitle></CardHeader><CardContent>
        {isDraft ? <form action={updateInvoiceRecipient} className="grid gap-3">
          <input type="hidden" name="invoice_id" value={inv.id} />
          <div><Label htmlFor="bill_to_name">{s.recipient.name}</Label><Input id="bill_to_name" name="bill_to_name" defaultValue={inv.bill_to_name ?? ""} required /></div>
          <div><Label htmlFor="bill_to_address">{s.recipient.address}</Label><textarea id="bill_to_address" name="bill_to_address" defaultValue={inv.bill_to_address ?? ""} className="min-h-20 w-full rounded-xl border bg-white px-3 py-2 text-sm" /></div>
          <div><Label htmlFor="bill_to_tax_id">{s.recipient.taxId}</Label><Input id="bill_to_tax_id" name="bill_to_tax_id" defaultValue={inv.bill_to_tax_id ?? ""} /></div>
          <div><Label htmlFor="notes">{s.recipient.notes}</Label><Input id="notes" name="notes" defaultValue={inv.notes ?? ""} /></div>
          <Button className="w-fit" size="sm">{s.recipient.save}</Button>
        </form> : <div className="space-y-1 text-sm">
          <p className="font-semibold">{inv.bill_to_name ?? "—"}</p>
          {inv.bill_to_address ? <p className="whitespace-pre-line text-muted-foreground">{inv.bill_to_address}</p> : null}
          {inv.bill_to_tax_id ? <p className="text-muted-foreground">{s.recipient.taxId}: {inv.bill_to_tax_id}</p> : null}
          {inv.notes ? <p className="pt-2 text-muted-foreground">{inv.notes}</p> : null}
        </div>}
      </CardContent></Card>
    </div>

    <Card><CardHeader><CardTitle className="text-base">{inv.type === "credit_note" ? s.type.credit_note : s.type.invoice} · {inv.invoice_number ?? s.draftNumber}</CardTitle></CardHeader><CardContent className="grid gap-1 text-sm text-muted-foreground sm:grid-cols-3">
      <span>{s.invoiceDate}: {formatHotelDate(getTodayInTimeZone(hotel.timezone, new Date(inv.issued_at ?? inv.created_at)), language)}</span>
      <span>{s.columns.status}: {s.status[inv.status]}</span>
      <span>{s.columns.total}: {fmt(inv.status === "draft" ? totals.total_gross_cents : inv.total_gross_cents)}</span>
    </CardContent></Card>


    <FolioCard folio={folio} strings={ps} pdfHref={inv.reservation_id ? `/reservations/${inv.reservation_id}/folio` : undefined} />

    <Card id="payment-form"><CardHeader><CardTitle className="text-base">{ps.record}</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
      {paySettings.cash_handling_enabled ? <details className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900"><summary className="cursor-pointer font-semibold">{ps.fiscalWarningTitle}</summary><p className="mt-1 text-xs">{ps.notOfficial} {ps.fiscalDetails}</p></details> : null}
      <PaymentForm action={recordPayment} strings={ps} currency={currency} methods={payMethods} returnTo={`/invoices/${inv.id}`} idempotencyKey={randomUUID()} defaultInvoiceId={inv.id} defaultReservationId={inv.reservation_id} openBalanceCents={folio.openBalanceCents} compact />
    </CardContent></Card>

    <Card><CardHeader><CardTitle className="text-base">{s.items.title}</CardTitle></CardHeader><CardContent className="space-y-3">
      <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
        <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
          <th className="p-2">{s.items.description}</th><th className="p-2">{s.items.kind}</th><th className="p-2 text-right">{s.items.quantity}</th><th className="p-2 text-right">{s.items.unitGross}</th><th className="p-2 text-right">{s.items.taxRate}</th><th className="p-2 text-right">{s.items.lineGross}</th>{isDraft ? <th className="p-2" /> : null}
        </tr></thead>
        <tbody>
          {items.map((item) => isDraft ? <tr key={item.id} className="border-b align-top">
            <td className="p-2" colSpan={isDraft ? 7 : 6}>
              <form action={updateInvoiceItem} className="grid items-end gap-2 sm:grid-cols-[2fr_1fr_70px_110px_90px_auto_auto]">
                <input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="invoice_id" value={inv.id} />
                <Input name="description" defaultValue={item.description} aria-label={s.items.description} />
                <select name="kind" defaultValue={item.kind} aria-label={s.items.kind} className="h-10 rounded-xl border bg-white px-2 text-sm">{itemKinds.map((k) => <option key={k} value={k}>{s.kinds[k]}</option>)}</select>
                <Input name="quantity" type="number" step="any" defaultValue={Number(item.quantity)} aria-label={s.items.quantity} className="text-right" />
                <MoneyInput name="unit_price_gross_cents" label={s.items.unitGross} currency={currency} defaultCents={item.unit_price_gross_cents} required allowNegative/>
                <span className="px-1 text-right text-xs text-muted-foreground">{Number(item.tax_rate_percent)}%</span>
                <Button size="sm" variant="secondary">{s.items.save}</Button>
              </form>
            </td>
            <td className="p-2 text-right align-middle"><form action={deleteInvoiceItem}><input type="hidden" name="item_id" value={item.id} /><input type="hidden" name="invoice_id" value={inv.id} /><ConfirmSubmit size="sm" variant="ghost" message={s.items.remove}>×</ConfirmSubmit></form></td>
          </tr> : <tr key={item.id} className="border-b">
            <td className="p-2">{item.description}</td><td className="p-2">{s.kinds[item.kind]}</td><td className="p-2 text-right tabular-nums">{Number(item.quantity)}</td><td className="p-2 text-right tabular-nums">{fmt(item.unit_price_gross_cents)}</td><td className="p-2 text-right tabular-nums">{Number(item.tax_rate_percent)}%</td><td className="p-2 text-right tabular-nums">{fmt(item.line_gross_cents)}</td>
          </tr>)}
          {!items.length ? <tr><td colSpan={isDraft ? 7 : 6} className="p-4 text-center text-muted-foreground">{s.items.none}</td></tr> : null}
        </tbody>
      </table></div>

      {isDraft && products.length ? <form action={addInvoiceItemFromProduct} className="grid items-end gap-2 rounded-xl border bg-slate-50 p-3 sm:grid-cols-[2fr_70px_auto]">
        <input type="hidden" name="invoice_id" value={inv.id} />
        <div><Label htmlFor="product_id">{s.items.addProduct}</Label><select id="product_id" name="product_id" required defaultValue="" className="h-10 w-full rounded-xl border bg-white px-2 text-sm"><option value="" disabled>{s.items.selectProduct}</option>{products.map((p) => <option key={p.id} value={p.id}>{[p.code, p.name].filter(Boolean).join(" · ")} — {fmt(p.price_gross_cents ?? p.unit_price_gross_cents)}{p.revenue_codes?.code ? ` · ${p.revenue_codes.code}` : ""}{p.category ? ` (${p.category})` : ""}</option>)}</select></div>
        <div><Label htmlFor="product-qty">{s.items.quantity}</Label><Input id="product-qty" name="quantity" type="number" step="any" min="0" defaultValue="1" required className="text-right" /></div>
        <Button size="sm" variant="secondary">{s.items.addProduct}</Button>
      </form> : null}

      {isDraft ? <form action={addInvoiceItem} className="grid items-end gap-2 rounded-xl border p-3 sm:grid-cols-[2fr_1fr_70px_110px_auto]">
        <input type="hidden" name="invoice_id" value={inv.id} />
        <div><Label htmlFor="new-desc">{s.items.description}</Label><Input id="new-desc" name="description" required /></div>
        <div><Label htmlFor="new-kind">{s.items.kind}</Label><select id="new-kind" name="kind" className="h-10 w-full rounded-xl border bg-white px-2 text-sm">{itemKinds.map((k) => <option key={k} value={k}>{s.kinds[k]}</option>)}</select></div>
        <div><Label htmlFor="new-qty">{s.items.quantity}</Label><Input id="new-qty" name="quantity" type="number" step="any" defaultValue="1" required className="text-right" /></div>
        <div><MoneyInput name="unit_price_gross_cents" label={s.items.unitGross} currency={currency} required allowNegative/></div>
        <Button size="sm">{s.items.add}</Button>
      </form> : null}
    </CardContent></Card>

    <Card><CardHeader><CardTitle className="text-base">{s.breakdown.title}</CardTitle></CardHeader><CardContent>
      <table className="w-full max-w-md text-sm">
        <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="p-2">{s.breakdown.rate}</th><th className="p-2 text-right">{s.breakdown.net}</th><th className="p-2 text-right">{s.breakdown.tax}</th><th className="p-2 text-right">{s.breakdown.gross}</th></tr></thead>
        <tbody>
          {totals.groups.map((g) => <tr key={g.tax_rate_percent} className="border-b"><td className="p-2 tabular-nums">{g.tax_rate_percent}%</td><td className="p-2 text-right tabular-nums">{fmt(g.net_cents)}</td><td className="p-2 text-right tabular-nums">{fmt(g.tax_cents)}</td><td className="p-2 text-right tabular-nums">{fmt(g.gross_cents)}</td></tr>)}
        </tbody>
        <tfoot>
          <tr><td className="p-2 font-medium">{s.breakdown.subtotalNet}</td><td className="p-2 text-right font-medium tabular-nums" colSpan={3}>{fmt(totals.subtotal_net_cents)}</td></tr>
          <tr><td className="p-2 font-medium">{s.breakdown.taxTotal}</td><td className="p-2 text-right font-medium tabular-nums" colSpan={3}>{fmt(totals.tax_total_cents)}</td></tr>
          <tr className="border-t"><td className="p-2 text-base font-bold">{s.breakdown.totalGross}</td><td className="p-2 text-right text-base font-bold tabular-nums" colSpan={3}>{fmt(totals.total_gross_cents)}</td></tr>
        </tfoot>
      </table>
    </CardContent></Card>
  </div>;
}
