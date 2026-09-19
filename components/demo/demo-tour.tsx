"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AppLanguage } from "@/lib/i18n";

type Section = "dashboard" | "reception" | "reservations" | "rooms" | "housekeeping" | "finance" | "rates";
type RelativeDay = "today" | "tomorrow" | "minus1" | "minus2" | "minus3" | "plus2" | "plus3" | "plus4";
type DemoReservation = {
  id: string;
  room: string;
  guest: string;
  arrival: RelativeDay;
  departure: RelativeDay;
  status: "arrival" | "in_house" | "departure" | "confirmed";
  amount: number;
};
const NAV: Section[] = ["dashboard", "reception", "reservations", "rooms", "housekeeping", "finance", "rates"];
const RESERVATIONS: DemoReservation[] = [
  { id: "D-2401", room: "101", guest: "Anna Beispiel", arrival: "today", departure: "plus3", status: "arrival", amount: 540 },
  { id: "D-2402", room: "102", guest: "Max Muster", arrival: "minus2", departure: "plus2", status: "in_house", amount: 720 },
  { id: "D-2403", room: "105", guest: "Lena Beispiel", arrival: "minus3", departure: "today", status: "departure", amount: 390 },
  { id: "D-2404", room: "201", guest: "Mia Muster", arrival: "tomorrow", departure: "plus4", status: "confirmed", amount: 620 },
  { id: "D-2405", room: "203", guest: "Jonas Beispiel", arrival: "minus1", departure: "plus3", status: "in_house", amount: 860 },
  { id: "D-2406", room: "205", guest: "Eva Muster", arrival: "today", departure: "plus2", status: "arrival", amount: 360 },
];
const ROOMS = [
  { number: "101", kind: "Standard", status: "arrival" },
  { number: "102", kind: "Standard", status: "occupied" },
  { number: "103", kind: "Standard", status: "free" },
  { number: "104", kind: "Standard", status: "free" },
  { number: "105", kind: "Standard", status: "departure" },
  { number: "106", kind: "Standard", status: "cleaning" },
  { number: "201", kind: "Deluxe", status: "free" },
  { number: "202", kind: "Deluxe", status: "free" },
  { number: "203", kind: "Deluxe", status: "occupied" },
  { number: "204", kind: "Deluxe", status: "cleaning" },
  { number: "205", kind: "Suite", status: "arrival" },
  { number: "206", kind: "Suite", status: "free" },
] as const;

