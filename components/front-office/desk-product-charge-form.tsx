'use client';

import { translateActionMessage } from "@/lib/messages/action-messages";
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ProductSearchPicker, type PickerProduct } from '@/components/pos/product-search-picker';
import { formatMoneyCents } from '@/lib/invoices/money';
import { deskStrings } from '@/lib/front-office/desk-i18n';
import { getPaymentStrings } from '@/lib/payments/i18n';
import type { AppLanguage } from '@/lib/i18n';

export type DeskChargeProps = {
  reservationId: string;
  today: string;
  currency: string;
  language: AppLanguage;
  products: PickerProduct[];
};
type Result = { ok: true } | { ok: false; error: string };

/** One intent survives RSC refreshes and uncertain responses. Only a confirmed
 * success exposes "another charge"; retries send the exact same payload/token. */
export function DeskProductChargeForm({ reservationId, today, currency, language, products, action }: DeskChargeProps & {
  action: (data: FormData) => Promise<Result>;
}) {
  const router = useRouter();
  const s = deskStrings[language];
  const ff = getPaymentStrings(language).folioForm;
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [date, setDate] = useState(today);
  const [state, setState] = useState<'editing' | 'pending' | 'uncertain' | 'done'>('editing');
  const [error, setError] = useState('');
  const intent = useRef<{ data: FormData; description: string; amount: number; product: PickerProduct } | null>(null);
  const busy = useRef(false);
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (productId) submitRef.current?.focus(); }, [productId]);
  const selected = products.find(p => p.id === productId);
  const submit = async () => {
    if (busy.current || state === 'done') return;
    if (!intent.current) {
      if (!selected) return;
      const data = new FormData();
      data.set('reservation_id', reservationId);
      data.set('product_id', selected.id);
      data.set('quantity', String(quantity));
      data.set('posting_date', date);
      data.set('target_window', 'main');
      data.set('idempotency_key', crypto.randomUUID());
      intent.current = { data, product: {...selected}, description: [selected.code, selected.name].filter(Boolean).join(' · '), amount: Math.round(selected.price_gross_cents * quantity) };
    }
    busy.current = true;
    setState('pending'); setError('');
    try {
      const result = await action(intent.current.data);
      if (!result.ok) { setError(translateActionMessage(result.error, language)); setState('uncertain'); }
      else { setState('done'); router.refresh(); }
    } catch {
      // A missing response is NOT proof the database rolled back. Never issue
      // a fresh key or allow editing the already submitted intent on retry.
      setState('uncertain');
    } finally { busy.current = false; }
  };

  return <form action={submit} className="space-y-2"><PendingCharge label={ff.posting}>
    <fieldset hidden={state === 'done'} disabled={state !== 'editing'} className="min-w-0 space-y-2">
      <ProductSearchPicker products={intent.current ? [intent.current.product] : products} currency={currency} locale={language} productId={productId} quantity={quantity}
        onProductChange={setProductId} onQuantityChange={setQuantity} searchPlaceholder={ff.selectProduct}
        emptyLabel={ff.noProducts} changeProductLabel={ff.changeProduct} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs">{ff.postingDate}<input type="date" required value={date} onChange={e => setDate(e.target.value)} className="h-9 rounded-lg border px-2"/></label>
        {(selected || intent.current) && <output className="font-semibold tabular-nums">{formatMoneyCents(intent.current?.amount ?? Math.round((selected?.price_gross_cents ?? 0) * quantity), currency, language)}</output>}
      </div>
    </fieldset>
    {state === 'uncertain' && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{s.chargeUncertain}{error && <span className="block">{error}</span>}</p>}
    {state === 'done' ? <div className="space-y-2"><p role="status" className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900">{s.chargeSaved} · {intent.current?.description}</p>
      <button type="button" className="rounded-lg border px-3 py-2 text-sm font-medium" onClick={() => { intent.current = null; setProductId(''); setQuantity(1); setDate(today); setState('editing'); }}>{s.anotherCharge}</button>
    </div> : <button ref={submitRef} type="submit" disabled={state === 'pending' || (!intent.current && !selected)} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">{state === 'uncertain' ? s.retryCharge : ff.addProduct}</button>}
  </PendingCharge></form>;
}

function PendingCharge({children, label}: {children: ReactNode; label: string}) {
  const {pending} = useFormStatus();
  return <fieldset disabled={pending} aria-busy={pending} className="min-w-0 space-y-2">
    {pending && <p role="status" className="text-sm">{label}</p>}{children}
  </fieldset>;
}
