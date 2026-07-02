/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Clock,
  CreditCard,
  FileText,
  GlassWater,
  Hotel,
  MoreHorizontal,
  Percent,
  Printer,
  Search,
  Settings,
  ShoppingCart,
  Sofa,
  User,
  Wallet,
  Warehouse,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { BarPosData } from "@/components/pos/bar-pos-types";
import { formatPosMoney, orderTotals } from "@/components/pos/bar-pos-utils";
import { addPosItemFromProductAction, openPosCheckAction, settlePosCheckAction, voidPosCheckAction } from "@/server/actions/pos";

type Section = "Sipariş" | "Masalar" | "Ürün Detayı" | "Oda Hesabı" | "Ödemeler" | "Raporlar" | "Stok" | "Ayarlar";

const sections: { key: Section; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "Sipariş", icon: ShoppingCart },
  { key: "Masalar", icon: Sofa },
  { key: "Ürün Detayı", icon: GlassWater },
  { key: "Oda Hesabı", icon: Hotel },
  { key: "Ödemeler", icon: CreditCard },
  { key: "Raporlar", icon: BarChart3 },
  { key: "Stok", icon: Warehouse },
  { key: "Ayarlar", icon: Settings },
];
const categories = ["Kokteyller", "Şarap", "Bira", "Kahve", "Tatlı", "Atıştırmalık", "Premium", "Soft Drink"];
const gold = "from-[#d8a03a] to-[#f1c66d]";