const COPY = {
  de: {
    menu: { dashboard: "Dashboard", reception: "Rezeption", reservations: "Reservierungen", rooms: "Zimmerplan", housekeeping: "Housekeeping", finance: "Finanzen", rates: "Preisverwaltung" },
    subtitle: "Hotelbetrieb auf einen Blick", hotel: "MeinHotel Musterhaus", demo: "ÖFFENTLICHE DEMO", description: "Fiktive Beispieldaten · keine Anmeldung · keine Änderungen an echten Hotel- oder Gästedaten.",
    signIn: "Zum echten PMS-Login", reset: "Zur Übersicht", search: "Reservierung oder Zimmer suchen", arrival: "Anreise", in_house: "Im Haus", departure: "Abreise", confirmed: "Bestätigt",
    occupied: "Belegt", free: "Frei", cleaning: "Reinigung", today: "Heute", tomorrow: "Morgen", minus2: "Vor 2 Tagen", minus3: "Vor 3 Tagen", minus1: "Gestern", plus2: "In 2 Tagen", plus3: "In 3 Tagen", plus4: "In 4 Tagen",
    occupancy: "Belegung", arriving: "Anreisen", departing: "Abreisen", available: "Freie Zimmer", room: "Zimmer", guest: "Gast", status: "Status", stay: "Aufenthalt", amount: "Betrag",
    section: "Bereich erkunden", overview: "Tagesübersicht", nextGuests: "Anstehende Gäste", operational: "Zimmer & Aufgaben", booked: "Reservierungen", revenue: "Beispielumsatz", invoices: "Rechnungen", payments: "Zahlungen", rate: "Preis pro Nacht",
    date: "Datum", roomType: "Kategorie", guestDetails: "Reservierungsdetails", close: "Schließen", example: "Beispieldatensatz", noMatch: "Keine passenden Beispielreservierungen.", view: "Details ansehen",
    readOnly: "Demo-Modus · Nur ansehen", noActions: "Diese Vorschau simuliert eine Hotelumgebung. Buchungen, Zahlungen und Änderungen werden nicht gespeichert.",
    clean: "Sauber", inspect: "Kontrolle", dirty: "Zu reinigen", next: "Nächster Schritt", notice: "Echte Buchungen und Gäste sind ausschließlich nach Anmeldung im geschützten PMS zugänglich.",
    tour: "Die Module in der linken Navigation sind anklickbar.", total: "Gesamt", balance: "Offener Betrag", quick: "Demo-Bereiche"
  },
  en: {
    menu: { dashboard: "Dashboard", reception: "Reception", reservations: "Reservations", rooms: "Room rack", housekeeping: "Housekeeping", finance: "Finance", rates: "Rate management" },
    subtitle: "Hotel operations at a glance", hotel: "MeinHotel Sample House", demo: "PUBLIC DEMO", description: "Fictional sample data · no sign-in · no changes to real hotel or guest data.",
    signIn: "Real PMS sign-in", reset: "Overview", search: "Find reservation or room", arrival: "Arrival", in_house: "In house", departure: "Departure", confirmed: "Confirmed",
    occupied: "Occupied", free: "Available", cleaning: "Cleaning", today: "Today", tomorrow: "Tomorrow", minus2: "2 days ago", minus3: "3 days ago", minus1: "Yesterday", plus2: "In 2 days", plus3: "In 3 days", plus4: "In 4 days",
    occupancy: "Occupancy", arriving: "Arrivals", departing: "Departures", available: "Free rooms", room: "Room", guest: "Guest", status: "Status", stay: "Stay", amount: "Amount",
    section: "Explore module", overview: "Daily overview", nextGuests: "Upcoming guests", operational: "Rooms & tasks", booked: "Reservations", revenue: "Sample revenue", invoices: "Invoices", payments: "Payments", rate: "Price per night",
    date: "Date", roomType: "Category", guestDetails: "Reservation details", close: "Close", example: "Sample record", noMatch: "No matching sample reservations.", view: "View details",
    readOnly: "Demo mode · View only", noActions: "This preview simulates a hotel environment. Bookings, payments and edits are not saved.",
    clean: "Clean", inspect: "Inspection", dirty: "Needs cleaning", next: "Next step", notice: "Real bookings and guests are accessible only after signing in to the protected PMS.",
    tour: "Use the navigation on the left to explore modules.", total: "Total", balance: "Outstanding balance", quick: "Demo sections"
  },
  tr: {
    menu: { dashboard: "Genel Bakış", reception: "Resepsiyon", reservations: "Rezervasyonlar", rooms: "Oda Planı", housekeeping: "Kat Hizmetleri", finance: "Finans", rates: "Fiyat Yönetimi" },
    subtitle: "Otel operasyonları tek ekranda", hotel: "MeinHotel Örnek Otel", demo: "HERKESE AÇIK DEMO", description: "Tamamen örnek veriler · giriş gerekmez · gerçek otel veya misafir verileri değişmez.",
    signIn: "Gerçek PMS girişi", reset: "Genel bakış", search: "Rezervasyon veya oda ara", arrival: "Giriş", in_house: "Konaklıyor", departure: "Çıkış", confirmed: "Onaylandı",
    occupied: "Dolu", free: "Müsait", cleaning: "Temizlik", today: "Bugün", tomorrow: "Yarın", minus2: "2 gün önce", minus3: "3 gün önce", minus1: "Dün", plus2: "2 gün sonra", plus3: "3 gün sonra", plus4: "4 gün sonra",
    occupancy: "Doluluk", arriving: "Girişler", departing: "Çıkışlar", available: "Müsait oda", room: "Oda", guest: "Misafir", status: "Durum", stay: "Konaklama", amount: "Tutar",
    section: "Modülü incele", overview: "Günlük özet", nextGuests: "Yaklaşan misafirler", operational: "Odalar ve görevler", booked: "Rezervasyonlar", revenue: "Örnek ciro", invoices: "Faturalar", payments: "Ödemeler", rate: "Gecelik fiyat",
    date: "Tarih", roomType: "Kategori", guestDetails: "Rezervasyon detayları", close: "Kapat", example: "Örnek kayıt", noMatch: "Eşleşen örnek rezervasyon bulunamadı.", view: "Detayları göster",
    readOnly: "Demo modu · Sadece görüntüleme", noActions: "Bu önizleme örnek bir oteli simüle eder. Rezervasyon, ödeme ve değişiklikler kaydedilmez.",
    clean: "Temiz", inspect: "Kontrol", dirty: "Temizlenecek", next: "Sonraki adım", notice: "Gerçek rezervasyon ve misafir verilerine yalnızca korumalı PMS'ye giriş yapılarak erişilebilir.",
    tour: "Soldaki menüden modüller arasında gezebilirsiniz.", total: "Toplam", balance: "Açık bakiye", quick: "Demo bölümleri"
  },
} as const;

