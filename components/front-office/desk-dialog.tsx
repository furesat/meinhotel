'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAppLanguage } from '@/components/i18n/language-context';
import { deskStrings } from '@/lib/front-office/desk-i18n';

export function DeskDialog({ children, title, returnTo, reservationId, reviewId, sections = [] }: { children: ReactNode; title: string; returnTo: string; reservationId: string; reviewId?: string; sections?: ('charge' | 'payment' | 'invoices')[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const language = useAppLanguage();
  const s = deskStrings[language];
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    const online = () => setOffline(!navigator.onLine);
    online(); window.addEventListener('online', online); window.addEventListener('offline', online);
    return () => {
      dialog?.close();
      const opener = document.querySelector<HTMLElement>(`[data-desk-reservation="${reservationId}"]`);
      (opener ?? previous)?.focus();
      window.removeEventListener('online', online); window.removeEventListener('offline', online);
    };
  }, [reservationId]);
  const focusSection = (id: string) => {
    const section = ref.current?.querySelector<HTMLElement>(`#desk-${id}`);
    if (section?.tagName === 'DETAILS') (section as HTMLDetailsElement).open = true;
    section?.scrollIntoView({block:'start'});
    section?.querySelector<HTMLElement>('input:not([type=hidden]):not(:disabled),button:not(:disabled),a')?.focus({preventScroll:true});
  };
  useEffect(() => {
    if (!reviewId) return;
    const review=ref.current?.querySelector<HTMLElement>('#desk-invoice-review');
    review?.scrollIntoView({block:'start'}); review?.focus({preventScroll:true});
  },[reviewId]);
  const sectionLabels = {charge: `F2 · ${s.extra}`, payment: `F3 · ${s.payment}`, invoices: `F4 · ${s.invoices}`};
  return <dialog ref={ref} aria-labelledby="desk-account-title" onCancel={e => {e.preventDefault(); router.replace(returnTo, {scroll: false});}}
    onKeyDown={e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return;
      const target = {F2:'charge', F3:'payment', F4:'invoices'}[e.key];
      if (target) { e.preventDefault(); e.stopPropagation(); focusSection(target); }

    }} className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-full max-w-2xl overflow-y-auto border-l border-[var(--pms-border)] bg-[var(--pms-panel)] p-0 text-[var(--pms-text)] shadow-2xl backdrop:bg-black/40">
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-[var(--pms-border)] bg-[var(--pms-panel)] p-3">
      <div className="min-w-0 flex-1"><p className="text-xs text-[var(--pms-text-dim)]">{s.account}</p><h2 id="desk-account-title" className="truncate text-lg font-bold">{title}</h2></div>
      <button type="button" className="rounded-lg border px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2" onClick={() => router.refresh()}>{s.refresh}</button>
      <button autoFocus type="button" className="rounded-lg border px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2" onClick={() => router.replace(returnTo, {scroll:false})}>{s.close} · Esc</button>
      {sections.length > 0 && <nav aria-label={s.account} className="flex w-full flex-wrap gap-1">
        {sections.map(id => <button key={id} type="button" disabled={offline} className="rounded-lg border px-2 py-1.5 text-xs font-semibold hover:bg-[var(--pms-card2)] focus-visible:outline focus-visible:outline-2 disabled:opacity-50" onClick={() => focusSection(id)}>{sectionLabels[id]}</button>)}
      </nav>}
    </header>
    {offline && <p role="alert" className="bg-red-100 p-3 text-sm text-red-900">{s.offline}</p>}
    <fieldset disabled={offline} className="min-w-0 space-y-3 p-3">{children}</fieldset>
  </dialog>;
}
