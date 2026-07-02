/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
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
import type { BarPosData, BarPosOrderItem, BarPosProduct, BarPosRoom, BarPosTable } from "@/components/pos/bar-pos-types";
import { formatPosMoney, orderTotals } from "@/components/pos/bar-pos-utils";
import {
  quickAddPosItemFromProduct,
  quickOpenPosCheck,
  quickRemovePosItem,
  quickSettlePosCheck,
  quickUpdatePosItemQuantity,
  quickVoidPosCheck,
  type PosQuickItem,
} from "@/server/actions/pos";

type Section = "Sipariş" | "Masalar" | "Ürün Detayı" | "Oda Hesabı" | "Ödemeler" | "Raporlar" | "Stok" | "Ayarlar";
type PaymentMethod = "cash" | "card" | "room";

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

function itemFromQuick(item: PosQuickItem): BarPosOrderItem {
  const name = item.description || "Açık Sipariş Ürünü";
  const quantity = Number(item.quantity ?? 1);
  const priceCents = Number(item.unit_price_gross_cents ?? 0);
  return {
    id: item.id,
    productId: item.product_id,
    name,
    note: "PMS açık adisyon",
    quantity,
    priceCents,
    lineGrossCents: Math.round(item.line_gross_cents ?? priceCents * quantity),
    taxRate: Number(item.tax_rate_percent ?? 0),
    icon: iconFor(name),
  };
}

function iconFor(name: string) {
  const text = name.toLocaleLowerCase("tr");
  if (text.includes("martini")) return "🍸";
  if (text.includes("şarap") || text.includes("wine")) return "🍷";
  if (text.includes("bira") || text.includes("beer")) return "🍺";
  if (text.includes("kahve") || text.includes("coffee")) return "☕";
  if (text.includes("su")) return "🍾";
  if (text.includes("sandwich")) return "🥪";
  if (text.includes("cake") || text.includes("tatlı")) return "🍰";
  return "🍹";
}