export function BarPosShell({ data }: { data: BarPosData }) {
  const [section, setSection] = useState<Section>("Sipariş");
  const [category, setCategory] = useState("Kokteyller");
  const selectedProduct = data.products[0];
  const selectedTable = data.tables.find((table) => table.status !== "Boş") ?? data.tables[0] ?? null;
  const totals = useMemo(() => orderTotals(data.orderItems), [data.orderItems]);

  return (
    <main className="min-h-screen overflow-hidden bg-[#080706] text-[#f7f0e2]">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(218,160,58,.20),transparent_36%),linear-gradient(135deg,#0b0b0a_0%,#171410_45%,#060606_100%)]" />
      <div className="absolute inset-x-0 top-0 h-56 bg-[radial-gradient(circle_at_50%_0%,rgba(246,181,73,.22),transparent_55%)] blur-2xl" />
      <div className="relative flex h-screen p-5">
        <div className="flex w-full overflow-hidden rounded-[2rem] border border-[#413625] bg-[#101110]/92 shadow-[0_30px_120px_rgba(0,0,0,.75)] backdrop-blur-xl">
          <PosSidebar active={section} onSelect={setSection} />
          <div className="flex min-w-0 flex-1 flex-col">
            <PosTopBar title={`${data.hotelName || "Aurora Hotel"} Bar POS`} staffName={data.staffName} />
            <div className="min-h-0 flex-1 overflow-hidden p-4">
              {section === "Sipariş" ? <OrderScreen data={data} category={category} setCategory={setCategory} totals={totals} /> : null}
              {section === "Masalar" ? <TablesScreen data={data} selectedTable={selectedTable} /> : null}
              {section === "Ödemeler" ? <PaymentScreen data={data} totals={totals} /> : null}
              {section === "Oda Hesabı" ? <RoomChargeScreen data={data} totals={totals} /> : null}
              {section === "Raporlar" || section === "Stok" || section === "Ayarlar" ? <ReportsScreen data={data} active={section} /> : null}
              {section === "Ürün Detayı" ? <ProductDetail product={selectedProduct} currency={data.currency} /> : null}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function PosSidebar({ active, onSelect }: { active: Section; onSelect: (s: Section) => void }) {
  return (
    <aside className="flex w-[210px] shrink-0 flex-col border-r border-[#302b24] bg-black/25 px-4 py-5">
      <div className="mb-8 px-2 font-serif text-2xl tracking-tight text-[#e7bd70]">Aurora</div>
      <nav className="space-y-2">
        {sections.map(({ key, icon: Icon }) => (
          <button key={key} type="button" onClick={() => onSelect(key)} className={cn("flex h-14 w-full items-center gap-3 rounded-xl border px-4 text-left text-[15px] transition", active === key ? "border-[#a87934] bg-[#3b2d16] text-[#ffd98f] shadow-[inset_0_0_28px_rgba(217,156,55,.15)]" : "border-transparent text-[#d8d2c8] hover:border-[#3a3329] hover:bg-white/5")}>
            <Icon className="h-5 w-5" /> {key}
          </button>
        ))}
      </nav>
      <div className="mt-auto rounded-2xl border border-[#2d2a25] bg-[#111211] p-4 text-xs text-[#a9a199]"><span className="mb-2 inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" /> Sistem Çevrimiçi<br/><span className="text-[#6f6960]">v2.1.0</span></div>
    </aside>
  );
}

function PosTopBar({ title, staffName }: { title: string; staffName: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const time = now ? new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(now) : "--:--";
  const date = now ? new Intl.DateTimeFormat("tr-TR", { dateStyle: "full" }).format(now) : "—";
  return <header className="flex h-[86px] shrink-0 items-center border-b border-[#302b24] bg-[#121312]/90 px-7">
    <h1 className="min-w-[360px] font-serif text-2xl text-[#e7bd70]">{title}</h1>
    <div className="flex flex-1 items-center justify-end gap-3 text-sm">
      <TopChip icon={Clock} main={time} sub={date} />
      <TopChip icon={User} main={staffName} sub="POS" />
      <TopAction icon={Search} label="Ara" /><TopAction icon={FileText} label="Not Ekle" /><TopAction icon={Percent} label="İndirim Onayı" /><TopAction icon={MoreHorizontal} label="Diğer" />
    </div>
  </header>;
}
function TopChip({ icon: Icon, main, sub }: { icon: React.ComponentType<{ className?: string }>; main: string; sub: string }) { return <div className="flex h-12 items-center gap-3 border-l border-[#2f2b25] px-5"><Icon className="h-5 w-5 text-[#d6a85c]"/><div><div>{main}</div><div className="text-[11px] text-[#8d867c]">{sub}</div></div></div>; }
function TopAction({ icon: Icon, label }: { icon: React.ComponentType<{ className?: string }>; label: string }) { return <button className="flex h-12 items-center gap-2 rounded-lg border border-[#2f2b25] bg-white/[.035] px-3 text-xs hover:border-[#9c7338]"><Icon className="h-5 w-5"/>{label}</button>; }
function Panel({ children, className }: { children: React.ReactNode; className?: string }) { return <section className={cn("rounded-2xl border border-[#302b24] bg-[#151615]/90 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]", className)}>{children}</section>; }

function OrderScreen({ data, category, setCategory, totals }: any) {
  const shown = data.products.filter((p: any) => p.category === category);
  return <div className="grid h-full grid-cols-[1fr_390px] gap-4">
    <Panel className="min-w-0 p-4"><div className="mb-4 flex gap-2 overflow-x-auto">{categories.map((c) => <button key={c} onClick={() => setCategory(c)} className={cn("h-12 rounded-xl border px-5 text-sm", c===category ? `border-[#b98a42] bg-gradient-to-br ${gold} text-[#211507]` : "border-[#302b24] bg-black/20 text-[#e8e1d6]")}>{c}</button>)}</div><div className="grid grid-cols-4 gap-3">{shown.length ? shown.map((p: any) => <form key={p.id} action={addPosItemFromProductAction}><input type="hidden" name="check_id" value={data.firstOpenCheckId ?? ""}/><input type="hidden" name="product_id" value={p.id}/><input type="hidden" name="quantity" value="1"/><button type="submit" disabled={!data.firstOpenCheckId} className="group h-[190px] w-full rounded-2xl border border-[#343028] bg-gradient-to-b from-[#20211f] to-[#121312] p-3 text-center shadow-lg hover:border-[#b78942] disabled:cursor-not-allowed disabled:opacity-50"><div className="mx-auto flex h-24 w-28 items-center justify-center rounded-2xl bg-[radial-gradient(circle,#46341b,transparent_68%)] text-6xl transition group-hover:scale-105">{p.icon}</div><div className="mt-2 min-h-10 font-medium">{p.name}</div><div className="text-lg text-[#e7bd70]">{formatPosMoney(p.priceCents, data.currency)}</div></button></form>) : <EmptyState title="Ürün yok" text="Bu kategori için PMS ürün kataloğunda aktif ürün yok." />}</div></Panel>
    <ActiveOrderPanel data={data} totals={totals}/>
  </div>;
}
function ActiveOrderPanel({ data, totals }: any) { return <Panel className="flex min-h-0 flex-col p-4"><div className="mb-3 flex items-center justify-between"><h2 className="text-xl font-semibold">Aktif Sipariş</h2><span className="text-[#e7bd70]">Masa 12</span></div><div className="min-h-0 flex-1 divide-y divide-[#2b2823] overflow-auto">{data.orderItems.length ? data.orderItems.map((it: any) => <div key={it.id} className="flex items-center gap-3 py-3"><div className="text-3xl">{it.icon}</div><div className="min-w-0 flex-1"><div className="truncate font-medium">{it.name}</div><div className="text-xs text-[#9d958b]">{it.note}</div></div><button className="h-8 w-8 rounded bg-white/5">−</button><span>{it.quantity}</span><button className="h-8 w-8 rounded bg-white/5">+</button><div className="w-24 text-right">{formatPosMoney(it.lineGrossCents, data.currency)}</div><X className="h-4 w-4 text-[#8d4b45]"/></div>) : <EmptyState title="Açık sipariş yok" text="Ürün eklemek için önce PMS açık çeki açın." />}</div><Totals totals={totals} currency={data.currency}/><div className="mt-4 grid gap-3"><form action={openPosCheckAction}><input type="hidden" name="outlet_id" value={data.firstOutletId ?? ""}/><input type="hidden" name="table_label" value="Bar POS"/><button type="submit" disabled={!!data.firstOpenCheckId || !data.firstOutletId} className={`h-16 w-full rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507] disabled:cursor-not-allowed disabled:opacity-50`}>✈ {data.firstOpenCheckId ? "Sipariş Açık" : "Çek Aç"}</button></form><div className="grid grid-cols-2 gap-2"><button className="h-12 rounded-xl border border-[#39332a]"><Printer className="mr-2 inline h-5 w-5"/>Yazdır</button><button className="h-12 rounded-xl border border-[#39332a]"><Hotel className="mr-2 inline h-5 w-5"/>Oda Hesabına Ekle</button></div><form action={voidPosCheckAction}><input type="hidden" name="check_id" value={data.firstOpenCheckId ?? ""}/><button type="submit" disabled={!data.firstOpenCheckId} className="h-14 w-full rounded-xl bg-[#65201d] text-[#ffc0b9] disabled:cursor-not-allowed disabled:opacity-50">Siparişi İptal Et</button></form></div></Panel>; }
function Totals({ totals, currency }: any) { return <div className="border-t border-[#2b2823] pt-4 text-sm"><Row l="Ara Toplam" v={formatPosMoney(totals.subtotal,currency)}/><Row l="Servis Ücreti" v={formatPosMoney(totals.service,currency)}/><Row l="KDV" v={formatPosMoney(totals.tax,currency)}/><div className="mt-3 flex items-end justify-between border-t border-[#2b2823] pt-4"><span className="text-xl">Toplam</span><span className="text-3xl text-[#e7bd70]">{formatPosMoney(totals.total,currency)}</span></div></div>; }
function Row({l,v}: {l:string;v:string}) { return <div className="mb-2 flex justify-between text-[#cbc4b8]"><span>{l}</span><span>{v}</span></div>; }
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="col-span-full rounded-2xl border border-dashed border-[#3a3329] bg-black/20 p-8 text-center text-[#b9b0a4]"><div className="text-lg text-[#e7bd70]">{title}</div><p className="mt-2 text-sm">{text}</p></div>; }

function TablesScreen({ data, selectedTable }: any) { if (!selectedTable) return <Panel className="h-full p-8"><EmptyState title="Masa yok" text="PMS ayarlarında aktif POS masası tanımlayın." /></Panel>; return <div className="grid h-full grid-cols-[1fr_390px] gap-4"><Panel className="relative p-5"><div className="mb-4 flex gap-3"><button className="rounded-lg border border-[#b98a42] bg-[#3b2d16] px-8 py-3 text-[#ffd98f]">Salon</button><button className="rounded-lg border border-[#302b24] px-8 py-3">Teras</button><button className="rounded-lg border border-[#302b24] px-8 py-3">VIP Lounge</button><Legend/></div><div className="relative h-[560px] rounded-2xl border border-[#3d3429] bg-[linear-gradient(135deg,rgba(120,92,49,.08),rgba(255,255,255,.02))]"><div className="absolute left-8 top-8 rounded-3xl border border-[#665138] px-16 py-7 text-[#d5a75a]">BAR</div>{data.tables.map((t: any) => <div key={t.id} className={cn("absolute flex h-24 w-24 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-black/40 text-center text-sm shadow-xl", t.status === "Boş" && "border-emerald-500 text-emerald-200", t.status === "Dolu" && "border-red-500 text-red-200", t.status === "Rezerve" && "border-purple-500 text-purple-200", t.status === "Hesap Bekliyor" && "border-amber-400 text-amber-200")} style={{left:`${t.x}%`,top:`${t.y}%`}}><span>{t.name}<br/><small>{t.status}</small></span></div>)}</div></Panel><Panel className="p-5"><h2 className="text-3xl text-[#e7bd70]">{selectedTable.name}</h2><span className="mt-2 inline-block rounded-lg bg-[#3b2d16] px-3 py-1 text-[#ffd98f]">{selectedTable.status}</span><div className="mt-7 space-y-4 text-lg"><Row l="Misafir Sayısı" v={`${selectedTable.capacity} Kişi`}/><Row l="Görevli" v={data.staffName}/><Row l="Açılış Saati" v="20:15"/><Row l="Açık Süre" v="01:27"/><Row l="Toplam Tutar" v={formatPosMoney(selectedTable.totalCents, data.currency)}/></div><h3 className="mt-8 text-lg">Sipariş Özeti</h3>{data.orderItems.slice(0,5).map((i:any)=><Row key={i.id} l={i.name} v={`${i.quantity}  ${formatPosMoney(i.lineGrossCents,data.currency)}`}/>) }<div className="mt-6 grid gap-3"><button className={`h-14 rounded-xl bg-gradient-to-br ${gold} text-[#211507]`}>Siparişi Aç</button><div className="grid grid-cols-2 gap-2"><button className="h-12 rounded-xl border border-[#39332a]">Masayı Taşı</button><button className="h-12 rounded-xl border border-[#39332a]">Birleştir</button><button className="h-12 rounded-xl border border-[#39332a]">Ayır</button><button className="h-12 rounded-xl border border-[#39332a]">Oda Hesabına Aktar</button></div><button className="h-14 rounded-xl bg-[#65201d] text-[#ffc0b9]">Hesabı Kapat</button></div></Panel></div>; }
function Legend(){return <div className="ml-auto flex items-center gap-4 text-xs text-[#b9b0a4]">{[["#34d399","Boş"],["#ef4444","Dolu"],["#a855f7","Rezerve"],["#f59e0b","Hesap Bekliyor"]].map(([c,l])=><span key={l}><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{background:c}}/>{l}</span>)}</div>}

function PaymentScreen({ data, totals }: any) { return <div className="grid h-full grid-cols-[300px_1fr_360px] gap-4"><Panel className="p-4"><h2 className="mb-3 text-xl text-[#e7bd70]">Masa 12</h2>{data.orderItems.map((i:any)=><Row key={i.id} l={`${i.name} × ${i.quantity}`} v={formatPosMoney(i.lineGrossCents,data.currency)}/>) }<Totals totals={totals} currency={data.currency}/><div className="mt-4 grid grid-cols-2 gap-2"><button className="h-12 rounded-xl bg-[#65201d]">İade</button><button className="h-12 rounded-xl border border-[#39332a]">Fiş Yazdır</button></div></Panel><Panel className="p-4"><h2 className="mb-4 text-xl">Ödeme Yöntemi</h2><div className="grid grid-cols-3 gap-3">{["Nakit","Kredi Kartı","Temassız","Oda Hesabı","Çoklu Ödeme","Hızlı Ödeme"].map((m,i)=><button key={m} className={cn("h-28 rounded-xl border text-lg",i===0?"border-[#b98a42] bg-[#3b2d16] text-[#ffd98f]":"border-[#343028] bg-white/[.03]")}><Wallet className="mx-auto mb-2 h-7 w-7"/>{m}</button>)}</div><h2 className="mb-3 mt-6 text-xl">Hesap Bölme</h2><div className="grid grid-cols-4 gap-3">{["Eşit Böl","Kişi Bazlı Böl","Ürün Bazlı Böl","Özel Bölme"].map(x=><button key={x} className="h-20 rounded-xl border border-[#343028] bg-white/[.03]">{x}</button>)}</div><h2 className="mb-3 mt-6 text-xl">Bahşiş Ekle</h2><div className="grid grid-cols-5 gap-2">{["%0","%5","%10","%15","Diğer"].map(x=><button key={x} className="h-14 rounded-xl border border-[#343028]">{x}</button>)}</div><form action={settlePosCheckAction}><input type="hidden" name="check_id" value={data.firstOpenCheckId ?? ""}/><input type="hidden" name="method" value="cash"/><button type="submit" disabled={!data.firstOpenCheckId || !data.orderItems.length} className={`mt-6 h-16 w-full rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507] disabled:cursor-not-allowed disabled:opacity-50`}>Ödemeyi Tamamla</button></form></Panel><Receipt data={data} totals={totals}/></div>; }
function Receipt({data, totals}: any){return <Panel className="p-5"><h2 className="mb-3 text-xl">Fiş Önizleme</h2><div className="mx-auto min-h-[590px] bg-[#eee9df] p-6 font-mono text-sm text-black shadow-2xl"><h3 className="text-center font-bold">AURORA HOTEL BAR</h3><p className="text-center">Teşekkür ederiz, iyi günler dileriz.</p><hr className="my-4 border-dashed border-black"/>{data.orderItems.map((i:any)=><div key={i.id} className="flex justify-between"><span>{i.name} x {i.quantity}</span><span>{formatPosMoney(i.lineGrossCents,data.currency)}</span></div>)}<hr className="my-4 border-dashed border-black"/><b className="flex justify-between text-lg"><span>GENEL TOPLAM</span><span>{formatPosMoney(totals.total,data.currency)}</span></b></div></Panel>}

function RoomChargeScreen({data, totals}: any){return <div className="grid h-full grid-cols-[1fr_420px] gap-4"><Panel className="p-5"><h2 className="text-2xl">Oda ve Misafir Ara</h2><div className="my-4 rounded-xl border border-[#343028] bg-black/20 px-4 py-3 text-[#8d867c]">Oda no, misafir adı veya rezervasyon ara…</div><div className="grid grid-cols-2 gap-3">{data.rooms.map((r:any)=><div key={r.id} className="rounded-xl border border-[#343028] bg-white/[.03] p-4"><div className="text-xl text-[#e7bd70]">{r.label}</div><div>{r.guest}</div><div className="text-sm text-emerald-300">{r.status}</div></div>)}</div></Panel><Panel className="p-5"><h2 className="text-2xl text-[#e7bd70]">Oda Hesabı</h2><p className="mt-2 text-[#b9b0a4]">Seçili sipariş folioya aktarılmadan önce misafir, yetki, imza ve kategori kontrolü yapılır.</p>{["Misafire Ata","Yetki Kontrolü","İmza Al","Folioya İşle"].map((s,i)=><div key={s} className="mt-4 flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#3b2d16] text-[#ffd98f]">{i+1}</span>{s}</div>)}<div className="mt-6 grid grid-cols-3 gap-2">{["Bar Harcaması","Minibar","Diğer Harcamalar"].map(x=><button key={x} className="h-14 rounded-xl border border-[#343028]">{x}</button>)}</div><textarea className="mt-5 h-24 w-full rounded-xl border border-[#343028] bg-black/20 p-3" placeholder="Folio notu"/><div className="mt-5"><Totals totals={totals} currency={data.currency}/></div><button className={`mt-5 h-16 w-full rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507]`}>Oda Hesabına Aktar</button></Panel></div>}

function ReportsScreen({data, active}: any){
  const metrics = [["Günlük Ciro",data.summary.todaySalesCents,true],["Açık Adisyon",data.summary.openChecks,false],["Ortalama Hesap",data.summary.averageCheckCents,true],["Toplam Adisyon",data.summary.totalChecks,false]];
  return <div className="grid h-full grid-rows-[160px_1fr] gap-4"><div className="grid grid-cols-4 gap-4">{metrics.map(([l,v,money]: any)=><Panel key={l} className="p-5"><div className="text-[#b9b0a4]">{l}</div><div className="mt-5 text-3xl text-[#e7bd70]">{money ? formatPosMoney(v,data.currency): v}</div><div className="mt-2 text-[#8d867c]">PMS canlı veri</div></Panel>)}</div><div className="grid grid-cols-[1.1fr_.9fr] gap-4"><Panel className="p-5"><h2 className="mb-4 text-xl">{active === "Raporlar" ? "Ciro Grafiği" : active === "Stok" ? "Stok Durumu" : "Cihaz ve Yetki Durumu"}</h2><EmptyState title="Rapor detayı hazır değil" text="Grafik, stok uyarısı, yazıcı ve yetki sinyalleri için PMS raporlama/stok backend verisi bağlanmalı; sahte operasyon verisi gösterilmez."/><h3 className="mt-6 text-lg">Hızlı Aksiyonlar</h3><div className="mt-3 grid grid-cols-6 gap-2">{["Vardiya Aç","Vardiya Kapat","Stok Güncelle","Yazıcı Testi","Menü Senkronize Et","Yetki Ver"].map(x=><button key={x} className="h-14 rounded-xl border border-[#343028] text-sm">{x}</button>)}</div></Panel><Panel className="p-5"><h2 className="mb-4 text-xl">Ürün Kataloğu</h2>{data.products.length ? data.products.slice(0,6).map((p:any)=><Row key={p.id} l={p.name} v={formatPosMoney(p.priceCents,data.currency)}/>) : <EmptyState title="Ürün yok" text="Aktif PMS ürün kataloğu tanımlanınca burada listelenir."/>}<h2 className="mb-4 mt-7 text-xl">Stok Uyarıları</h2><EmptyState title="Stok verisi yok" text="Stok/recipe modülü bağlanmadan düşük stok uyarısı üretilmez."/></Panel></div></div>
}


function ProductDetail({product, currency}: any){ if(!product) return null; return <div className="grid h-full grid-cols-[520px_1fr] gap-4"><Panel className="p-8"><div className="flex h-96 items-center justify-center rounded-[2rem] bg-[radial-gradient(circle,#5b401e,transparent_65%)] text-[13rem]">{product.icon}</div><h2 className="mt-6 text-4xl text-[#e7bd70]">{product.name}</h2><p className="mt-2 text-2xl">{formatPosMoney(product.priceCents,currency)}</p><p className="mt-4 text-[#b9b0a4]">{product.description}</p></Panel><Panel className="p-8"><div className="grid grid-cols-2 gap-4 text-lg"><Row l="Hazırlık" v="7 dk"/><Row l="Porsiyon" v="Standart"/><Row l="Kategori" v={product.category}/><Row l="Stok" v={product.stock}/></div><h3 className="mt-8 text-2xl">İçindekiler ve Alerjen</h3><p className="mt-2 text-[#b9b0a4]">Premium reçete, taze garnitür, seçili bar ürünü. Alerjen bilgisi: to verify.</p><h3 className="mt-8 text-2xl">Modifier Grupları</h3><div className="mt-3 grid grid-cols-3 gap-3">{["Şeker Seviyesi","Buz Miktarı","Double Shot","Ekstra Likör","Süsleme","Not Ekle"].map(x=><button key={x} className="h-16 rounded-xl border border-[#343028]">{x}</button>)}</div><h3 className="mt-8 text-2xl">Önerilen Eşlikçiler</h3><div className="mt-3 grid grid-cols-3 gap-3">{["Cheesecake","Karışık Kuruyemiş","Premium Bira"].map(x=><button key={x} className="h-20 rounded-xl bg-[#3b2d16] text-[#ffd98f]">{x}</button>)}</div><button className={`mt-8 h-16 w-full rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507]`}>Siparişe Ekle</button></Panel></div>}
