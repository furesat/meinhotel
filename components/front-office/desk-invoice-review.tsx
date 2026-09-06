import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { requireHotelPermission } from '@/lib/auth/require-permission';
import { hasPermission, type HotelMemberRole } from '@/lib/auth/permissions';
import { getAppLanguage } from '@/lib/i18n';
import { getInvoiceStrings } from '@/lib/invoices-i18n';
import { deskStrings } from '@/lib/front-office/desk-i18n';
import { formatMoneyCents } from '@/lib/invoices/money';
import { issueInvoice, updateInvoiceRecipient } from '@/server/actions/invoices';
import { InvoiceReviewGuard, ReviewedInvoiceSubmit } from './invoice-review-guard';
import { SubmitButton } from '@/components/ui/submit-button';

export async function DeskInvoiceReview({hotelId,reservationId,invoiceId,returnTo,role}:{hotelId:string;reservationId:string;invoiceId:string;returnTo:string;role:HotelMemberRole}) {
  await requireHotelPermission(hotelId,'invoice.read');
  const language=await getAppLanguage();const s=getInvoiceStrings(language);const ds=deskStrings[language];
  const db=await createClient();
  const [{data:inv,error},{data:items,error:itemError,count}] = await Promise.all([
    db.from('invoices').select('*').eq('hotel_id',hotelId).eq('reservation_id',reservationId).eq('id',invoiceId).maybeSingle(),
    db.from('invoice_items').select('id,description,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents',{count:'exact'}).eq('hotel_id',hotelId).eq('invoice_id',invoiceId).order('sort_order').order('id').limit(1000),
  ]);
  if(error || !inv || itemError || count !== items?.length) return <p role="alert">{ds.loadError}</p>;
  const context=`${returnTo}&invoice=${inv.id}`;
  const draft=inv.status==='draft';
  const recipient={bill_to_name:inv.bill_to_name ?? '',bill_to_address:inv.bill_to_address ?? '',bill_to_tax_id:inv.bill_to_tax_id ?? '',notes:inv.notes ?? ''};
  return <section id="desk-invoice-review" tabIndex={-1} className="scroll-mt-28 space-y-3 rounded-xl border border-blue-300 p-3" aria-label={ds.invoiceReview}>
    <div className="flex justify-between gap-2"><h3 className="font-semibold">{inv.invoice_number ?? s.draftNumber} · {s.status[inv.status]}</h3><Link href={returnTo} scroll={false} className="text-sm underline">{ds.close}</Link></div>
    <InvoiceReviewGuard key={JSON.stringify(recipient)} initial={recipient} hint={s.recipient.save}>
    {draft && <p className="text-xs text-amber-800">{s.detailHint}</p>}
    {draft && hasPermission(role,'invoice.edit_draft') ? <form data-invoice-recipient action={updateInvoiceRecipient} className="space-y-2">
      <input type="hidden" name="invoice_id" value={inv.id}/><input type="hidden" name="return_to" value={context}/>
      <label className="block text-xs">{s.recipient.name}<input name="bill_to_name" required defaultValue={inv.bill_to_name ?? ''} className="mt-1 w-full rounded-lg border p-2 text-sm"/></label>
      <label className="block text-xs">{s.recipient.address}<textarea name="bill_to_address" defaultValue={inv.bill_to_address ?? ''} className="mt-1 w-full rounded-lg border p-2 text-sm"/></label>
      <label className="block text-xs">{s.recipient.taxId}<input name="bill_to_tax_id" defaultValue={inv.bill_to_tax_id ?? ''} className="mt-1 w-full rounded-lg border p-2 text-sm"/></label>
      <label className="block text-xs">{s.recipient.notes}<textarea name="notes" defaultValue={inv.notes ?? ''} className="mt-1 w-full rounded-lg border p-2 text-sm"/></label><SubmitButton size="sm" variant="secondary">{s.recipient.save}</SubmitButton>
    </form> : <p className="whitespace-pre-line text-sm">{inv.bill_to_name}{'\n'}{inv.bill_to_address}</p>}
    <div className="max-h-64 overflow-auto"><table className="w-full text-sm"><thead><tr><th className="text-left">{s.items.description}</th><th>{s.items.quantity}</th><th>{s.items.taxRate}</th><th className="text-right">{s.items.lineGross}</th></tr></thead><tbody>
      {items.map(i=><tr key={i.id} className="border-t"><td className="py-2">{i.description}</td><td className="text-center">{Number(i.quantity)}</td><td className="text-center">{Number(i.tax_rate_percent)}%</td><td className="text-right tabular-nums">{formatMoneyCents(i.line_gross_cents,inv.currency,language)}</td></tr>)}
    </tbody></table></div>
    <p className="text-right font-semibold tabular-nums">{s.columns.total}: {formatMoneyCents(inv.total_gross_cents,inv.currency,language)}</p>
    <div className="flex flex-wrap items-center gap-2">
      {draft && hasPermission(role,'invoice.issue') && <form action={issueInvoice}><input type="hidden" name="invoice_id" value={inv.id}/><input type="hidden" name="return_to" value={context}/><input type="hidden" name="idempotency_key" value={randomUUID()}/><ReviewedInvoiceSubmit message={s.confirms.issue}>{s.actions.issue}</ReviewedInvoiceSubmit></form>}
      <Link href={`/invoices/${inv.id}/pdf`} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-3 py-2 text-sm">{s.actions.downloadPdf}</Link>
      <Link href={`/invoices/${inv.id}`} className="text-sm underline">{ds.details}</Link>
    </div>
    </InvoiceReviewGuard>
  </section>;
}
