"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeSync } from "@/lib/supabase/use-realtime-sync";
import {
  bulkCheckInReservations,
  bulkMarkRoomsCleanForReservations,
} from "@/server/actions/reservations";

// ---- types ------------------------------------------------------------------
export type ReservationRow = {
  id: string;
  status: string; // English enum
  checkIn: string;
  checkOut: string;
  nights: number;
  roomNumber: string | null;
  roomType: string | null;
  floor: number | null;
  hkStatus: string | null;
  guest: string;
  lastName: string;
  vip: boolean;
  blacklist: boolean;
  warning: boolean;
  hasNote: boolean;
  adults: number;
  children: number;
  balanceCents: number;
  channel: string;
  email: string;
  phone: string;
};

type Tone = "accent" | "green" | "amber" | "red" | "purple" | "blue" | "gray";
const v = (t: Tone) => `var(--pms-${t})`;
const soft = (t: Tone) => `var(--pms-${t}-soft)`;

function statusMeta(status: string): { label: string; tok: Tone } {
  switch (status) {
    case "inquiry": return { label: "Bekleyen", tok: "gray" };
    case "confirmed": return { label: "Onaylı", tok: "blue" };
    case "checked_in": return { label: "Konaklayan", tok: "blue" };
    case "checked_out": return { label: "Çıkış Yapıldı", tok: "gray" };
    case "cancelled": return { label: "İptal", tok: "red" };
    case "no_show": return { label: "No-Show", tok: "red" };
    default: return { label: status, tok: "gray" };
  }
}
function hkMeta(s: string | null): { label: string; tok: Tone } {
  switch (s) {
    case "clean": return { label: "Temiz", tok: "green" };
    case "dirty": return { label: "Kirli", tok: "amber" };
    case "inspected": return { label: "Kontrol", tok: "blue" };
    case "out_of_order": return { label: "Arıza", tok: "red" };
    default: return { label: "—", tok: "gray" };
  }
}

// ---- natural language matchers ---------------------------------------------
type Matcher = { ph: string[]; label: string; test: (r: ReservationRow, today: string) => boolean };
const MATCHERS: Matcher[] = [
  { ph: ["bekleyen giriş", "bekleyen giris"], label: "Bekleyen Giriş", test: (r, t) => r.status === "confirmed" && r.checkIn <= t },
  { ph: ["bekleyen çıkış", "bekleyen cikis"], label: "Bekleyen Çıkış", test: (r, t) => r.status === "checked_in" && r.checkOut === t },
  { ph: ["bugün giriş", "bugun giris", "bugün gelen", "bugun gelen"], label: "Bugün Giriş", test: (r, t) => r.checkIn === t },
  { ph: ["bugün çıkış", "bugun cikis", "bugün giden", "bugun giden"], label: "Bugün Çıkış", test: (r, t) => r.checkOut === t },
  { ph: ["açık bakiye", "acik bakiye", "bakiyeli", "bakiye", "borç", "borc"], label: "Açık Bakiye", test: (r) => r.balanceCents > 0 },
  { ph: ["konaklayan", "içeride", "iceride", "in house", "inhouse"], label: "Konaklayan", test: (r) => r.status === "checked_in" },
  { ph: ["no-show", "no show", "noshow", "gelmedi"], label: "No-Show", test: (r) => r.status === "no_show" },
  { ph: ["yaklaşan", "yaklasan", "gelecek"], label: "Yaklaşan", test: (r, t) => r.status === "confirmed" && r.checkIn > t },
  { ph: ["iptal", "storno"], label: "İptal", test: (r) => r.status === "cancelled" },
  { ph: ["onaylı", "onayli"], label: "Onaylı", test: (r) => r.status === "confirmed" },
  { ph: ["çıkış yapan", "cikis yapan", "çıkmış", "cikmis"], label: "Çıkış Yapıldı", test: (r) => r.status === "checked_out" },
  { ph: ["vip"], label: "VIP", test: (r) => r.vip },
  { ph: ["suite", "süit", "suit"], label: "Suite", test: (r) => /suİ?it|suite|süit/i.test(r.roomType ?? "") },
  { ph: ["deluxe", "dlx"], label: "Deluxe", test: (r) => /deluxe|dlx/i.test(r.roomType ?? "") },
  { ph: ["standart", "std"], label: "Standart", test: (r) => /standart|std/i.test(r.roomType ?? "") },
  { ph: ["aile"], label: "Aile", test: (r) => /aile/i.test(r.roomType ?? "") },
  { ph: ["booking"], label: "Booking", test: (r) => /booking/i.test(r.channel) },
  { ph: ["expedia"], label: "Expedia", test: (r) => /expedia/i.test(r.channel) },
  { ph: ["direkt"], label: "Direkt", test: (r) => /direkt/i.test(r.channel) },
  { ph: ["acente", "ajans"], label: "Acente", test: (r) => /acente|ajans/i.test(r.channel) },
  { ph: ["kara liste", "karaliste"], label: "Kara Liste", test: (r) => r.blacklist },
  { ph: ["çocuklu", "cocuklu", "çocuk", "cocuk"], label: "Çocuklu", test: (r) => r.children > 0 },
];
const STOP: Record<string, 1> = { açık: 1, acik: 1, olan: 1, olanlar: 1, ve: 1, ile: 1, için: 1, icin: 1, yapan: 1, misafir: 1, misafirler: 1, rezervasyon: 1, rezervasyonlar: 1, oda: 1, odası: 1, odasi: 1, tüm: 1, tum: 1, gelen: 1, bu: 1, kişi: 1, kisi: 1 };