export function BarPosShell({ data }: { data: BarPosData }) {
  const [section, setSection] = useState<Section>("Sipariş");
  const [category, setCategory] = useState("Kokteyller");
  const [checkId, setCheckId] = useState(data.firstOpenCheckId ?? "");
  const [items, setItems] = useState<BarPosOrderItem[]>(data.orderItems);
  const [selectedRoomId, setSelectedRoomId] = useState(data.rooms[0]?.id ?? "");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedProduct = data.products[0];
  const selectedTable = data.tables.find((table) => table.status !== "Boş") ?? data.tables[0] ?? null;
  const totals = useMemo(() => orderTotals(items), [items]);
  const selectedRoom = data.rooms.find((room) => room.id === selectedRoomId) ?? data.rooms[0] ?? null;

  async function ensureCheck() {
    if (checkId) return checkId;
    if (!data.firstOutletId) throw new Error("Aktif POS outlet yok.");
    const result = await quickOpenPosCheck({ outlet_id: data.firstOutletId, table_label: selectedTable?.name ?? "Bar POS" });
    if (!result.ok) throw new Error(result.error);
    setCheckId(result.checkId);
    return result.checkId;
  }

  function syncItems(next: PosQuickItem[]) {
    setItems(next.map(itemFromQuick));
  }

  function addProduct(product: BarPosProduct) {
    setMessage(null);
    const tempId = `temp-${product.id}-${Date.now()}`;
    setItems((current) => [
      ...current,
      {
        id: tempId,
        productId: product.id,
        name: product.name,
        note: "Kaydediliyor…",
        quantity: 1,
        priceCents: product.priceCents,
        lineGrossCents: product.priceCents,
        taxRate: product.taxRate,
        icon: product.icon,
      },
    ]);
    startTransition(async () => {
      try {
        const id = await ensureCheck();
        const result = await quickAddPosItemFromProduct({ check_id: id, product_id: product.id, quantity: 1 });
        if (result.ok) syncItems(result.items);
        else {
          setItems((current) => current.filter((item) => item.id !== tempId));
          setMessage(result.error);
        }
      } catch (error) {
        setItems((current) => current.filter((item) => item.id !== tempId));
        setMessage(error instanceof Error ? error.message : "İşlem kaydedilemedi.");
      }
    });
  }

  function changeQuantity(item: BarPosOrderItem, delta: number) {
    if (!checkId || item.id.startsWith("temp-")) return;
    const nextQty = Math.max(0.01, Math.round((item.quantity + delta) * 100) / 100);
    setItems((current) => current.map((row) => row.id === item.id ? { ...row, quantity: nextQty, lineGrossCents: Math.round(row.priceCents * nextQty) } : row));
    startTransition(async () => {
      const result = await quickUpdatePosItemQuantity({ check_id: checkId, item_id: item.id, quantity: nextQty });
      if (result.ok) syncItems(result.items);
      else setMessage(result.error);
    });
  }

  function removeItem(item: BarPosOrderItem) {
    if (!checkId || item.id.startsWith("temp-")) return;
    setItems((current) => current.filter((row) => row.id !== item.id));
    startTransition(async () => {
      const result = await quickRemovePosItem({ check_id: checkId, item_id: item.id });
      if (result.ok) syncItems(result.items);
      else setMessage(result.error);
    });
  }

  function closeCheck(method: PaymentMethod) {
    if (!checkId || !items.length) return;
    setMessage(null);
    startTransition(async () => {
      const result = await quickSettlePosCheck({ check_id: checkId, method, reservation_id: method === "room" ? selectedRoomId : null });
      if (result.ok) {
        setItems([]);
        setCheckId("");
        setMessage(method === "room" ? "Oda hesabına POS içinde aktarıldı." : "Hesap POS içinde kapatıldı.");
      } else {
        setMessage(result.error);
      }
    });
  }

  function voidCheck() {
    if (!checkId) return;
    setMessage(null);
    startTransition(async () => {
      const result = await quickVoidPosCheck({ check_id: checkId });
      if (result.ok) {
        setItems([]);
        setCheckId("");
        setMessage("Adisyon POS içinde iptal edildi.");
      } else {
        setMessage(result.error);
      }
    });
  }

  return (
    <main className="min-h-[100dvh] overflow-hidden bg-[#080706] text-[#f7f0e2]">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(218,160,58,.20),transparent_36%),linear-gradient(135deg,#0b0b0a_0%,#171410_45%,#060606_100%)]" />
      <div className="absolute inset-x-0 top-0 h-56 bg-[radial-gradient(circle_at_50%_0%,rgba(246,181,73,.22),transparent_55%)] blur-2xl" />
      <div className="relative flex h-[100dvh] p-2 sm:p-4 lg:p-5">
        <div className="flex w-full min-w-0 overflow-hidden rounded-3xl border border-[#413625] bg-[#101110]/92 shadow-[0_30px_120px_rgba(0,0,0,.75)] backdrop-blur-xl lg:rounded-[2rem]">
          <PosSidebar active={section} onSelect={setSection} />
          <div className="flex min-w-0 flex-1 flex-col">
            <PosTopBar title={`${data.hotelName || "Aurora Hotel"} Bar POS`} staffName={data.staffName} />
            <MobileSectionTabs active={section} onSelect={setSection} />
            {message ? <div className="border-b border-[#3d3429] bg-[#2b2113] px-6 py-2 text-sm text-[#ffd98f]">{message}</div> : null}
            <div className="min-h-0 flex-1 overflow-y-auto p-2 pb-5 sm:p-3 lg:overflow-hidden lg:p-4">
              {section === "Sipariş" ? <OrderScreen data={data} items={items} category={category} setCategory={setCategory} totals={totals} addProduct={addProduct} changeQuantity={changeQuantity} removeItem={removeItem} voidCheck={voidCheck} isPending={isPending} /> : null}
              {section === "Masalar" ? <TablesScreen data={data} selectedTable={selectedTable} items={items} /> : null}
              {section === "Ödemeler" ? <PaymentScreen data={data} items={items} totals={totals} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} closeCheck={closeCheck} isPending={isPending} /> : null}
              {section === "Oda Hesabı" ? <RoomChargeScreen data={data} totals={totals} rooms={data.rooms} selectedRoom={selectedRoom} selectedRoomId={selectedRoomId} setSelectedRoomId={setSelectedRoomId} closeCheck={closeCheck} isPending={isPending} /> : null}
              {section === "Raporlar" || section === "Stok" || section === "Ayarlar" ? <ReportsScreen data={data} active={section} /> : null}
              {section === "Ürün Detayı" ? <ProductDetail product={selectedProduct} currency={data.currency} addProduct={addProduct} isPending={isPending} /> : null}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function PosSidebar({ active, onSelect }: { active: Section; onSelect: (s: Section) => void }) {
  return <aside className="hidden w-[210px] lg:flex shrink-0 flex-col border-r border-[#302b24] bg-black/25 px-4 py-5"><div className="mb-8 px-2 font-serif text-2xl tracking-tight text-[#e7bd70]">Aurora</div><nav className="space-y-2">{sections.map(({ key, icon: Icon }) => <button key={key} type="button" onClick={() => onSelect(key)} className={cn("flex h-14 w-full items-center gap-3 rounded-xl border px-4 text-left text-[15px] transition", active === key ? "border-[#a87934] bg-[#3b2d16] text-[#ffd98f] shadow-[inset_0_0_28px_rgba(217,156,55,.15)]" : "border-transparent text-[#d8d2c8] hover:border-[#3a3329] hover:bg-white/5")}><Icon className="h-5 w-5" /> {key}</button>)}</nav><div className="mt-auto rounded-2xl border border-[#2d2a25] bg-[#111211] p-4 text-xs text-[#a9a199]"><span className="mb-2 inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" /> Sistem Çevrimiçi<br/><span className="text-[#6f6960]">v2.1.0</span></div></aside>;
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
  return <header className="flex min-h-[72px] shrink-0 items-center border-b border-[#302b24] bg-[#121312]/90 px-4 lg:h-[86px] lg:px-7"><h1 className="min-w-0 flex-1 truncate font-serif text-2xl text-[#e7bd70] sm:text-3xl lg:min-w-[360px] lg:flex-none lg:text-2xl">{title}</h1><div className="hidden flex-1 items-center justify-end gap-3 text-sm md:flex"><TopChip icon={Clock} main={time} sub={date} /><TopChip icon={User} main={staffName} sub="POS" /><TopAction icon={Search} label="Ara" /><TopAction icon={FileText} label="Not Ekle" /><TopAction icon={Percent} label="İndirim Onayı" /><TopAction icon={MoreHorizontal} label="Diğer" /></div></header>;
}
function MobileSectionTabs({ active, onSelect }: { active: Section; onSelect: (s: Section) => void }) { return <nav className="flex shrink-0 gap-2 overflow-x-auto border-b border-[#302b24] bg-black/25 px-3 py-2 lg:hidden">{sections.map(({ key, icon: Icon }) => <button key={key} type="button" onClick={() => onSelect(key)} className={cn("flex h-12 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm", active === key ? "border-[#a87934] bg-[#3b2d16] text-[#ffd98f]" : "border-[#302b24] bg-black/20 text-[#d8d2c8]")}><Icon className="h-4 w-4" />{key}</button>)}</nav>; }
function TopChip({ icon: Icon, main, sub }: { icon: React.ComponentType<{ className?: string }>; main: string; sub: string }) { return <div className="flex h-12 items-center gap-3 border-l border-[#2f2b25] px-5"><Icon className="h-5 w-5 text-[#d6a85c]"/><div><div>{main}</div><div className="text-[11px] text-[#8d867c]">{sub}</div></div></div>; }
function TopAction({ icon: Icon, label }: { icon: React.ComponentType<{ className?: string }>; label: string }) { return <button type="button" className="flex h-12 items-center gap-2 rounded-lg border border-[#2f2b25] bg-white/[.035] px-3 text-xs hover:border-[#9c7338]"><Icon className="h-5 w-5"/>{label}</button>; }
function Panel({ children, className }: { children: React.ReactNode; className?: string }) { return <section className={cn("rounded-2xl border border-[#302b24] bg-[#151615]/90 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]", className)}>{children}</section>; }

function OrderScreen({ data, items, category, setCategory, totals, addProduct, changeQuantity, removeItem, voidCheck, isPending }: any) {
  const shown = data.products.filter((p: BarPosProduct) => p.category === category);
  return <div className="flex min-h-full flex-col gap-3 lg:grid lg:h-full lg:grid-cols-[1fr_390px] lg:gap-4"><Panel className="min-w-0 p-4"><div className="mb-4 flex gap-2 overflow-x-auto">{categories.map((c) => <button key={c} type="button" onClick={() => setCategory(c)} className={cn("h-12 rounded-xl border px-5 text-sm", c===category ? `border-[#b98a42] bg-gradient-to-br ${gold} text-[#211507]` : "border-[#302b24] bg-black/20 text-[#e8e1d6]")}>{c}</button>)}</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{shown.length ? shown.map((p: BarPosProduct) => <button key={p.id} type="button" onClick={() => addProduct(p)} disabled={isPending && !data.firstOutletId} className="group h-36 w-full sm:h-44 lg:h-[190px] rounded-2xl border border-[#343028] bg-gradient-to-b from-[#20211f] to-[#121312] p-3 text-center shadow-lg hover:border-[#b78942] disabled:cursor-not-allowed disabled:opacity-50"><div className="mx-auto flex h-16 w-20 sm:h-20 sm:w-24 lg:h-24 lg:w-28 items-center justify-center rounded-2xl bg-[radial-gradient(circle,#46341b,transparent_68%)] text-4xl transition sm:text-5xl lg:text-6xl group-hover:scale-105">{p.icon}</div><div className="mt-2 min-h-10 font-medium">{p.name}</div><div className="text-lg text-[#e7bd70]">{formatPosMoney(p.priceCents, data.currency)}</div></button>) : <EmptyState title="Ürün yok" text="Bu kategori için PMS ürün kataloğunda aktif ürün yok." />}</div></Panel><ActiveOrderPanel data={data} items={items} totals={totals} changeQuantity={changeQuantity} removeItem={removeItem} voidCheck={voidCheck} isPending={isPending}/></div>;
}
function ActiveOrderPanel({ data, items, totals, changeQuantity, removeItem, voidCheck, isPending }: any) { return <Panel className="flex max-h-[70dvh] min-h-[420px] flex-col p-3 lg:max-h-none lg:min-h-0 lg:p-4"><div className="mb-3 flex items-center justify-between"><h2 className="text-xl font-semibold">Aktif Sipariş</h2><span className="text-[#e7bd70]">POS</span></div><div className="min-h-0 flex-1 divide-y divide-[#2b2823] overflow-auto">{items.length ? items.map((it: BarPosOrderItem) => <div key={it.id} className="flex items-center gap-3 py-3"><div className="text-3xl">{it.icon}</div><div className="min-w-0 flex-1"><div className="truncate font-medium">{it.name}</div><div className="text-xs text-[#9d958b]">{it.note}</div></div><button type="button" onClick={() => changeQuantity(it, -1)} className="h-8 w-8 rounded bg-white/5">−</button><span>{it.quantity}</span><button type="button" onClick={() => changeQuantity(it, 1)} className="h-8 w-8 rounded bg-white/5">+</button><div className="w-24 text-right">{formatPosMoney(it.lineGrossCents, data.currency)}</div><button type="button" onClick={() => removeItem(it)} aria-label="Kalemi sil"><X className="h-4 w-4 text-[#8d4b45]"/></button></div>) : <EmptyState title="Açık sipariş yok" text="Ürüne dokunduğunuzda POS içinde hızlıca açık çek oluşturulur." />}</div><Totals totals={totals} currency={data.currency}/><div className="mt-4 grid gap-3"><button type="button" disabled={isPending || !items.length} className={`h-16 rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507] disabled:cursor-not-allowed disabled:opacity-50`}>✓ Sipariş POS içinde kayıtlı</button><div className="grid grid-cols-2 gap-2"><button type="button" className="h-12 rounded-xl border border-[#39332a]"><Printer className="mr-2 inline h-5 w-5"/>Yazdır</button><button type="button" className="h-12 rounded-xl border border-[#39332a]"><Hotel className="mr-2 inline h-5 w-5"/>Oda Hesabına Ekle</button></div><button type="button" onClick={voidCheck} disabled={isPending || !items.length} className="h-14 rounded-xl bg-[#65201d] text-[#ffc0b9] disabled:cursor-not-allowed disabled:opacity-50">Siparişi İptal Et</button></div></Panel>; }
function Totals({ totals, currency }: any) { return <div className="border-t border-[#2b2823] pt-4 text-sm"><Row l="Ara Toplam" v={formatPosMoney(totals.subtotal,currency)}/><Row l="Servis Ücreti" v={formatPosMoney(totals.service,currency)}/><Row l="KDV" v={formatPosMoney(totals.tax,currency)}/><div className="mt-3 flex items-end justify-between border-t border-[#2b2823] pt-4"><span className="text-xl">Toplam</span><span className="text-3xl text-[#e7bd70]">{formatPosMoney(totals.total,currency)}</span></div></div>; }
function Row({l,v}: {l:string;v:string}) { return <div className="mb-2 flex justify-between text-[#cbc4b8]"><span>{l}</span><span>{v}</span></div>; }
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="col-span-full rounded-2xl border border-dashed border-[#3a3329] bg-black/20 p-8 text-center text-[#b9b0a4]"><div className="text-lg text-[#e7bd70]">{title}</div><p className="mt-2 text-sm">{text}</p></div>; }

