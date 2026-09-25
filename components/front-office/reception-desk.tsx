'use client';
import Link from 'next/link';
import { searchDeskStays } from '@/server/actions/desk-search';
import { useDeskSearch } from '@/lib/front-office/use-desk-search';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAppLanguage } from '@/components/i18n/language-context';
import { useCurrentRole } from '@/components/auth/current-role';
import { hasPermission } from '@/lib/auth/permissions';
import { deskStrings } from '@/lib/front-office/desk-i18n';
import { deskFilters, deskMatches, searchDesk, stayAlert, type DeskFilter, type StayAlert } from '@/lib/front-office/desk';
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
  const [query, setQueryValue] = useState('');
  const [allDates,setAllDates] = useState(true);
  const [offset,setOffset] = useState(0);
  const setQuery=(value:string)=>{setOffset(0);setQueryValue(value);};
  const searchScope=useMemo(()=>({hotelId,reservations}),[hotelId,reservations]);
  const remote=useDeskSearch(query,offset,allDates,searchDeskStays,searchScope);
  const input = useRef<HTMLInputElement>(null);
  const filter = deskFilters.includes(params.get('filter') as DeskFilter) ? params.get('filter') as DeskFilter : 'today';
  const localRows = useMemo(() => searchDesk(reservations, query, filter, today), [reservations, query, filter, today]);
  const globalSearch=allDates && Boolean(query.trim());
  const rows=globalSearch ? remote.rows : localRows;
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
          <input ref={input} type="search" maxLength={120} value={query} onChange={e => setQuery(e.target.value)} placeholder={s.search} onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && rows.length) { e.preventDefault(); router.push(`/reception?filter=${filter}&selected=${rows[0].id}`, {scroll: false}); }
            if (e.key === 'Escape') setQuery('');
          }} className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500" />
          <kbd className="hidden text-xs sm:block">Ctrl+Shift+F</kbd>
        </label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={allDates} onChange={e=>{setAllDates(e.target.checked);setOffset(0);}}/>{s.allDates}</label>
        <div className="flex flex-wrap gap-2" aria-label={s.title}>
          {deskFilters.map(f => <Link key={f} href={`/reception?filter=${f}`} onClick={() => setQuery('')} scroll={false} aria-current={!query && f === filter ? 'page' : undefined} className={button + (!query && f === filter ? ' bg-blue-600 text-white' : '')}>{s[f]} <span className="ml-1 tabular-nums">{reservations.filter(r => deskMatches(r, f, today)).length}</span></Link>)}
        </div>
        <p className="text-xs text-[var(--pms-text-dim)]">{allDates ? s.allDates : s.scope} <Link href="/reservations" className="underline">{s.directory}</Link></p>
      </div>
      {globalSearch && <div className="flex items-center justify-between gap-2 px-3 pb-2 text-sm">
        <p role={remote.error ? 'alert' : 'status'}>{remote.loading ? s.searching : remote.error ? s.searchFailed : `${offset + (rows.length ? 1 : 0)}–${offset+rows.length}`}</p>
        <div className="flex gap-2"><button className={button} disabled={!offset || remote.loading} onClick={()=>setOffset(Math.max(0,offset-50))}>{s.previous}</button><button className={button} disabled={!remote.hasMore || remote.loading} onClick={()=>setOffset(offset+50)}>{s.next}</button></div>
      </div>}
      {/* Phone: one card per stay (the table needs horizontal scrolling there). */}
      <ul className="space-y-2 px-3 pb-3 sm:hidden">
        {rows.map(r => {
          const alert = stayAlert(r, today);
          return <li key={r.id}>
            <Link data-desk-reservation={r.id} href={`/reception?filter=${filter}&selected=${r.id}`} scroll={false} className={'block rounded-xl border p-3 active:bg-[var(--pms-card2)] ' + (alert?.kind === 'overdue' ? 'border-red-300 bg-red-50/60' : alert?.kind === 'missed_arrival' ? 'border-orange-300 bg-orange-50/60' : 'border-[var(--pms-border)]')}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{guestDisplayName(r.guests)}</p>
                  <p className="text-xs tabular-nums text-[var(--pms-text-dim)]">{formatDeskDate(r.check_in)} → {formatDeskDate(r.check_out)} · {s.nights.replace('{n}', String(stayNights(r.check_in, r.check_out)))}</p>
                </div>
                <span className="shrink-0 text-2xl font-bold tabular-nums">{r.rooms?.number ?? '—'}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <StatusPill status={r.status} label={s.states[r.status]} />
                {alert ? <AlertPill alert={alert} s={s} /> : null}
                {!r.rooms?.number ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{s.noRoom}</span> : null}
              </div>
              {(r.guests?.internal_warning || r.guests?.blacklist || r.notes) && <p className="mt-1 truncate text-xs text-amber-700">{s.warning}: {r.guests?.internal_warning || r.notes || s.review}</p>}
            </Link>
          </li>;
        })}
      </ul>
      <div className="hidden max-h-[calc(100dvh-20rem)] min-h-40 overflow-auto sm:block">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-[var(--pms-card2)] text-xs"><tr>{[s.room,s.guest,s.stay,s.status,s.account].map(h => <th key={h} scope="col" className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{rows.map(r => { const alert = stayAlert(r, today); return <tr key={r.id} className="border-t border-[var(--pms-border)] hover:bg-[var(--pms-card2)]">
            <td className="px-3 py-2 text-base font-bold tabular-nums">{r.rooms?.number ?? s.noRoom}</td>
            <td className="px-3 py-2"><Link data-desk-reservation={r.id} className="font-semibold underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500" href={`/reception?filter=${filter}&selected=${r.id}`} scroll={false}>{guestDisplayName(r.guests)}</Link><span className="ml-2 text-xs text-[var(--pms-text-dim)]">{r.id.slice(0,8)}</span>{(r.guests?.internal_warning || r.guests?.blacklist || r.notes) && <p className="max-w-md truncate text-xs text-amber-700">{s.warning}: {r.guests?.internal_warning || r.notes || s.review}</p>}</td>
            <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">{r.check_in}<br/>{r.check_out}</td>
            <td className="px-3 py-2"><div className="flex flex-col items-start gap-1"><StatusPill status={r.status} label={s.states[r.status]} />{alert ? <AlertPill alert={alert} s={s} /> : null}</div></td>
            <td className="px-3 py-2"><Link className={button + ' inline-block whitespace-nowrap'} href={`/reception?filter=${filter}&selected=${r.id}`} scroll={false}>{s.open}</Link></td>
          </tr>; })}</tbody>
        </table>
      </div>
      {!rows.length && !(globalSearch && (remote.loading || remote.error)) && <p role="status" className="p-8 text-center text-sm">{s.empty}</p>}
    </>}
  </section>;
}

function stayNights(checkIn: string, checkOut: string) {
  return Math.max(0, Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000));
}

function formatDeskDate(date: string) {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}.`;
}

function StatusPill({ status, label }: { status: string; label: string }) {
  const tone = status === 'checked_in' ? 'bg-blue-100 text-blue-900' : status === 'confirmed' ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700';
  return <span className={'whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ' + tone}>{label}</span>;
}

function AlertPill({ alert, s }: { alert: Exclude<StayAlert, null>; s: (typeof deskStrings)['tr'] }) {
  if (alert.kind === 'overdue') return <span className="whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{s.overdue.replace('{n}', String(alert.days))}</span>;
  if (alert.kind === 'missed_arrival') return <span className="whitespace-nowrap rounded-full bg-orange-500 px-2 py-0.5 text-xs font-semibold text-white">{s.missedArrival.replace('{n}', String(alert.days))}</span>;
  if (alert.kind === 'departs_today') return <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{s.departsToday}</span>;
  return <span className="whitespace-nowrap rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">{s.arrivesToday}</span>;
}