const sectionGlyph: Record<Section, string> = {
  dashboard: "▦", reception: "◫", reservations: "▤", rooms: "▧",
  housekeeping: "✦", finance: "€", rates: "↗",
};
const statusColors: Record<string, string> = {
  arrival: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  in_house: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  departure: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  confirmed: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  free: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  occupied: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  cleaning: "bg-amber-500/15 text-amber-300 border-amber-500/30",
};
const panel = "rounded-2xl border border-slate-700/70 bg-[#151e2d] p-4 sm:p-5";
const small = "text-xs font-semibold uppercase tracking-[0.16em] text-slate-400";

export function DemoTour({ initialLanguage }: { initialLanguage: AppLanguage }) {
  const [lang, setLang] = useState<AppLanguage>(initialLanguage);
  const [section, setSection] = useState<Section>("dashboard");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<DemoReservation | null>(null);
  const [today, setToday] = useState("");
  const t = COPY[lang];
  const money = (value: number) => new Intl.NumberFormat(lang === "tr" ? "tr-TR" : lang === "en" ? "en-GB" : "de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(value);
  const status = (s: DemoReservation["status"]) => t[s];
  const filtered = RESERVATIONS.filter((r) => (r.id + " " + r.guest + " " + r.room).toLowerCase().includes(query.toLowerCase().trim()));
  useEffect(() => {
    setToday(new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : lang === "en" ? "en-GB" : "de-DE", { dateStyle: "full" }).format(new Date()));
  }, [lang]);

  function navTo(next: Section) {
    setSelected(null);
    setQuery("");
    setSection(next);
  }
  function pill(name: string, tone: string) {
    return <span className={"inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold " + (statusColors[tone] || statusColors.confirmed)}>{name}</span>;
  }
  function bookingTable(rows: DemoReservation[]) {
    return <div className="overflow-x-auto rounded-xl border border-slate-700/60">
      <table className="w-full min-w-[650px] text-left text-sm">
        <thead className="bg-slate-800/70 text-xs uppercase tracking-wide text-slate-400"><tr>
          <th className="px-4 py-3">{t.guest}</th><th className="px-4 py-3">{t.room}</th><th className="px-4 py-3">{t.stay}</th><th className="px-4 py-3">{t.status}</th><th className="px-4 py-3">{t.amount}</th><th className="px-4 py-3">{t.view}</th>
        </tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t border-slate-700/60 text-slate-200">
          <td className="px-4 py-3"><span className="font-semibold">{r.guest}</span><span className="block text-xs text-slate-500">{r.id}</span></td>
          <td className="px-4 py-3">{r.room}</td><td className="px-4 py-3 text-xs text-slate-400">{t[r.arrival]} → {t[r.departure]}</td>
          <td className="px-4 py-3">{pill(status(r.status), r.status)}</td><td className="px-4 py-3">{money(r.amount)}</td>
          <td className="px-4 py-3"><button type="button" onClick={() => setSelected(r)} className="rounded-lg border border-slate-600 px-3 py-2 text-xs text-slate-100 hover:border-indigo-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400">{t.view}</button></td>
        </tr>)}</tbody>
      </table>
      {rows.length === 0 ? <p className="p-4 text-slate-400">{t.noMatch}</p> : null}
    </div>;
  }
  const occupied = ROOMS.filter((r) => r.status === "occupied").length;
  const free = ROOMS.filter((r) => r.status === "free").length;
  const todayArrivals = RESERVATIONS.filter((r) => r.status === "arrival").length;
  const todayDepartures = RESERVATIONS.filter((r) => r.status === "departure").length;
  const kpis = [
    { label: t.occupancy, value: Math.round(occupied / ROOMS.length * 100) + "%", note: occupied + " / " + ROOMS.length, glyph: "▦" },
    { label: t.arriving, value: String(todayArrivals), note: t.today, glyph: "↘" },
    { label: t.departing, value: String(todayDepartures), note: t.today, glyph: "↗" },
    { label: t.available, value: String(free), note: "12 " + t.room.toLowerCase(), glyph: "◫" },
  ];

  return <div className="demo-root min-h-screen bg-[#090f19] text-slate-100 antialiased">
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0e1521]/95 px-4 py-3 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-xl font-black text-indigo-300">M</div>
        <div><p className="text-base font-bold tracking-tight">MeinHotel <span className="text-indigo-300">PMS</span></p><p className="text-[11px] text-slate-400">{t.hotel}</p></div>
        <span className="hidden rounded-full border border-amber-400/40 bg-amber-300/10 px-3 py-1 text-[10px] font-bold tracking-wider text-amber-200 sm:inline">{t.demo}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2"><div className="flex rounded-lg border border-slate-700 p-0.5" aria-label="Language">{(["de", "en", "tr"] as const).map((code) => <button type="button" key={code} onClick={() => setLang(code)} aria-pressed={lang === code} className={"rounded-md px-2.5 py-1.5 text-xs font-semibold uppercase " + (lang === code ? "bg-indigo-500 text-white" : "text-slate-400 hover:text-white")}>{code}</button>)}</div>
        <Link href="/login" className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800">{t.signIn}</Link>
      </div>
    </header>
    <div className="mx-auto flex max-w-[1650px] flex-col lg:min-h-[calc(100vh-69px)] lg:flex-row">
      <aside className="border-b border-slate-800 bg-[#0e1521] p-3 lg:w-[235px] lg:shrink-0 lg:border-b-0 lg:border-r lg:p-4">
        <p className={"mb-3 hidden lg:block " + small}>{t.quick}</p>
        <nav aria-label={t.quick} className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {NAV.map((item) => <button key={item} type="button" onClick={() => navTo(item)} aria-current={section === item ? "page" : undefined} className={"flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 lg:w-full " + (section === item ? "bg-indigo-500/20 text-indigo-200" : "text-slate-400 hover:bg-slate-800 hover:text-white")}><span aria-hidden="true" className="w-5 text-center text-lg">{sectionGlyph[item]}</span>{t.menu[item]}</button>)}
        </nav>
        <div className="mt-8 hidden rounded-xl border border-indigo-400/20 bg-indigo-400/10 p-3 text-xs leading-relaxed text-indigo-100 lg:block">{t.noActions}</div>
      </aside>
      <main className="min-w-0 flex-1 space-y-5 p-4 pb-10 sm:p-6 lg:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className={"mb-2 " + small}>{t.demo} / {t.readOnly}</div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t.menu[section]}</h1><p className="mt-1 text-sm text-slate-400">{section === "dashboard" ? t.subtitle : t.description}</p></div><span className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-400">{today || t.today}</span></div>
        <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-sm text-amber-100"><span className="font-bold">{t.readOnly}.</span> {t.description}</div>
        {section === "dashboard" ? <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{kpis.map((k) => <div key={k.label} className={panel}><div className="flex justify-between text-sm text-slate-400"><span>{k.label}</span><span className="text-xl text-indigo-300">{k.glyph}</span></div><p className="mt-3 text-3xl font-bold">{k.value}</p><p className="mt-1 text-xs text-slate-500">{k.note}</p></div>)}</div>
          <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]"><section className={panel}><h2 className="mb-4 font-semibold">{t.nextGuests}</h2>{bookingTable(RESERVATIONS.filter((r) => r.status === "arrival" || r.status === "departure").slice(0, 3))}<button onClick={() => navTo("reservations")} className="mt-4 text-sm font-semibold text-indigo-300 hover:text-indigo-100">{t.menu.reservations} →</button></section>
            <section className={panel}><h2 className="mb-4 font-semibold">{t.operational}</h2><div className="space-y-4">{[{name:t.occupied,n:occupied,color:"bg-blue-400"},{name:t.available,n:free,color:"bg-emerald-400"},{name:t.cleaning,n:2,color:"bg-amber-400"}].map((x) => <div key={x.name}><div className="mb-1 flex justify-between text-sm"><span className="text-slate-400">{x.name}</span><b>{x.n}</b></div><div className="h-2 rounded-full bg-slate-800"><div className={"h-2 rounded-full " + x.color} style={{width: (x.n / 12 * 100) + "%"}} /></div></div>)}</div><button onClick={() => navTo("rooms")} className="mt-5 text-sm font-semibold text-indigo-300 hover:text-indigo-100">{t.menu.rooms} →</button></section></div>
        </> : null}
        {section === "reception" || section === "reservations" ? <section className={panel}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{section === "reception" ? t.overview : t.booked}</h2><label className="text-xs text-slate-400">{t.search}<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} className="mt-1 block w-full rounded-lg border border-slate-600 bg-[#0d1521] px-3 py-2 text-sm text-white outline-none focus:border-indigo-400 sm:w-64" /></label></div>{bookingTable(filtered)}</section> : null}
        {section === "rooms" || section === "housekeeping" ? <section className={panel}><h2 className="mb-4 font-semibold">{t.menu[section]} · 12 {t.room.toLowerCase()}</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{ROOMS.map((r) => <div key={r.number} className="rounded-xl border border-slate-700 bg-[#0d1521] p-4"><p className="text-xs text-slate-500">{r.kind}</p><p className="my-2 text-2xl font-bold">{r.number}</p>{pill(r.status === "occupied" ? t.occupied : r.status === "free" ? t.free : r.status === "cleaning" ? t.dirty : t[r.status], r.status)}{section === "housekeeping" ? <p className="mt-2 text-xs text-slate-500">{r.status === "cleaning" ? t.dirty : r.status === "free" ? t.clean : t.inspect}</p> : null}</div>)}</div></section> : null}
        {section === "finance" ? <div className="grid gap-4 md:grid-cols-3">{[{title:t.revenue,value:money(3490),sub:t.today},{title:t.invoices,value:"6",sub:money(3490)},{title:t.payments,value:money(2740),sub:t.balance + ": " + money(750)}].map((x) => <section key={x.title} className={panel}><p className="text-sm text-slate-400">{x.title}</p><p className="my-3 text-3xl font-bold">{x.value}</p><p className="text-xs text-slate-500">{x.sub}</p></section>)}<section className={panel + " md:col-span-3"}><h2 className="mb-4 font-semibold">{t.invoices} · {t.example}</h2>{bookingTable(RESERVATIONS.slice(0, 3))}</section></div> : null}
        {section === "rates" ? <section className={panel}><h2 className="mb-4 font-semibold">{t.rate} · {t.example}</h2><div className="grid gap-3 sm:grid-cols-3">{[{name:"Standard",price:140},{name:"Deluxe",price:190},{name:"Suite",price:290}].map((x) => <div key={x.name} className="rounded-xl border border-slate-700 bg-[#0d1521] p-5"><p className="text-sm text-slate-400">{x.name}</p><p className="mt-3 text-3xl font-bold">{money(x.price)}</p><p className="mt-1 text-xs text-slate-500">{t.rate}</p></div>)}</div></section> : null}
        <p className="border-t border-slate-800 pt-4 text-xs leading-relaxed text-slate-500">{t.noActions} {t.notice}</p>
      </main>
    </div>
    {selected ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setSelected(null)}>
      <div role="dialog" aria-modal="true" aria-labelledby="demo-reservation-title" onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-600 bg-[#151e2d] p-6 shadow-2xl"><div className="flex items-start justify-between gap-3"><div><p className={small}>{t.example} · {selected.id}</p><h2 id="demo-reservation-title" className="mt-2 text-xl font-bold">{t.guestDetails}</h2></div><button type="button" aria-label={t.close} onClick={() => setSelected(null)} className="rounded-lg border border-slate-600 px-3 py-2 text-sm hover:bg-slate-800">{t.close}</button></div>
        <dl className="mt-5 space-y-3 text-sm">{[[t.guest,selected.guest],[t.room,selected.room],[t.stay,t[selected.arrival] + " → " + t[selected.departure]],[t.status,status(selected.status)],[t.total,money(selected.amount)]].map(([label,value]) => <div key={label} className="flex justify-between gap-3 border-b border-slate-700/60 pb-2"><dt className="text-slate-400">{label}</dt><dd className="font-medium">{value}</dd></div>)}</dl><p className="mt-5 text-xs text-amber-200">{t.noActions}</p></div>
    </div> : null}
  </div>;
}