function TablesScreen({ data, selectedTable, items }: { data: BarPosData; selectedTable: BarPosTable | null; items: BarPosOrderItem[] }) { if (!selectedTable) return <Panel className="h-full p-8"><EmptyState title="Masa yok" text="PMS ayarlarında aktif POS masası tanımlayın." /></Panel>; return <div className="flex min-h-full flex-col gap-3 lg:grid lg:h-full lg:grid-cols-[1fr_390px] lg:gap-4"><Panel className="relative p-5"><div className="mb-4 flex gap-3"><button className="rounded-lg border border-[#b98a42] bg-[#3b2d16] px-8 py-3 text-[#ffd98f]">Salon</button><button className="rounded-lg border border-[#302b24] px-8 py-3">Teras</button><button className="rounded-lg border border-[#302b24] px-8 py-3">VIP Lounge</button><Legend/></div><div className="relative h-[560px] rounded-2xl border border-[#3d3429] bg-[linear-gradient(135deg,rgba(120,92,49,.08),rgba(255,255,255,.02))]"><div className="absolute left-8 top-8 rounded-3xl border border-[#665138] px-16 py-7 text-[#d5a75a]">BAR</div>{data.tables.map((t) => <div key={t.id} className={cn("absolute flex h-24 w-24 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-black/40 text-center text-sm shadow-xl", t.status === "Boş" && "border-emerald-500 text-emerald-200", t.status === "Dolu" && "border-red-500 text-red-200", t.status === "Rezerve" && "border-purple-500 text-purple-200", t.status === "Hesap Bekliyor" && "border-amber-400 text-amber-200")} style={{left:`${t.x}%`,top:`${t.y}%`}}><span>{t.name}<br/><small>{t.status}</small></span></div>)}</div></Panel><Panel className="p-5"><h2 className="text-3xl text-[#e7bd70]">{selectedTable.name}</h2><span className="mt-2 inline-block rounded-lg bg-[#3b2d16] px-3 py-1 text-[#ffd98f]">{selectedTable.status}</span><div className="mt-7 space-y-4 text-lg"><Row l="Misafir Sayısı" v={`${selectedTable.capacity} Kişi`}/><Row l="Görevli" v={data.staffName}/><Row l="Toplam Tutar" v={formatPosMoney(selectedTable.totalCents, data.currency)}/></div><h3 className="mt-8 text-lg">Sipariş Özeti</h3>{items.slice(0,5).map((i)=><Row key={i.id} l={i.name} v={`${i.quantity}  ${formatPosMoney(i.lineGrossCents,data.currency)}`}/>) }<div className="mt-6 grid gap-3"><button type="button" className={`h-14 rounded-xl bg-gradient-to-br ${gold} text-[#211507]`}>Siparişi Aç</button><div className="grid grid-cols-2 gap-2"><button type="button" className="h-12 rounded-xl border border-[#39332a]">Masayı Taşı</button><button type="button" className="h-12 rounded-xl border border-[#39332a]">Birleştir</button><button type="button" className="h-12 rounded-xl border border-[#39332a]">Ayır</button><button type="button" className="h-12 rounded-xl border border-[#39332a]">Oda Hesabına Aktar</button></div></div></Panel></div>; }
function Legend(){return <div className="ml-auto flex items-center gap-4 text-xs text-[#b9b0a4]">{[["#34d399","Boş"],["#ef4444","Dolu"],["#a855f7","Rezerve"],["#f59e0b","Hesap Bekliyor"]].map(([c,l])=><span key={l}><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{background:c}}/>{l}</span>)}</div>}