function esc(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function parseQuery(q: string) {
  let res = " " + (q || "").toLowerCase().replace(/\s+/g, " ").trim() + " ";
  const flat: { label: string; phrase: string; test: Matcher["test"] }[] = [];
  MATCHERS.forEach((m) => m.ph.forEach((p) => flat.push({ label: m.label, phrase: p, test: m.test })));
  flat.sort((a, b) => b.phrase.length - a.phrase.length);
  const tokens: { label: string; phrase: string }[] = [];
  const tests: Matcher["test"][] = [];
  const seen: Record<string, boolean> = {};
  for (const f of flat) {
    const re = new RegExp("(^|\\s)" + esc(f.phrase) + "(?=\\s|$)", "i");
    if (re.test(res)) {
      res = res.replace(new RegExp("(^|\\s)" + esc(f.phrase) + "(?=\\s|$)", "ig"), " ");
      if (!seen[f.label]) { seen[f.label] = true; tokens.push({ label: f.label, phrase: f.phrase }); }
      tests.push(f.test);
    }
  }
  const free = res.replace(/\s+/g, " ").trim();
  const words = (free ? free.split(" ") : []).filter((w) => !STOP[w]);
  const predicate = (r: ReservationRow, today: string) => {
    if (!tests.every((t) => t(r, today))) return false;
    if (words.length) {
      const hay = (r.guest + " " + (r.roomNumber ?? "") + " " + r.id + " " + r.email + " " + r.phone + " " + statusMeta(r.status).label + " " + (r.roomType ?? "") + " " + r.channel).toLowerCase();
      if (!words.every((w) => hay.indexOf(w) >= 0)) return false;
    }
    return true;
  };
  return { tokens, free: words.join(" "), predicate };
}

type GroupBy = "none" | "status" | "floor" | "channel" | "date";
type SortKey = "giris" | "cikis" | "oda" | "misafir" | "gece";

const ALL_COLS: { key: string; w: string; req?: boolean; sort?: SortKey }[] = [
  { key: "sel", w: "44px", req: true },
  { key: "durum", w: "130px", req: true },
  { key: "giris", w: "116px", req: true, sort: "giris" as SortKey },
  { key: "cikis", w: "116px", req: true, sort: "cikis" as SortKey },
  { key: "oda", w: "92px", req: true, sort: "oda" as SortKey },
  { key: "misafir", w: "minmax(190px,1.6fr)", req: true, sort: "misafir" as SortKey },
  { key: "gece", w: "68px", sort: "gece" as SortKey },
  { key: "yet", w: "60px" },
  { key: "cocuk", w: "72px" },
  { key: "kanal", w: "136px" },
  { key: "bakiye", w: "118px" },
  { key: "hk", w: "110px" },
  { key: "islem", w: "118px", req: true },
];

export function ReservationsCenter({
  rows,
  today,
  currency = "EUR",
  hotelId,
}: {
  rows: ReservationRow[];
  today: string;
  currency?: string;
  hotelId?: string;
}) {
  const router = useRouter();
  useRealtimeSync({
    hotelId: hotelId ?? "",
    enabled: Boolean(hotelId),
    tables: ["reservations", "reservation_guests", "rooms", "payments"],
  });
  const [, startTransition] = useTransition();
  const [opening, startOpening] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const flatIdsRef = useRef<string[]>([]);

  const [search, setSearch] = useState("");
  const [fStatus, setFStatus] = useState("all");
  const [fRoom, setFRoom] = useState("");
  const [fGuest, setFGuest] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "giris", dir: "desc" });
  const [cols, setCols] = useState<Record<string, boolean>>({ gece: true, yet: true, cocuk: true, kanal: true, bakiye: true, hk: true });
  const [colsOpen, setColsOpen] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [cursor, setCursor] = useState(-1);
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [ctx, setCtx] = useState<{ x: number; y: number; id: string } | null>(null);
  const [toast, setToast] = useState<{ msg: string; tok: Tone } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const money = useMemo(() => {
    const fmt = new Intl.NumberFormat("tr-TR", { style: "currency", currency, maximumFractionDigits: 0 });
    return (cents: number) => fmt.format(Math.round(cents / 100));
  }, [currency]);

  const showToast = (msg: string, tok: Tone = "green") => {
    setToast({ msg, tok });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  };

  const open = (id: string, tab?: string) => {
    // In a transition so we can show the workspace shell immediately while the
    // server renders the detail — the click never feels dead.
    startOpening(() => {
      router.push(`/reservations?selected=${id}${tab ? `&tab=${tab}` : ""}`);
    });
  };

  // keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "") as string;
      const typing = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); searchRef.current?.focus(); return; }
      if (e.key === "/" && !typing) { e.preventDefault(); searchRef.current?.focus(); return; }
      if (e.key === "Escape") {
        if (ctx) { setCtx(null); return; }
        if (selected.length) { setSelected([]); return; }
        if (typing) searchRef.current?.blur();
        setCursor(-1);
        return;
      }
      if (typing) return;
      if (e.key === "ArrowDown") { e.preventDefault(); moveCursor(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); moveCursor(-1); }
      else if (e.key === "Enter") { const id = flatIdsRef.current[cursor]; if (id) open(id); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, selected, cursor]);

  const moveCursor = (d: number) => {
    const n = flatIdsRef.current.length;
    if (!n) return;
    setCursor((c) => {
      let nc = c < 0 ? (d > 0 ? 0 : n - 1) : c + d;
      nc = Math.max(0, Math.min(n - 1, nc));
      return nc;
    });
  };

  const parsed = useMemo(() => parseQuery(search), [search]);

  // filter + sort
  const list = useMemo(() => {
    const out = rows.filter((r) => {
      if (fStatus !== "all" && r.status !== fStatus) return false;
      if (fRoom.trim() && !(r.roomNumber ?? "").includes(fRoom.trim())) return false;
      if (fGuest.trim() && !r.guest.toLowerCase().includes(fGuest.trim().toLowerCase())) return false;
      if (!parsed.predicate(r, today)) return false;
      return true;
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    out.sort((a, b) => {
      if (sort.key === "misafir") {
        return a.lastName.toLowerCase() < b.lastName.toLowerCase() ? -dir : a.lastName.toLowerCase() > b.lastName.toLowerCase() ? dir : 0;
      }
      const get = (r: ReservationRow) =>
        sort.key === "giris" ? r.checkIn : sort.key === "cikis" ? r.checkOut : sort.key === "oda" ? Number(r.roomNumber ?? 0) : r.nights;
      const av = get(a), bv = get(b);
      return av < bv ? -dir : av > bv ? dir : 0;
    });
    return out;
  }, [rows, fStatus, fRoom, fGuest, parsed, today, sort]);

  // grouping
  const groups = useMemo(() => {
    if (groupBy === "none") return [{ key: "_", showHeader: false, label: "", tok: "gray" as Tone, items: list }];
    const keyOf = (r: ReservationRow): { key: string; label: string; tok: Tone } => {
      if (groupBy === "status") { const m = statusMeta(r.status); return { key: r.status, label: m.label, tok: m.tok }; }
      if (groupBy === "floor") { const f = r.floor ?? (r.roomNumber ? Math.floor(Number(r.roomNumber) / 100) : 0); return { key: "f" + f, label: f ? `${f}. Kat` : "Oda atanmamış", tok: "accent" }; }
      if (groupBy === "channel") return { key: r.channel || "—", label: r.channel || "—", tok: "blue" };
      return { key: "d" + r.checkIn, label: r.checkIn, tok: "accent" };
    };
    const map = new Map<string, { key: string; label: string; tok: Tone; items: ReservationRow[] }>();
    for (const r of list) {
      const g = keyOf(r);
      if (!map.has(g.key)) map.set(g.key, { ...g, items: [] });
      map.get(g.key)!.items.push(r);
    }
    return Array.from(map.values()).map((g) => ({ ...g, showHeader: true }));
  }, [list, groupBy]);

  // flat order for cursor + select-all
  const ordered = useMemo(() => {
    const out: ReservationRow[] = [];
    for (const g of groups) {
      if (g.showHeader && collapsed[g.key]) continue;
      out.push(...g.items);
    }
    return out;
  }, [groups, collapsed]);
  flatIdsRef.current = ordered.map((r) => r.id);
  const cursorId = cursor >= 0 ? flatIdsRef.current[cursor] : null;

  const visibleCols = ALL_COLS.filter((c) => c.req || cols[c.key]);
  const colTpl = visibleCols.map((c) => c.w).join(" ");
  const disp = (k: string) => (visibleCols.some((c) => c.key === k) ? "flex" : "none");

  const visibleIds = ordered.map((r) => r.id);
  const allSel = visibleIds.length > 0 && visibleIds.every((i) => selected.includes(i));
  const someSel = visibleIds.some((i) => selected.includes(i));

  const toggleSelect = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const selectAll = () =>
    setSelected((s) => (allSel ? s.filter((i) => !visibleIds.includes(i)) : Array.from(new Set([...s, ...visibleIds]))));

  // KPIs
  const kpis = useMemo(() => {
    const arr = (q: string) => () => setSearch(q);
    const inHouse = rows.filter((r) => r.status === "checked_in").length;
    const arrToday = rows.filter((r) => r.checkIn === today && (r.status === "confirmed" || r.status === "checked_in")).length;
    const depToday = rows.filter((r) => r.checkOut === today).length;
    const openBal = rows.filter((r) => r.balanceCents > 0 && r.status !== "cancelled").length;
    return [
      { label: "Toplam", value: rows.length, tok: "accent" as Tone, q: "", onClick: arr("") },
      { label: "Bugün Giriş", value: arrToday, tok: "green" as Tone, q: "bugün giriş", onClick: arr("bugün giriş") },
      { label: "Bugün Çıkış", value: depToday, tok: "amber" as Tone, q: "bugün çıkış", onClick: arr("bugün çıkış") },
      { label: "Konaklayan", value: inHouse, tok: "blue" as Tone, q: "konaklayan", onClick: arr("konaklayan") },
      { label: "Açık Bakiye", value: openBal, tok: "red" as Tone, q: "açık bakiye", onClick: arr("açık bakiye") },
    ];
  }, [rows, today]);

  const smartChips: { label: string; q: string }[] = [
    { label: "Tümü", q: "" }, { label: "Bugün Giriş", q: "bugün giriş" }, { label: "Bugün Çıkış", q: "bugün çıkış" },
    { label: "Konaklayan", q: "konaklayan" }, { label: "Açık Bakiye", q: "açık bakiye" }, { label: "VIP", q: "vip" },
    { label: "Yaklaşan", q: "yaklaşan" }, { label: "No-Show", q: "no-show" },
  ];
  const normSearch = search.trim().toLowerCase();

  const statusOptions = [
    ["all", "Tüm Durumlar"], ["inquiry", "Bekleyen"], ["confirmed", "Onaylı"], ["checked_in", "Konaklayan"],
    ["checked_out", "Çıkış Yapıldı"], ["cancelled", "İptal"], ["no_show", "No-Show"],
  ];

  // bulk
  const runBulkCheckin = () =>
    startTransition(async () => {
      const res = await bulkCheckInReservations(selected);
      if (res.ok) {
        showToast(`${res.count} check-in yapıldı${res.skipped ? ` · ${res.skipped} atlandı` : ""}.`, "green");
        setSelected([]);
        router.refresh();
      } else showToast(res.error ?? "Check-in başarısız.", "red");
    });
  const runBulkHK = () =>
    startTransition(async () => {
      const res = await bulkMarkRoomsCleanForReservations(selected);
      if (res.ok) { showToast(`${res.count} oda “Temiz” işaretlendi.`, "blue"); setSelected([]); router.refresh(); }
      else showToast(res.error ?? "Housekeeping güncellenemedi.", "red");
    });
  const runBulkMsg = () => showToast(`${selected.length} misafir için mesaj taslağı hazırlandı.`, "purple");
  const runBulkExport = () => {
    const head = ["ID", "Misafir", "Oda", "Giris", "Cikis", "Gece", "Durum", "Kanal", "BakiyeCent"];
    const picked = rows.filter((r) => selected.includes(r.id));
    const lines = [head.join(";")];
    picked.forEach((r) => lines.push([r.id, r.guest, r.roomNumber ?? "", r.checkIn, r.checkOut, String(r.nights), statusMeta(r.status).label, r.channel, String(r.balanceCents)].join(";")));
    try {
      const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "rezervasyonlar.csv"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* ignore */ }
    showToast(`${picked.length} rezervasyon CSV olarak indirildi.`, "green");
  };

  const resultText = `${list.length} / ${rows.length} rezervasyon`;
  const ctxRow = ctx ? rows.find((r) => r.id === ctx.id) : null;

  const arrow = (k: SortKey) => (sort.key === k ? (sort.dir === "asc" ? "▲" : "▼") : "↕");
  const setSortKey = (k: SortKey) => setSort((s) => ({ key: k, dir: s.key === k && s.dir === "asc" ? "desc" : "asc" }));

  const rowpad = density === "compact" ? "7px 12px" : "10px 12px";
  const rowfs = density === "compact" ? "12px" : "13px";

  return (
    <div className="flex flex-col gap-3 text-[var(--pms-text)]" style={{ ["--rowpad" as string]: rowpad, ["--rowfs" as string]: rowfs }}>
      {/* title */}
      <div className="flex items-end justify-between">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[1.4px] text-[var(--pms-accent)]">Ön Büro</div>
          <div className="mt-0.5 text-[26px] font-bold tracking-[0.2px]">Rezervasyon Merkezi</div>
        </div>
        <div className="text-xs text-[var(--pms-text-dim)]">{resultText}</div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {kpis.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={k.onClick}
            className="rounded-[13px] border bg-[var(--pms-card)] p-[14px_16px] text-left transition hover:border-[var(--pms-border-strong)]"
            style={{ borderColor: normSearch === k.q && k.q ? "var(--pms-accent)" : "var(--pms-border)" }}
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: v(k.tok), boxShadow: `0 0 0 3px ${soft(k.tok)}` }} />
              <span className="text-[10.5px] uppercase tracking-[0.7px] text-[var(--pms-text-dim)]">{k.label}</span>
            </div>
            <div className="text-[26px] font-bold leading-none tabular-nums">{k.value}</div>
          </button>
        ))}
      </div>

      {/* smart search */}
      <div className="rounded-[14px] border border-[var(--pms-border-strong)] bg-[var(--pms-card)] p-1">
        <div className="flex items-center gap-3 px-3 py-2">
          <span className="text-[17px] text-[var(--pms-accent)]">✦</span>
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setCursor(-1); }}
            placeholder="Doğal dille ara — örn. “bugün giriş yapan VIP”, “açık bakiyeli suite”, “Booking konaklayan”…"
            className="flex-1 border-none bg-transparent text-sm outline-none placeholder:text-[var(--pms-text-faint)]"
          />
          <span className="rounded-md border border-[var(--pms-border-strong)] px-1.5 py-0.5 text-[10px] text-[var(--pms-text-dim)]">/</span>
          {search ? (
            <button type="button" onClick={() => setSearch("")} className="h-6 w-6 rounded-md bg-[var(--pms-card2)] text-[var(--pms-text-dim)]">✕</button>
          ) : null}
        </div>
        {parsed.tokens.length ? (
          <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 pt-0.5">
            <span className="text-[11px] text-[var(--pms-text-faint)]">Anlaşıldı:</span>
            {parsed.tokens.map((tk) => (
              <span key={tk.label} className="flex items-center gap-1.5 rounded-[7px] bg-[var(--pms-accent-soft)] py-0.5 pl-2.5 pr-1 text-xs font-semibold text-[var(--pms-accent)]">
                {tk.label}
                <span
                  onMouseDown={(e) => { e.preventDefault(); const re = new RegExp(esc(tk.phrase), "ig"); setSearch((q) => q.replace(re, " ").replace(/\s+/g, " ").trim()); }}
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-[5px] bg-black/10"
                >✕</span>
              </span>
            ))}
            {parsed.free ? <span className="text-xs italic text-[var(--pms-text-dim)]">“{parsed.free}” metni</span> : null}
          </div>
        ) : null}
      </div>

      {/* smart chips + tools */}
      <div className="flex flex-wrap items-center gap-2">
        {smartChips.map((c) => {
          const on = normSearch === c.q;
          return (
            <button
              key={c.label}
              type="button"
              onClick={() => setSearch(c.q)}
              className="rounded-[20px] border px-3.5 py-1.5 text-[12.5px] font-semibold"
              style={{ background: on ? "var(--pms-accent)" : "var(--pms-card2)", color: on ? "#fff" : "var(--pms-text-dim)", borderColor: on ? "var(--pms-accent)" : "var(--pms-border)" }}
            >{c.label}</button>
          );
        })}
        <div className="ml-auto flex items-center gap-2">
          <select
            value={groupBy}
            onChange={(e) => { setGroupBy(e.target.value as GroupBy); setCursor(-1); }}
            className="h-[34px] rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2.5 text-[12.5px] font-semibold outline-none"
          >
            <option value="none">Gruplama yok</option>
            <option value="status">Duruma göre</option>
            <option value="floor">Kata göre</option>
            <option value="channel">Kanala göre</option>
            <option value="date">Giriş gününe göre</option>
          </select>
          <button type="button" title="Yoğunluk" onClick={() => setDensity((d) => (d === "comfortable" ? "compact" : "comfortable"))} className="h-[34px] w-9 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm">{density === "comfortable" ? "▤" : "▦"}</button>
          <div className="relative">
            <button type="button" onClick={() => setColsOpen((o) => !o)} className="flex h-[34px] items-center gap-1.5 rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-[12.5px] font-semibold">⚏ Sütunlar ⌄</button>
            {colsOpen ? (
              <div className="absolute right-0 top-10 z-40 w-48 rounded-[11px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-1.5 shadow-[var(--pms-shadow)]">
                <div className="px-2.5 py-1.5 text-[11px] text-[var(--pms-text-dim)]">Görünen Sütunlar</div>
                {[["gece", "Gece"], ["yet", "Yetişkin"], ["cocuk", "Çocuk"], ["kanal", "Kanal"], ["bakiye", "Bakiye"], ["hk", "Housekeeping"]].map(([k, l]) => (
                  <div key={k} onMouseDown={(e) => { e.preventDefault(); setCols((c) => ({ ...c, [k]: !c[k] })); }} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[12.5px] hover:bg-[var(--pms-card)]">
                    <span className="flex h-4 w-4 items-center justify-center rounded-[5px] border-[1.5px] text-[10px] text-white" style={{ borderColor: cols[k] ? "var(--pms-accent)" : "var(--pms-border-strong)", background: cols[k] ? "var(--pms-accent)" : "transparent" }}>{cols[k] ? "✓" : ""}</span>
                    {l}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* legend */}
      <div className="flex flex-wrap items-center gap-4">
        <span className="text-[10.5px] uppercase tracking-[1px] text-[var(--pms-text-faint)]">Lejant</span>
        {[["VIP", "purple"], ["Tekrar Gelen", "amber"], ["Not / Uyarı", "red"], ["Kara Liste", "gray"]].map(([l, t]) => (
          <div key={l} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: v(t as Tone) }} /><span className="text-xs text-[var(--pms-text-dim)]">{l}</span></div>
        ))}
      </div>

      {/* table */}
      <div className="pms-touch-scroll overflow-x-auto rounded-[14px] border border-[var(--pms-border)] bg-[var(--pms-card2)]">
        <div className="w-max min-w-[900px] sm:min-w-[1120px]">
        {/* header */}
        <div className="grid items-center border-b border-[var(--pms-border-strong)] bg-[var(--pms-card)]" style={{ gridTemplateColumns: colTpl }}>
          <div className="items-center pl-3.5" style={{ display: disp("sel") }}>
            <span onMouseDown={(e) => { e.preventDefault(); selectAll(); }} className="flex h-[17px] w-[17px] cursor-pointer items-center justify-center rounded-[5px] border-[1.5px] text-[11px] text-white" style={{ borderColor: allSel || someSel ? "var(--pms-accent)" : "var(--pms-border-strong)", background: allSel ? "var(--pms-accent)" : "transparent" }}>{allSel ? "✓" : someSel ? "–" : ""}</span>
          </div>
          <Hd label="DURUM" k="durum" disp={disp} />
          <HdSort label="GİRİŞ" col="giris" disp={disp} arrow={arrow} sortKey={sort.key} onClick={() => setSortKey("giris")} />
          <HdSort label="ÇIKIŞ" col="cikis" disp={disp} arrow={arrow} sortKey={sort.key} onClick={() => setSortKey("cikis")} />
          <HdSort label="ODA" col="oda" disp={disp} arrow={arrow} sortKey={sort.key} onClick={() => setSortKey("oda")} />
          <HdSort label="MİSAFİR" col="misafir" disp={disp} arrow={arrow} sortKey={sort.key} onClick={() => setSortKey("misafir")} />
          <HdSort label="GECE" col="gece" disp={disp} arrow={arrow} sortKey={sort.key} onClick={() => setSortKey("gece")} center />
          <Hd label="YET." k="yet" disp={disp} center />
          <Hd label="ÇOCUK" k="cocuk" disp={disp} center />
          <Hd label="KANAL" k="kanal" disp={disp} />
          <Hd label="BAKİYE" k="bakiye" disp={disp} end />
          <Hd label="HK" k="hk" disp={disp} end />
          <Hd label="İŞLEM" k="islem" disp={disp} end />
        </div>
        {/* filter row */}
        <div className="grid border-b border-[var(--pms-border)] bg-[var(--pms-card2)]" style={{ gridTemplateColumns: colTpl }}>
          <div style={{ display: disp("sel") }} />
          <div className="p-2" style={{ display: disp("durum") }}>
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="h-8 w-full rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-2 text-xs outline-none">
              {statusOptions.map(([val, lab]) => <option key={val} value={val}>{lab}</option>)}
            </select>
          </div>
          <div style={{ display: disp("giris") }} />
          <div style={{ display: disp("cikis") }} />
          <div className="p-2" style={{ display: disp("oda") }}><input value={fRoom} onChange={(e) => setFRoom(e.target.value)} placeholder="Oda" className="h-8 w-full rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-2 text-xs outline-none" /></div>
          <div className="p-2" style={{ display: disp("misafir") }}><input value={fGuest} onChange={(e) => setFGuest(e.target.value)} placeholder="Misafir adı…" className="h-8 w-full rounded-lg border border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-2 text-xs outline-none" /></div>
          {["gece", "yet", "cocuk", "kanal", "bakiye", "hk", "islem"].map((k) => <div key={k} style={{ display: disp(k) }} />)}
        </div>
        {/* groups + rows */}
        {groups.map((g) => (
          <div key={g.key}>
            {g.showHeader ? (
              <div onMouseDown={(e) => { e.preventDefault(); setCollapsed((c) => ({ ...c, [g.key]: !c[g.key] })); }} className="flex cursor-pointer items-center gap-2.5 border-b border-[var(--pms-border)] bg-[var(--pms-card)] px-4 py-2.5">
                <span className="w-3 text-[11px] text-[var(--pms-text-dim)]">{collapsed[g.key] ? "▶" : "▼"}</span>
                <span className="h-2 w-2 rounded-[3px]" style={{ background: v(g.tok) }} />
                <span className="text-[12.5px] font-semibold">{g.label}</span>
                <span className="rounded-[10px] bg-[var(--pms-card2)] px-2 py-px text-[11px] tabular-nums text-[var(--pms-text-dim)]">{g.items.length}</span>
                {(() => { const bal = g.items.reduce((a, r) => a + Math.max(0, r.balanceCents), 0); return bal > 0 ? <span className="ml-auto text-[11.5px] font-semibold tabular-nums text-[var(--pms-red)]">Bakiye {money(bal)}</span> : null; })()}
              </div>
            ) : null}
            {!g.showHeader || !collapsed[g.key] ? (
              <div className="grid" style={{ gridTemplateColumns: colTpl }}>
                {g.items.map((r) => {
                  const sm = statusMeta(r.status);
                  const hk = hkMeta(r.hkStatus);
                  const faded = r.status === "cancelled" || r.status === "checked_out" || r.status === "no_show";
                  const sel = selected.includes(r.id);
                  const isCursor = r.id === cursorId;
                  const flags: { t: Tone; title: string }[] = [];
                  if (r.vip) flags.push({ t: "purple", title: "VIP" });
                  if (r.hasNote) flags.push({ t: "red", title: "Not / Uyarı" });
                  if (r.blacklist) flags.push({ t: "gray", title: "Kara Liste" });
                  const subIcon = r.email ? "✉" : r.phone ? "✆" : "#";
                  const sub = r.email || r.phone || `ID ${r.id.slice(0, 8)}`;
                  return (
                    <div
                      key={r.id}
                      onMouseDown={(e) => { if (e.button === 0) open(r.id); }}
                      onContextMenu={(e) => { e.preventDefault(); setCtx({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 280), id: r.id }); }}
                      className="grid cursor-pointer items-center border-b border-[var(--pms-border)] hover:bg-[var(--pms-card)]"
                      style={{ gridTemplateColumns: "subgrid", gridColumn: "1 / -1", background: sel ? "var(--pms-accent-soft)" : faded ? "transparent" : "var(--pms-card2)", boxShadow: isCursor ? "inset 3px 0 0 var(--pms-accent)" : "none" }}
                    >
                      <div className="items-center pl-3.5" style={{ display: disp("sel") }}>
                        <span onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); toggleSelect(r.id); }} className="flex h-[17px] w-[17px] flex-none cursor-pointer items-center justify-center rounded-[5px] border-[1.5px] text-[11px] text-white" style={{ borderColor: sel ? "var(--pms-accent)" : "var(--pms-border-strong)", background: sel ? "var(--pms-accent)" : "transparent" }}>{sel ? "✓" : ""}</span>
                      </div>
                      <div style={{ display: disp("durum"), padding: "var(--rowpad)" }}><span className="whitespace-nowrap rounded-[20px] px-2.5 py-1 text-[11px] font-semibold" style={{ background: soft(sm.tok), color: v(sm.tok) }}>{sm.label}</span></div>
                      <div className="tabular-nums text-[var(--pms-text-dim)]" style={{ display: disp("giris"), padding: "var(--rowpad)", fontSize: "var(--rowfs)" }}>{r.checkIn}</div>
                      <div className="tabular-nums text-[var(--pms-text-dim)]" style={{ display: disp("cikis"), padding: "var(--rowpad)", fontSize: "var(--rowfs)" }}>{r.checkOut}</div>
                      <div className="items-center gap-1.5 font-semibold tabular-nums" style={{ display: disp("oda"), padding: "var(--rowpad)" }}><span className="text-[13px] text-[var(--pms-accent)]">⌂</span>{r.roomNumber ?? "—"}</div>
                      <div className="min-w-0 flex-col justify-center gap-0.5" style={{ display: disp("misafir"), padding: "var(--rowpad)" }}>
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13.5px] font-semibold text-[var(--pms-accent)]">{r.guest}</span>
                          {flags.map((f, i) => <span key={i} title={f.title} className="h-2 w-2 flex-none rounded-full" style={{ background: v(f.t) }} />)}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--pms-text-faint)]"><span>{subIcon}</span><span className="truncate">{sub}</span></div>
                      </div>
                      <div className="justify-center tabular-nums" style={{ display: disp("gece"), padding: "var(--rowpad)", fontSize: "var(--rowfs)" }}>{r.nights}</div>
                      <div className="justify-center tabular-nums text-[var(--pms-text-dim)]" style={{ display: disp("yet"), padding: "var(--rowpad)", fontSize: "var(--rowfs)" }}>{r.adults}</div>
                      <div className="justify-center tabular-nums text-[var(--pms-text-dim)]" style={{ display: disp("cocuk"), padding: "var(--rowpad)", fontSize: "var(--rowfs)" }}>{r.children}</div>
                      <div className="truncate text-xs text-[var(--pms-text-dim)]" style={{ display: disp("kanal"), padding: "var(--rowpad)" }}>{r.channel}</div>
                      <div className="justify-end font-semibold tabular-nums" style={{ display: disp("bakiye"), padding: "var(--rowpad)", fontSize: "var(--rowfs)", color: r.balanceCents > 0 ? "var(--pms-red)" : "var(--pms-text-faint)" }}>{r.balanceCents > 0 ? money(r.balanceCents) : "—"}</div>
                      <div className="justify-end" style={{ display: disp("hk"), padding: "var(--rowpad)" }}><span className="whitespace-nowrap rounded-[7px] px-2.5 py-1 text-[11px] font-semibold" style={{ background: soft(hk.tok), color: v(hk.tok) }}>{hk.label}</span></div>
                      <div className="justify-end gap-1 pr-3" style={{ display: disp("islem") }}>
                        <button onMouseDown={(e) => { e.stopPropagation(); open(r.id); }} title="Aç" className="h-7 w-7 rounded-[7px] border border-[var(--pms-border)] bg-[var(--pms-card2)] text-[13px] text-[var(--pms-text-dim)]">▤</button>
                        <button onMouseDown={(e) => { e.stopPropagation(); open(r.id, "folio"); }} title="Folyo" className="h-7 w-7 rounded-[7px] border border-[var(--pms-border)] bg-[var(--pms-card2)] text-[13px] text-[var(--pms-text-dim)]">≣</button>
                        <button onMouseDown={(e) => { e.stopPropagation(); const rect = (e.currentTarget as HTMLElement).getBoundingClientRect(); setCtx({ x: rect.left - 180, y: rect.bottom + 4, id: r.id }); }} title="Daha fazla" className="h-7 w-7 rounded-[7px] border border-[var(--pms-border)] bg-[var(--pms-card2)] text-[13px] text-[var(--pms-text-dim)]">⋯</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ))}
        {list.length === 0 ? (
          <div className="p-14 text-center text-sm text-[var(--pms-text-dim)]">
            Bu filtrelere uygun rezervasyon bulunamadı.
            <div className="mt-2.5"><button type="button" onClick={() => { setSearch(""); setFStatus("all"); setFRoom(""); setFGuest(""); }} className="rounded-[9px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-4 py-2 text-[12.5px] font-semibold">Filtreleri Temizle</button></div>
          </div>
        ) : null}
        </div>
      </div>

      {/* bulk bar */}
      {selected.length ? (
        <div className="fixed bottom-6 left-1/2 z-[75] flex -translate-x-1/2 items-center gap-1.5 rounded-[14px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] py-2.5 pl-4 pr-2.5 shadow-[var(--pms-shadow)]">
          <span className="mr-1.5 text-[13px] font-semibold">{selected.length} seçildi</span>
          <BulkBtn onClick={runBulkCheckin} tone="green">→ Check-in</BulkBtn>
          <BulkBtn onClick={runBulkHK} tone="blue">✦ Temiz İşaretle</BulkBtn>
          <BulkBtn onClick={runBulkMsg} tone="purple">✉ Mesaj</BulkBtn>
          <button type="button" onClick={runBulkExport} className="flex h-[34px] items-center gap-1.5 rounded-[9px] bg-[var(--pms-card2)] px-3 text-[12.5px] font-semibold">⤓ CSV</button>
          <div className="mx-1 h-5 w-px bg-[var(--pms-border)]" />
          <button type="button" onClick={() => setSelected([])} title="Seçimi temizle" className="h-[34px] w-[34px] rounded-[9px] bg-[var(--pms-card2)] text-sm text-[var(--pms-text-dim)]">✕</button>
        </div>
      ) : null}

      {/* context menu */}
      {ctx && ctxRow ? (
        <div className="fixed inset-0 z-[80]" onMouseDown={() => setCtx(null)} onContextMenu={(e) => { e.preventDefault(); setCtx(null); }}>
          <div className="absolute min-w-[210px] rounded-[11px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-1.5 shadow-[var(--pms-shadow)]" style={{ left: ctx.x, top: ctx.y }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="mb-1 border-b border-[var(--pms-border)] px-2.5 pb-2 pt-1.5 text-[11px] text-[var(--pms-text-dim)]">Oda {ctxRow.roomNumber ?? "—"} · {ctxRow.guest}</div>
            <CtxItem glyph="▤" onClick={() => { open(ctxRow.id); setCtx(null); }}>Detayları Aç</CtxItem>
            <CtxItem glyph="☺" onClick={() => { open(ctxRow.id, "guest"); setCtx(null); }}>Misafir Kartı</CtxItem>
            <CtxItem glyph="≣" onClick={() => { open(ctxRow.id, "folio"); setCtx(null); }}>Folyo</CtxItem>
            <CtxItem glyph="▦" onClick={() => { router.push("/reception"); setCtx(null); }}>Oda Planında Aç</CtxItem>
            <div className="mx-1.5 my-1 h-px bg-[var(--pms-border)]" />
            {ctxRow.status === "confirmed" ? <CtxItem glyph="→" onClick={() => { setSelected([ctxRow.id]); setCtx(null); runBulkCheckin(); }}>Check-in</CtxItem> : null}
            <CtxItem glyph="✕" danger onClick={() => { open(ctxRow.id); setCtx(null); }}>İptal / İşlemler</CtxItem>
          </div>
        </div>
      ) : null}

      {/* opening skeleton: instant feedback while the reservation workspace loads */}
      {opening ? (
        <div className="fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" />
          <div className="absolute inset-0 flex items-stretch justify-center overflow-hidden sm:items-start sm:p-4">
            <div className="relative z-10 flex min-h-full w-full flex-col bg-white shadow-2xl sm:my-2 sm:min-h-[24rem] sm:max-w-[min(96vw,96rem)] sm:rounded-2xl">
              <div className="flex items-center justify-between border-b px-5 py-4">
                <div className="space-y-2">
                  <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
                  <div className="h-3 w-72 animate-pulse rounded bg-slate-100" />
                </div>
                <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
              </div>
              <div className="space-y-3 p-5">
                <div className="h-10 w-full max-w-xl animate-pulse rounded-xl bg-slate-100" />
                <div className="grid gap-3 lg:grid-cols-[20rem_1fr]">
                  <div className="hidden h-64 animate-pulse rounded-2xl bg-slate-100 lg:block" />
                  <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* toast */}
      {toast ? (
        <div className="fixed bottom-[84px] left-1/2 z-[90] flex -translate-x-1/2 items-center gap-2.5 rounded-[11px] border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] px-4 py-2.5 shadow-[var(--pms-shadow)]">
          <span className="h-2 w-2 rounded-full" style={{ background: v(toast.tok) }} />
          <span className="text-[13px] font-medium">{toast.msg}</span>
        </div>
      ) : null}
    </div>
  );
}

function Hd({ label, k, disp, center, end }: { label: string; k: string; disp: (k: string) => string; center?: boolean; end?: boolean }) {
  return <div className="px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.5px] text-[var(--pms-text-dim)]" style={{ display: disp(k), justifyContent: center ? "center" : end ? "flex-end" : undefined }}>{label}</div>;
}
function HdSort({ label, col, disp, arrow, sortKey, onClick, center }: { label: string; col: SortKey; disp: (k: string) => string; arrow: (k: SortKey) => string; sortKey: SortKey; onClick: () => void; center?: boolean }) {
  return (
    <div onClick={onClick} className="cursor-pointer select-none items-center gap-1.5 px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.5px] text-[var(--pms-text-dim)]" style={{ display: disp(col), justifyContent: center ? "center" : undefined }}>
      {label}<span className="text-[10px]" style={{ color: sortKey === col ? "var(--pms-accent)" : "var(--pms-text-faint)" }}>{arrow(col)}</span>
    </div>
  );
}
function BulkBtn({ children, onClick, tone }: { children: React.ReactNode; onClick: () => void; tone: Tone }) {
  return <button type="button" onClick={onClick} className="flex h-[34px] items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-semibold" style={{ background: soft(tone), color: v(tone) }}>{children}</button>;
}
function CtxItem({ children, glyph, onClick, danger }: { children: React.ReactNode; glyph: string; onClick: () => void; danger?: boolean }) {
  return (
    <div onMouseDown={(e) => { e.preventDefault(); onClick(); }} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[12.5px] hover:bg-[var(--pms-card)]" style={{ color: danger ? "var(--pms-red)" : "var(--pms-text)" }}>
      <span className="w-4 text-center" style={{ color: danger ? "var(--pms-red)" : "var(--pms-text-dim)" }}>{glyph}</span>{children}
    </div>
  );
}
