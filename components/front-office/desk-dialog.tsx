'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAppLanguage } from '@/components/i18n/language-context';
import { deskStrings } from '@/lib/front-office/desk-i18n';

export function DeskDialog({ children, title, returnTo, reservationId }: { children: ReactNode; title: string; returnTo: string; reservationId: string }) {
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
  return <dialog ref={ref} aria-labelledby="desk-account-title" onCancel={e => {e.preventDefault(); router.replace(returnTo, {scroll: false});}}
    onKeyDown={e => {
      if (e.key === 'F3' || e.key === 'F4') {
        e.preventDefault(); e.stopPropagation();
        const section = ref.current?.querySelector<HTMLElement>(e.key === 'F3' ? '#desk-payment' : '#desk-invoices');
        section?.scrollIntoView({block:'nearest'}); section?.querySelector<HTMLElement>('input:not([type=hidden]),button,a')?.focus();
      }
    }} className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-full max-w-2xl overflow-y-auto border-l border-[var(--pms-border)] bg-[var(--pms-panel)] p-0 text-[var(--pms-text)] shadow-2xl backdrop:bg-black/40">
    <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-[var(--pms-border)] bg-[var(--pms-panel)] p-3">
      <div className="min-w-0 flex-1"><p className="text-xs text-[var(--pms-text-dim)]">{s.account}</p><h2 id="desk-account-title" className="truncate text-lg font-bold">{title}</h2></div>
      <button type="button" className="rounded-lg border px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2" onClick={() => router.refresh()}>{s.refresh}</button>
      <button autoFocus type="button" className="rounded-lg border px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2" onClick={() => router.replace(returnTo, {scroll:false})}>{s.close} · Esc</button>
    </header>
    {offline && <p role="alert" className="bg-red-100 p-3 text-sm text-red-900">{s.offline}</p>}
    <fieldset disabled={offline} className="min-w-0 space-y-3 p-3">{children}</fieldset>
  </dialog>;
}