function PaymentScreen({ data, items, totals, paymentMethod, setPaymentMethod, closeCheck, isPending }: any) { const methods: [PaymentMethod,string][] = [["cash","Nakit"],["card","Kredi Kartı"],["card","Temassız"],["room","Oda Hesabı"],["cash","Çoklu Ödeme"],["cash","Hızlı Ödeme"]]; return <div className="flex min-h-full flex-col gap-3 xl:grid xl:h-full xl:grid-cols-[300px_1fr_360px] xl:gap-4"><Panel className="p-4"><h2 className="mb-3 text-xl text-[#e7bd70]">Aktif Adisyon</h2>{items.map((i:BarPosOrderItem)=><Row key={i.id} l={`${i.name} × ${i.quantity}`} v={formatPosMoney(i.lineGrossCents,data.currency)}/>) }<Totals totals={totals} currency={data.currency}/><div className="mt-4 grid grid-cols-2 gap-2"><button type="button" className="h-12 rounded-xl bg-[#65201d]">İade</button><button type="button" className="h-12 rounded-xl border border-[#39332a]">Fiş Yazdır</button></div></Panel><Panel className="p-4"><h2 className="mb-4 text-xl">Ödeme Yöntemi</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{methods.map(([method,label],i)=><button key={`${label}-${i}`} type="button" onClick={() => setPaymentMethod(method)} className={cn("h-28 rounded-xl border text-lg",paymentMethod===method && i < 4 ? "border-[#b98a42] bg-[#3b2d16] text-[#ffd98f]":"border-[#343028] bg-white/[.03]")}><Wallet className="mx-auto mb-2 h-7 w-7"/>{label}</button>)}</div><h2 className="mb-3 mt-6 text-xl">Hesap Bölme</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{["Eşit Böl","Kişi Bazlı Böl","Ürün Bazlı Böl","Özel Bölme"].map(x=><button key={x} type="button" className="h-20 rounded-xl border border-[#343028] bg-white/[.03]">{x}</button>)}</div><h2 className="mb-3 mt-6 text-xl">Bahşiş Ekle</h2><div className="grid grid-cols-5 gap-2">{["%0","%5","%10","%15","Diğer"].map(x=><button key={x} type="button" className="h-14 rounded-xl border border-[#343028]">{x}</button>)}</div><button type="button" onClick={() => closeCheck(paymentMethod)} disabled={isPending || !items.length} className={`mt-6 h-16 w-full rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507] disabled:cursor-not-allowed disabled:opacity-50`}>Ödemeyi POS içinde tamamla</button></Panel><Receipt data={data} items={items} totals={totals}/></div>; }
function Receipt({data, items, totals}: any){return <Panel className="p-5"><h2 className="mb-3 text-xl">Fiş Önizleme</h2><div className="mx-auto min-h-[590px] bg-[#eee9df] p-6 font-mono text-sm text-black shadow-2xl"><h3 className="text-center font-bold">AURORA HOTEL BAR</h3><p className="text-center">Teşekkür ederiz, iyi günler dileriz.</p><hr className="my-4 border-dashed border-black"/>{items.map((i:BarPosOrderItem)=><div key={i.id} className="flex justify-between"><span>{i.name} x {i.quantity}</span><span>{formatPosMoney(i.lineGrossCents,data.currency)}</span></div>)}<hr className="my-4 border-dashed border-black"/><b className="flex justify-between text-lg"><span>GENEL TOPLAM</span><span>{formatPosMoney(totals.total,data.currency)}</span></b></div></Panel>}

