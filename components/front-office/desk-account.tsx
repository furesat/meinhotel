import { DeskProductCharge } from './desk-product-charge';
import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireHotelPermission } from '@/lib/auth/require-permission';
import { hasPermission } from '@/lib/auth/permissions';
import { getAppLanguage } from '@/lib/i18n';
import { fiscalSettings } from '@/lib/fiscalization';
import { deskStrings } from '@/lib/front-office/desk-i18n';
import { readDeskBalance, canCompleteDeskCheckout } from '@/lib/front-office/desk';
import { deskBalanceView } from '@/lib/front-office/desk-balance';
import { accommodationIsInvoiced, isAccommodationTwin } from '@/lib/payments/accommodation-twin';
import { guestDisplayName, hotelToday, type FrontOfficeReservation } from '@/lib/front-office/metrics';
import { getPaymentStrings } from '@/lib/payments/i18n';
import { formatMoneyCents } from '@/lib/invoices/money';
import { QuickCollect } from '@/components/payments/quick-collect';
import { SubmitButton } from '@/components/ui/submit-button';
import { changeReservationStatus } from '@/server/actions/reservations';
import { createInvoiceFromReservation } from '@/server/actions/invoices';
import { DeskDialog } from './desk-dialog';

type Entry = {id: string; description: string; amount_cents: number; invoice_id: string | null; payment_id: string | null; entry_type: string; posting_date: string; source: string | null};
const link = 'inline-block rounded-lg border px-3 py-2 text-sm font-medium hover:bg-[var(--pms-card2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500';
export async function DeskAccount({ hotelId, currency, settings, timezone, selectedId, filter, errorMessage }: {hotelId: string; currency: string; settings: unknown; timezone: string; selectedId: string; filter: string; errorMessage?: string}) {
  const language = await getAppLanguage();
  const s = deskStrings[language];
  const ps = getPaymentStrings(language);
  const {role} = await requireHotelPermission(hotelId, 'reservation.read');
  const db = await createClient();
  const {data, error} = await db.from('reservations').select('id, room_id, primary_guest_id, check_in, check_out, status, adults, children, notes, folio_locked, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, internal_warning, blacklist)').eq('hotel_id', hotelId).eq('id', selectedId).maybeSingle();
  const r = data as FrontOfficeReservation | null;
  const returnTo = `/reception?filter=${filter}`;
  const accountUrl = `${returnTo}&selected=${selectedId}`;
  if (error || !r) return <DeskDialog title={s.account} returnTo={returnTo} reservationId={selectedId}><p role="alert">{s.loadError}</p></DeskDialog>;
  const allowed = hasPermission(role,'folio.read') && hasPermission(role,'payment.read') && hasPermission(role,'invoice.read');
  // One reservation only. Session client + explicit hotel predicates; never a service client.
  // Canonical checkout RPC is intentionally used instead of buildFolio, which
  // includes drafts/unbilled entries and is not the legal receivable balance.
  const results = allowed ? await Promise.all([
    (db as unknown as {rpc: (name: string, args: Record<string,string>) => Promise<{data: unknown; error: unknown}>}).rpc('calculate_reservation_balance', {p_hotel_id: hotelId, p_reservation_id: r.id}),
    db.from('invoices').select('id, invoice_number, type, status, total_gross_cents, currency').eq('hotel_id',hotelId).eq('reservation_id',r.id).order('created_at',{ascending:false}),
    db.from('folio_entries' as never).select('id, description, amount_cents, invoice_id, payment_id, entry_type, posting_date, source').eq('hotel_id',hotelId).eq('reservation_id',r.id).order('posting_date',{ascending:false}).limit(101),
  ]) : null;
  const canCharge = allowed && hasPermission(role, 'folio.add_charge') && !r.folio_locked;
  const invoiceIds = (results?.[1].data ?? []).map(i => i.id);
  const [paymentResult, productsResult] = await Promise.all([
    allowed ? db.from('payments').select('id, type, amount_cents, method, currency, paid_at, fiscal_status').eq('hotel_id',hotelId)
    .or(`reservation_id.eq.${r.id}${invoiceIds.length ? `,invoice_id.in.(${invoiceIds.join(',')})` : ''}`)
    .order('paid_at',{ascending:false}).order('id',{ascending:false}).limit(101) : null,
    canCharge ? db.from('products')
    .select('id, code, name, price_gross_cents, unit_price_gross_cents')
    .eq('hotel_id', hotelId).eq('is_active', true).order('name').order('id').limit(501).returns<{id:string; code:string|null; name:string; price_gross_cents:number|null; unit_price_gross_cents:number|null}[]>() : null,
  ]);
  const balance = results && !results.some(x => x.error) && !paymentResult?.error ? readDeskBalance(results[0].data) : null;
  const invoices = results?.[1].data ?? [];
  const last = paymentResult?.data?.[0];
  const entries = (results?.[2].data ?? []) as unknown as Entry[];
  // An issued reservation invoice always bills the accommodation (every branch
  // of createInvoiceFromReservation emits it), so its folio twin — posted by
  // post_full_reservation_stay and never linked back — is already counted.
  const accommodationInvoiced = accommodationIsInvoiced(invoices);
  const unbilled = entries.filter(e => !e.invoice_id && !e.payment_id && e.amount_cents !== 0 && !isAccommodationTwin(e, accommodationInvoiced));
  // Headline what the guest owes NOW; checkout still acts on the invoiced
  // balance only. 101 = the folio page size fetched above.
  const view = balance ? deskBalanceView(balance.open_cents, entries, {entryLimit: 101, accommodationInvoiced}) : null;
  const draft = invoices.some(i => i.status === 'draft');
  // A draft is not a receivable, so it is deliberately in NEITHER figure above.
  // It was previously visible only as a row far down the invoice list, which is
  // how a receptionist reads "0,00 €" over an unissued 300 € invoice.
  const draftPendingCents = invoices.filter(i => i.status === 'draft').reduce((sum, i) => sum + Number(i.total_gross_cents ?? 0), 0);
  const fiscalPending = (paymentResult?.data ?? []).some(p => ['pending','failed'].includes(p.fiscal_status ?? '')) || (paymentResult?.data?.length ?? 0) > 100;
  const needsBillingReview = unbilled.length > 0 || draft || entries.length > 100 || invoices.length >= 1000;
  const fmt = (v:number) => formatMoneyCents(v,currency,language);
  return <DeskDialog title={`${r.rooms?.number ?? s.noRoom} · ${guestDisplayName(r.guests)}`} returnTo={returnTo} reservationId={r.id} sections={balance ? [...(canCharge ? ['charge' as const] : []), ...(!r.folio_locked && hasPermission(role,'payment.create') && !fiscalPending ? ['payment' as const] : []), 'invoices'] : []}>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-semibold">{s.states[r.status]}</span><span className="tabular-nums">{r.check_in} → {r.check_out}</span><span>{r.guests?.phone}</span></div>
    {(r.guests?.internal_warning || r.guests?.blacklist || r.notes) && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{s.warning}: {r.guests?.internal_warning || r.notes || s.review}</p>}
    {errorMessage && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{errorMessage}</p>}
    {r.status === 'confirmed' && hasPermission(role,'reservation.check_in') && <form action={changeReservationStatus}><input type="hidden" name="id" value={r.id}/><input type="hidden" name="status" value="checked_in"/><input type="hidden" name="return_to" value={accountUrl}/><SubmitButton disabled={!r.room_id}>{s.checkIn}</SubmitButton>{!r.room_id && <span className="ml-2 text-sm">{s.noRoom}</span>}</form>}
    {!allowed ? <p>{s.noAccess}</p> : !balance ? <p role="alert" className="bg-red-50 p-3 text-red-900">{s.loadError}</p> : <>
      <div className="grid grid-cols-3 gap-2 rounded-xl border p-3">
        <div className="col-span-3 border-b pb-2"><p className="text-xs">{s.currentDue}</p><p className={'text-3xl font-bold tabular-nums ' + (view!.currentDueCents > 0 ? 'text-amber-700' : view!.currentDueCents < 0 ? 'text-blue-700' : 'text-emerald-700')}>{fmt(view!.currentDueCents)}</p>
          {view!.differs && <p className="text-xs text-amber-800">{view!.truncated ? `${s.unbilledAtLeast} ` : ''}{fmt(view!.unbilledCents)} {s.unbilledNote}</p>}
          <p className="text-xs text-[var(--pms-text-dim)]">{s.currentDueHelp}</p></div>
        <div className="col-span-3 border-b pb-2"><p className="text-xs">{s.balance}</p><p className={'text-lg font-semibold tabular-nums ' + (balance.open_cents > 0 ? 'text-amber-700' : balance.open_cents < 0 ? 'text-blue-700' : 'text-emerald-700')}>{fmt(balance.open_cents)}</p></div>
        {draftPendingCents !== 0 && <div className="col-span-3 border-b pb-2"><p className="text-xs text-amber-800">{s.draftPending}</p><p className="text-lg font-semibold tabular-nums text-amber-800">{fmt(draftPendingCents)}</p><p className="text-xs text-[var(--pms-text-dim)]">{s.draftPendingHelp}</p></div>}
        <div><p className="text-xs">{s.charges}</p><p className="font-semibold tabular-nums">{fmt(balance.charges_cents)}</p></div><div className="col-span-2"><p className="text-xs">{s.paid}</p><p className="font-semibold tabular-nums">{fmt(balance.paid_cents)}</p></div>
        <p className="col-span-3 text-xs text-[var(--pms-text-dim)]">{s.balanceHelp}</p>
      </div>
      <div className="rounded-lg bg-[var(--pms-card2)] p-2 text-sm"><span className="font-semibold">{s.lastPayment}: </span>{last ? <><span>{last.type === 'refund' ? ps.refund + ' · ' : ''}{formatMoneyCents(last.amount_cents,last.currency,language)} · {ps.methods[last.method]} · {new Intl.DateTimeFormat(language, {dateStyle:'short', timeStyle:'short', timeZone:timezone}).format(new Date(last.paid_at))}</span> <Link className="underline" href={`/payments/${last.id}/receipt`}>{ps.receipt}</Link></> : s.noPayment}</div>
      {fiscalPending && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{s.paymentAttention} <Link className="underline" href={`/reservations?selected=${r.id}&tab=payments`}>{ps.history}</Link></p>}
      {r.folio_locked ? <p className="text-sm">{s.locked}</p> : hasPermission(role,'payment.create') && !fiscalPending && <section id="desk-payment" className="scroll-mt-28" aria-label={s.payment}><p className="mb-1 text-xs font-semibold">F3 · {s.payment}</p><QuickCollect preserveRequestKey key={r.id} accountVersion={`${balance.open_cents}:${last?.id ?? ''}`} accountChangedLabel={s.accountChanged} reservationId={r.id} currency={currency} openBalanceCents={balance.open_cents} methods={fiscalSettings(settings).cash_handling_enabled ? ['cash','card'] : ['card']} returnTo={accountUrl} strings={ps} idempotencyKey={randomUUID()}/></section>}
      {canCharge && <details id="desk-charge" className="scroll-mt-28 rounded-xl border p-3"><summary className="cursor-pointer font-semibold focus-visible:outline focus-visible:outline-2">F2 · {s.extra}</summary>
        <div className="mt-3 space-y-2">
          {productsResult?.error ? <p role="alert">{s.catalogError}</p> : <DeskProductCharge key={r.id} reservationId={r.id} today={hotelToday(timezone)} currency={currency} language={language}
            products={(productsResult?.data ?? []).slice(0,500).map(p => ({id:p.id, code:p.code, name:p.name, price_gross_cents:Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0)}))}/>}
          {(productsResult?.data?.length ?? 0) > 500 && <p className="text-xs">{s.catalogLimited}</p>}
          <Link className="text-sm underline" href={`/reservations?selected=${r.id}&tab=folio#add-charge`}>{s.folio}</Link>
        </div>
      </details>}
      <section id="desk-invoices" className="scroll-mt-28 space-y-2 rounded-xl border p-3"><h3 className="font-semibold">F4 · {s.invoices}</h3>
        {invoices.map(i => <div key={i.id} className="flex items-center justify-between gap-2 text-sm"><span>{i.invoice_number ?? i.id.slice(0,8)} · {i.status === "draft" ? s.draftInvoice : i.status === "issued" ? s.issuedInvoice : s.cancelledInvoice} · {formatMoneyCents(i.total_gross_cents,i.currency,language)}</span><Link className={link} href={`/invoices/${i.id}`}>{s.invoiceReview}</Link></div>)}
        {!invoices.length && <p className="text-sm">{s.noInvoice}</p>}
        {hasPermission(role,'invoice.create_draft') && !draft && <form action={createInvoiceFromReservation}><input type="hidden" name="reservation_id" value={r.id}/><SubmitButton size="sm" variant="secondary">{s.createInvoice}</SubmitButton></form>}
      </section>
      <section className="space-y-2 rounded-xl border p-3"><h3 className="font-semibold">{s.folio}</h3>
        {needsBillingReview && <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">{s.billingReview}</p>}
        {unbilled.slice(0,5).map(e => <div key={e.id} className="flex justify-between gap-2 text-sm"><span>{e.description}</span><span className="whitespace-nowrap tabular-nums">{fmt(e.amount_cents)}</span></div>)}
        <div className="flex flex-wrap gap-2"><Link className={link} href={`/reservations?selected=${r.id}&tab=folio`}>{s.folio}</Link>{hasPermission(role,'payment.refund') && <Link className={link + ' text-amber-800'} href={`/reservations?selected=${r.id}&tab=payments#payment-form`}>{s.refund}</Link>}</div>
      </section>
      {r.status === 'checked_in' && hasPermission(role,'reservation.check_out') && <form action={changeReservationStatus} className="space-y-2 rounded-xl border p-3"><p className="text-sm">{balance.open_cents < 0 ? s.credit : balance.open_cents === 0 && !needsBillingReview ? s.ready : s.review}</p><input type="hidden" name="id" value={r.id}/><input type="hidden" name="status" value="checked_out"/><input type="hidden" name="return_to" value={accountUrl}/><SubmitButton disabled={!canCompleteDeskCheckout({status:r.status,balance,billingReview:needsBillingReview,fiscalPending:Boolean(fiscalPending)})}>{s.checkOut}</SubmitButton></form>}
    </>}
    <Link className={link} href={`/reservations?selected=${r.id}&tab=info`}>{s.details}</Link>
  </DeskDialog>;
}
