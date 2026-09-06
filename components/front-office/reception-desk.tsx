'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAppLanguage } from '@/components/i18n/language-context';
import { useCurrentRole } from '@/components/auth/current-role';
import { hasPermission } from '@/lib/auth/permissions';
import { deskStrings } from '@/lib/front-office/desk-i18n';
import { deskFilters, deskMatches, searchDesk, type DeskFilter } from '@/lib/front-office/desk';
import { guestDisplayName, type FrontOfficeReservation } from '@/lib/front-office/metrics';
import { useRealtimeSync } from '@/lib/supabase/use-realtime-sync';

const button = 'rounded-lg border border-[var(--pms-border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--pms-card2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500';
export function ReceptionDesk({ reservations, today, hotelId, children }: { reservations: FrontOfficeReservation[]; today: string; hotelId: string; children: ReactNode }) {
  const language = useAppLanguage();
  const s = deskStrings[language];
  const role = useCurrentRole();
  const router = useRouter();
  const params = useSearchParams();
  const [planner, setPlanner] = useState(false);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const filter = deskFilters.includes(params.get('filter') as DeskFilter) ? params.get('filter') as DeskFilter : 'today';
  const rows = useMemo(() => searchDesk(reservations, query, filter, today), [reservations, query, filter, today]);
  useRealtimeSync({hotelId, enabled: !planner, tables: ['reservations', 'reservation_guests', 'rooms', 'payments', 'folio_entries', 'invoices']});
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault(); setPlanner(false); requestAnimationFrame(() => input.current?.focus());
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
  return <section className="min-w-0 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-panel)] text-[var(--pms-text)]">
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--pms-border)] p-3">
      <h1 className="mr-auto text-lg font-bold">{s.title} <span className="ml-2 text-xs font-normal tabular-nums">{today}</span></h1>
      {hasPermission(role, 'reservation.create') && <Link className={button + ' bg-blue-600 text-white'} href="/reservations?selected=new">+ {s.newReservation}</Link>}
      {hasPermission(role, 'payment.read') && <Link className={button} href="/front-cash">{s.cash} · F7</Link>}
      <button className={button} aria-pressed={planner} onClick={() => setPlanner(!planner)}>{planner ? s.title : s.planner}</button>
      <button className={button} onClick={() => router.refresh()}>{s.refresh}</button>
    </header>
    {planner ? children : <>
      <div className="space-y-2 p-3">
        <label className="flex items-center gap-2">
          <span className="sr-only">{s.search}</span>
          <input ref={input} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={s.search} onKeyDown={e => {
            if (e.key === 'Enter' && rows.length) { e.preventDefault(); router.push(`/reception?filter=${filter}&selected=${rows[0].id}`, {scroll: false}); }
            if (e.key === 'Escape') setQuery('');
          }} className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500" />
          <kbd className="hidden text-xs sm:block">Ctrl+Shift+F</kbd>
        </label>
        <div className="flex flex-wrap gap-2" aria-label={s.title}>
          {deskFilters.map(f => <Link key={f} href={`/reception?filter=${f}`} onClick={() => setQuery('')} scroll={false} aria-current={!query && f === filter ? 'page' : undefined} className={button + (!query && f === filter ? ' bg-blue-600 text-white' : '')}>{s[f]} <span className="ml-1 tabular-nums">{reservations.filter(r => deskMatches(r, f, today)).length}</span></Link>)}
        </div>
        <p className="text-xs text-[var(--pms-text-dim)]">{s.scope} <Link href="/reservations" className="underline">{s.directory}</Link></p>
      </div>
      <div className="max-h-[calc(100dvh-20rem)] min-h-40 overflow-auto">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-[var(--pms-card2)] text-xs"><tr>{[s.room,s.guest,s.stay,s.status,s.account].map(h => <th key={h} scope="col" className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{rows.map(r => <tr key={r.id} className="border-t border-[var(--pms-border)] hover:bg-[var(--pms-card2)]">
            <td className="px-3 py-2 text-base font-bold tabular-nums">{r.rooms?.number ?? s.noRoom}</td>
            <td className="px-3 py-2"><Link data-desk-reservation={r.id} className="font-semibold underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500" href={`/reception?filter=${filter}&selected=${r.id}`} scroll={false}>{guestDisplayName(r.guests)}</Link><span className="ml-2 text-xs text-[var(--pms-text-dim)]">{r.id.slice(0,8)}</span>{(r.guests?.internal_warning || r.guests?.blacklist || r.notes) && <p className="max-w-md truncate text-xs text-amber-700">{s.warning}: {r.guests?.internal_warning || r.notes || s.review}</p>}</td>
            <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">{r.check_in}<br/>{r.check_out}</td>
            <td className="px-3 py-2"><span className={'rounded px-2 py-1 text-xs font-semibold ' + (r.status === 'checked_in' ? r.check_out <= today ? 'bg-amber-100 text-amber-900' : 'bg-blue-100 text-blue-900' : 'bg-slate-100 text-slate-700')}>{s.states[r.status]}</span></td>
            <td className="px-3 py-2"><Link className={button + ' inline-block whitespace-nowrap'} href={`/reception?filter=${filter}&selected=${r.id}`} scroll={false}>{s.open}</Link></td>
          </tr>)}</tbody>
        </table>
        {!rows.length && <p role="status" className="p-8 text-center text-sm">{s.empty}</p>}
      </div>
    </>}
  </section>;
}