function RoomChargeScreen({data, totals, rooms, selectedRoom, selectedRoomId, setSelectedRoomId, closeCheck, isPending}: { data: BarPosData; totals: any; rooms: BarPosRoom[]; selectedRoom: BarPosRoom | null; selectedRoomId: string; setSelectedRoomId: (id: string) => void; closeCheck: (method: PaymentMethod) => void; isPending: boolean }){return <div className="flex min-h-full flex-col gap-3 lg:grid lg:h-full lg:grid-cols-[1fr_420px] lg:gap-4"><Panel className="p-5"><h2 className="text-2xl">Oda ve Misafir Ara</h2><div className="my-4 rounded-xl border border-[#343028] bg-black/20 px-4 py-3 text-[#8d867c]">Oda no, misafir adı veya rezervasyon ara…</div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{rooms.map((r)=><button key={r.id} type="button" onClick={() => setSelectedRoomId(r.id)} className={cn("rounded-xl border p-4 text-left", selectedRoomId === r.id ? "border-[#b98a42] bg-[#3b2d16]" : "border-[#343028] bg-white/[.03]")}><div className="text-xl text-[#e7bd70]">{r.label}</div><div>{r.guest}</div><div className="text-sm text-emerald-300">{r.status}</div></button>)}</div></Panel><Panel className="p-5"><h2 className="text-2xl text-[#e7bd70]">Oda Hesabı</h2><p className="mt-2 text-[#b9b0a4]">Oda hesabına aktarım POS içinde tamamlanır; PMS sayfasına dönmeden folioya işlenir.</p>{selectedRoom ? <div className="mt-5 rounded-xl border border-[#343028] bg-black/20 p-4"><Row l="Misafir" v={selectedRoom.guest}/><Row l="Oda" v={selectedRoom.label}/><Row l="Giriş" v={selectedRoom.checkIn}/><Row l="Çıkış" v={selectedRoom.checkOut}/></div> : <EmptyState title="Oda seçilmedi" text="Oda hesabına aktarmak için konaklayan misafiri seçin."/>}{["Misafire Ata","Yetki Kontrolü","İmza Al","Folioya İşle"].map((s,i)=><div key={s} className="mt-4 flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#3b2d16] text-[#ffd98f]">{i+1}</span>{s}</div>)}<div className="mt-6 grid grid-cols-3 gap-2">{["Bar Harcaması","Minibar","Diğer Harcamalar"].map(x=><button key={x} type="button" className="h-14 rounded-xl border border-[#343028]">{x}</button>)}</div><textarea className="mt-5 h-24 w-full rounded-xl border border-[#343028] bg-black/20 p-3" placeholder="Folio notu"/><div className="mt-5"><Totals totals={totals} currency={data.currency}/></div><button type="button" onClick={() => closeCheck("room")} disabled={isPending || !selectedRoomId || totals.total <= 0} className={`mt-5 h-16 w-full rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507] disabled:cursor-not-allowed disabled:opacity-50`}>Oda Hesabına POS içinde aktar</button></Panel></div>}

function ReportsScreen({data, active}: any){ const metrics = [["Günlük Ciro",data.summary.todaySalesCents,true],["Açık Adisyon",data.summary.openChecks,false],["Ortalama Hesap",data.summary.averageCheckCents,true],["Toplam Adisyon",data.summary.totalChecks,false]]; return <div className="flex min-h-full flex-col gap-3 lg:grid lg:h-full lg:grid-rows-[160px_1fr] lg:gap-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">{metrics.map(([l,v,money]: any)=><Panel key={l} className="p-5"><div className="text-[#b9b0a4]">{l}</div><div className="mt-5 text-3xl text-[#e7bd70]">{money ? formatPosMoney(v,data.currency): v}</div><div className="mt-2 text-[#8d867c]">PMS canlı veri</div></Panel>)}</div><div className="grid gap-3 lg:grid-cols-[1.1fr_.9fr] lg:gap-4"><Panel className="p-5"><h2 className="mb-4 text-xl">{active === "Raporlar" ? "Ciro Grafiği" : active === "Stok" ? "Stok Durumu" : "Cihaz ve Yetki Durumu"}</h2><EmptyState title="Rapor detayı hazır değil" text="Grafik, stok uyarısı, yazıcı ve yetki sinyalleri için PMS raporlama/stok backend verisi bağlanmalı; sahte operasyon verisi gösterilmez."/><h3 className="mt-6 text-lg">Hızlı Aksiyonlar</h3><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">{["Vardiya Aç","Vardiya Kapat","Stok Güncelle","Yazıcı Testi","Menü Senkronize Et","Yetki Ver"].map(x=><button key={x} type="button" className="h-14 rounded-xl border border-[#343028] text-sm">{x}</button>)}</div></Panel><Panel className="p-5"><h2 className="mb-4 text-xl">Ürün Kataloğu</h2>{data.products.length ? data.products.slice(0,6).map((p:BarPosProduct)=><Row key={p.id} l={p.name} v={formatPosMoney(p.priceCents,data.currency)}/>) : <EmptyState title="Ürün yok" text="Aktif PMS ürün kataloğu tanımlanınca burada listelenir."/>}<h2 className="mb-4 mt-7 text-xl">Stok Uyarıları</h2><EmptyState title="Stok verisi yok" text="Stok/recipe modülü bağlanmadan düşük stok uyarısı üretilmez."/></Panel></div></div> }

function ProductDetail({product, currency, addProduct, isPending}: { product?: BarPosProduct; currency: string; addProduct: (product: BarPosProduct) => void; isPending: boolean }){ if(!product) return <Panel className="h-full p-8"><EmptyState title="Ürün yok" text="PMS ürün kataloğu boş." /></Panel>; return <div className="flex min-h-full flex-col gap-3 lg:grid lg:h-full lg:grid-cols-[520px_1fr] lg:gap-4"><Panel className="p-8"><div className="flex h-56 items-center sm:h-72 lg:h-96 justify-center rounded-[2rem] bg-[radial-gradient(circle,#5b401e,transparent_65%)] text-8xl sm:text-[10rem] lg:text-[13rem]">{product.icon}</div><h2 className="mt-6 text-4xl text-[#e7bd70]">{product.name}</h2><p className="mt-2 text-2xl">{formatPosMoney(product.priceCents,currency)}</p><p className="mt-4 text-[#b9b0a4]">{product.description}</p></Panel><Panel className="p-8"><div className="grid grid-cols-2 gap-4 text-lg"><Row l="Hazırlık" v="to verify"/><Row l="Porsiyon" v="to verify"/><Row l="Kategori" v={product.category}/><Row l="Stok" v={product.stock}/></div><h3 className="mt-8 text-2xl">İçindekiler ve Alerjen</h3><p className="mt-2 text-[#b9b0a4]">Alerjen, reçete ve modifier bilgisi backend menü modülüyle doğrulanacak.</p><h3 className="mt-8 text-2xl">Modifier Grupları</h3><EmptyState title="Modifier verisi yok" text="PMS modifier backend verisi bağlanmadan seçenek üretilmez."/><button type="button" onClick={() => addProduct(product)} disabled={isPending} className={`mt-8 h-16 w-full rounded-xl bg-gradient-to-br ${gold} text-lg font-semibold text-[#211507] disabled:opacity-50`}>Siparişe Ekle</button></Panel></div>}
