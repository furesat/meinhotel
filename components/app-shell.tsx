"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  ClipboardList,
  Home,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  Users,
  WalletCards,
} from "@/components/ui/icons";
import { logoutAction } from "@/server/actions/auth";
import { LanguageSwitcher } from "@/components/language-switcher";
import { WindowLauncher } from "@/components/windows/window-launcher";
import { cn } from "@/lib/utils";
import type { AppLanguage, Dictionary } from "@/lib/i18n";

type NavStrings = Dictionary["nav"];
type ShellStrings = Dictionary["shell"];

export type ShellKpis = { arrivals: number; departures: number; inHouse: number; freeRooms: number; dirtyRooms: number; outOfOrder: number };

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  section: "Operasyon" | "Ön Büro" | "Finans / POS" | "Yönetim";
  count?: string;
};

function buildNav(nav: NavStrings): NavItem[] {
  return [
    { href: "/dashboard", label: nav.dashboard, icon: LayoutDashboard, section: "Operasyon" },
    { href: "/reception", label: "Resepsiyon", icon: Calendar, section: "Operasyon" },
    { href: "/reservations", label: nav.reservations, icon: ClipboardList, section: "Operasyon" },
    { href: "/calendar", label: nav.calendar, icon: Calendar, section: "Operasyon" },
    { href: "/room-rack", label: nav.roomRack, icon: Home, section: "Operasyon" },
    { href: "/housekeeping", label: nav.housekeeping, icon: Sparkles, section: "Operasyon" },
    { href: "/guests", label: nav.guests, icon: Users, section: "Ön Büro" },
    { href: "/rooms", label: nav.rooms, icon: Home, section: "Ön Büro" },
    { href: "/rooms/categories", label: "Oda Tipleri", icon: Home, section: "Ön Büro" },
    { href: "/rooms/available", label: "Müsait Odalar", icon: Home, section: "Ön Büro" },
    { href: "/rooms/type-availability", label: "Tip Müsaitliği", icon: Home, section: "Ön Büro" },
    { href: "/reservations/groups", label: "Gruplar", icon: Users, section: "Ön Büro" },
    { href: "/invoices", label: nav.invoices, icon: WalletCards, section: "Finans / POS" },
    { href: "/invoices/bulk-create", label: "Toplu Fatura", icon: WalletCards, section: "Finans / POS" },
    { href: "/invoices/credit-control", label: "Kredi Kontrol", icon: WalletCards, section: "Finans / POS" },
    { href: "/payments", label: nav.payments, icon: WalletCards, section: "Finans / POS" },
    { href: "/front-cash", label: "Ön Kasa", icon: WalletCards, section: "Finans / POS" },
    { href: "/pos", label: nav.pos, icon: ShoppingCart, section: "Finans / POS" },
    { href: "/reports/revenue", label: "Gelir Raporu", icon: BarChart3, section: "Yönetim" },
    { href: "/reports/folio-operations", label: "Folyo İşlemleri", icon: BarChart3, section: "Yönetim" },
    { href: "/dashboard/rates", label: "Fiyat Yönetimi", icon: BarChart3, section: "Yönetim" },
    { href: "/dashboard/rates/calendar", label: "Fiyat Takvimi", icon: Calendar, section: "Yönetim" },
    { href: "/dashboard/rates/rate-plans", label: "Fiyat Planları", icon: BarChart3, section: "Yönetim" },
    { href: "/dashboard/rates/child-pricing", label: "Çocuk Fiyatları", icon: Users, section: "Yönetim" },
    { href: "/dashboard/rates/age-policy", label: "Yaş Politikası", icon: Users, section: "Yönetim" },
    { href: "/settings", label: nav.settings, icon: Settings, section: "Yönetim" },
  ];
}

const THEME_KEY = "meinhotel_design_theme";
const DENSITY_KEY = "meinhotel_design_density";

export function AppShell({
  children,
  userEmail,
  hotelName,
  language,
  nav,
  shell,
  kpis,
}: {
  children: React.ReactNode;
  userEmail: string;
  hotelName: string | null;
  language: AppLanguage;
  nav: NavStrings;
  shell: ShellStrings;
  kpis?: ShellKpis;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [query, setQuery] = useState("");
  const [clock, setClock] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [optimisticPath, setOptimisticPath] = useState<string | null>(null);
  const navItems = useMemo(() => buildNav(nav), [nav]);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem(THEME_KEY);
    const storedDensity = window.localStorage.getItem(DENSITY_KEY);
    if (storedTheme === "light" || storedTheme === "dark") setTheme(storedTheme);
    if (storedDensity === "comfortable" || storedDensity === "compact") setDensity(storedDensity);
    const tick = () => setClock(new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(new Date()));
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.pmsTheme = theme;
    document.documentElement.dataset.pmsDensity = density;
    window.localStorage.setItem(THEME_KEY, theme);
    window.localStorage.setItem(DENSITY_KEY, density);
  }, [theme, density]);

  useEffect(() => {
    setOptimisticPath(null);
    if (process.env.NODE_ENV === "development") {
      performance.mark("pms-menu-active");
      try { performance.measure("pms:menu-click-to-active", "pms-menu-click", "pms-menu-active"); } catch {}
    }
  }, [pathname]);

  function markNavigation(href: string) {
    setOptimisticPath(href);
    if (process.env.NODE_ENV === "development") performance.mark("pms-menu-click");
  }

  const today = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "short" }).format(new Date());
  const effectivePath = optimisticPath ?? pathname;
  const activeSection = navItems.find((item) => effectivePath === item.href || effectivePath.startsWith(`${item.href}/`))?.section ?? "Operasyon";
  const filteredNav = query.trim()
    ? navItems.filter((item) => item.label.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr")))
    : navItems;
  const sections = ["Operasyon", "Ön Büro", "Finans / POS", "Yönetim"] as const;

  return (
    <div className="min-h-screen overflow-hidden bg-[var(--pms-bg)] font-sans text-[var(--pms-text)] antialiased">
      <header className="relative z-30 border-b border-[var(--pms-border)] bg-[var(--pms-panel)]">
        <div className="flex items-center gap-4 px-4 py-2.5">
          <Link href="/dashboard" className="flex min-w-[250px] items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--pms-accent)] text-sm font-bold tracking-wide text-white shadow-sm">GM</div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-[0.01em]">{hotelName ?? shell.noHotelYet}</p>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--pms-text-dim)]">
                <span className="font-semibold tabular-nums text-[var(--pms-text)]">{clock}</span>
                <span className="h-1 w-1 rounded-full bg-[var(--pms-text-faint)]" />
                <span>{today}</span>
                <span className="rounded-md bg-[var(--pms-accent-soft)] px-2 py-0.5 font-semibold text-[var(--pms-accent)]">Resepsiyon</span>
              </div>
            </div>
          </Link>

          <form
            className="mx-auto hidden w-full max-w-xl md:block"
            onSubmit={(event) => {
              event.preventDefault();
              if (query.trim()) router.push(`/reservations?q=${encodeURIComponent(query.trim())}`);
            }}
          >
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pms-text-faint)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Misafir, oda veya rezervasyon ara…"
                className="h-10 w-full rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] pl-10 pr-16 text-sm text-[var(--pms-text)] outline-none placeholder:text-[var(--pms-text-faint)] focus:border-[var(--pms-accent)]"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md border border-[var(--pms-border-strong)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pms-text-dim)]">⌘K</span>
            </div>
          </form>

          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={() => { if (effectivePath.startsWith("/reception")) window.dispatchEvent(new CustomEvent("meinhotel:new-reservation")); else router.push("/reservations?selected=new"); }} className="hidden h-9 items-center rounded-[10px] bg-[var(--pms-accent)] px-4 text-sm font-semibold text-white sm:flex">＋ Yeni Rezervasyon</button>
            <button type="button" title="Tema değiştir" onClick={() => setTheme((v) => (v === "dark" ? "light" : "dark"))} className="h-9 w-9 rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm">{theme === "dark" ? "☀" : "☾"}</button>
            <button type="button" title="Yoğunluk" onClick={() => setDensity((v) => (v === "comfortable" ? "compact" : "comfortable"))} className="h-9 w-9 rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm">{density === "comfortable" ? "▤" : "▦"}</button>
            <button type="button" title="Komut paleti" onClick={() => setPaletteOpen((value) => !value)} className="h-9 w-9 rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm">⌘</button>
            <WindowLauncher language={language} />
            <form action={logoutAction}>
              <button type="submit" className="flex h-9 items-center gap-2 rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-xs font-semibold text-[var(--pms-text)]"><LogOut className="h-4 w-4 text-rose-400" />{shell.logout}</button>
            </form>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto px-4 pb-3">
          {[
            { label: "Bekleyen Giriş", value: kpis?.arrivals ?? 0, href: "/reservations?filter=arrivals", tone: "green" },
            { label: "Bekleyen Çıkış", value: kpis?.departures ?? 0, href: "/reservations?filter=departures", tone: "amber" },
            { label: "Konaklayan", value: kpis?.inHouse ?? 0, href: "/reservations?filter=in_house", tone: "blue" },
            { label: "Boş Oda", value: kpis?.freeRooms ?? 0, href: "/room-rack", tone: "gray" },
            { label: "Kirli Oda", value: kpis?.dirtyRooms ?? 0, href: "/housekeeping?status=dirty", tone: "amber" },
            { label: "Kullanım dışı", value: kpis?.outOfOrder ?? 0, href: "/room-rack?status=out_of_order", tone: "red" },
          ].map((item) => (
            <Link key={item.label} href={item.href} onMouseDown={() => markNavigation(item.href)} onClick={() => markNavigation(item.href)} className="flex min-w-[132px] items-center gap-3 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card)] px-3.5 py-2 hover:border-[var(--pms-border-strong)]">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: `var(--pms-${item.tone})`, boxShadow: `0 0 0 3px var(--pms-${item.tone}-soft)` }} />
              <span><span className="block text-lg font-bold leading-none tabular-nums">{item.value}</span><span className="mt-0.5 block whitespace-nowrap text-[10.5px] text-[var(--pms-text-dim)]">{item.label}</span></span>
            </Link>
          ))}
        </div>
      </header>

      <div className="flex h-[calc(100vh-112px)] min-h-0">
        <aside className="hidden w-[222px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-[var(--pms-border)] bg-[var(--pms-panel)] px-2.5 py-3 lg:flex">
          {sections.map((section) => {
            const items = filteredNav.filter((item) => item.section === section);
            if (!items.length) return null;
            return (
              <div key={section} className="mb-2">
                <div className="px-2 py-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)]">{section}</div>
                {items.map((item) => {
                  const active = effectivePath === item.href || effectivePath.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link key={item.href} href={item.href} onMouseDown={() => markNavigation(item.href)} onClick={() => markNavigation(item.href)} className={cn("flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[13px] font-medium transition hover:bg-[var(--pms-card)]", active ? "bg-[var(--pms-accent-soft)] text-[var(--pms-accent)]" : "text-[var(--pms-text)]")}>
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {active ? <span className="h-1.5 w-1.5 rounded-sm bg-[var(--pms-accent)]" /> : null}
                    </Link>
                  );
                })}
              </div>
            );
          })}
          <div className="mt-auto space-y-2 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] p-3">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)]"><span>Lejant</span><span className="normal-case tracking-normal text-[var(--pms-text-dim)]">Durum</span></div>
            {[
              ["Konaklayan", "var(--pms-blue-soft)", "var(--pms-blue)"],
              ["Bekleyen Giriş", "var(--pms-green-soft)", "var(--pms-green)"],
              ["Bekleyen Çıkış", "var(--pms-amber-soft)", "var(--pms-amber)"],
              ["Açık Bakiye", "var(--pms-red-soft)", "var(--pms-red)"],
              ["VIP", "var(--pms-purple-soft)", "var(--pms-purple)"],
            ].map(([label, fill, accent]) => (
              <div key={label} className="flex items-center gap-2.5 px-0.5 py-0.5 text-xs text-[var(--pms-text-dim)]">
                <span className="h-3.5 w-3.5 rounded" style={{ background: fill, borderLeft: `3px solid ${accent}` }} />
                {label}
              </div>
            ))}
            <div className="h-px bg-[var(--pms-border)]" />
            <div className="mb-2 text-[11px] text-[var(--pms-text-dim)]">Housekeeping</div>
            <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]"><span className="rounded-lg bg-[var(--pms-green-soft)] py-1.5 font-bold text-[var(--pms-green)]">—<br/>Temiz</span><span className="rounded-lg bg-[var(--pms-amber-soft)] py-1.5 font-bold text-[var(--pms-amber)]">—<br/>Kirli</span><span className="rounded-lg bg-[var(--pms-blue-soft)] py-1.5 font-bold text-[var(--pms-blue)]">—<br/>Kontrol</span></div>
          </div>
          <LanguageSwitcher language={language} label={shell.language} />
          <p className="px-2 text-[11px] text-[var(--pms-text-dim)]">{shell.loggedInAs}<br/><span className="text-[var(--pms-text)]">{userEmail}</span></p>
        </aside>

        <main className="min-w-0 flex-1 overflow-auto bg-[var(--pms-bg)] p-3 text-[length:var(--pms-fs)] sm:p-4">
          {paletteOpen ? (
            <button aria-label="Komut paletini kapat" className="fixed inset-0 z-40 bg-black/45" onClick={() => setPaletteOpen(false)}>
              <div className="mx-auto mt-24 w-[min(560px,calc(100vw-2rem))] animate-[popIn_.12s_ease-out] rounded-2xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-3 text-left shadow-[var(--pms-shadow)]" onClick={(event) => event.stopPropagation()}>
                <div className="mb-2 px-2 text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)]">Komut Paleti</div>
                <div className="grid gap-1">
                  {[
                    ["＋", "Yeni Rezervasyon", "/reservations?selected=new"],
                    ["⌕", "Misafir / Oda Ara", "/reservations"],
                    ["→", "Check-in işlemi başlat", "/reservations?filter=arrivals"],
                    ["←", "Check-out işlemi başlat", "/reservations?filter=departures"],
                    ["▦", "Oda Planı — Zaman Çizelgesi", "/calendar"],
                    ["▣", "Yoğunluk Izgarası", "/room-rack"],
                    ["≣", "Liste Görünümü", "/reservations"],
                    ["₺", "Ön Kasa / POS", "/front-cash"],
                  ].map(([glyph, label, href]) => (
                    <Link key={label} href={href} onClick={() => setPaletteOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--pms-text)] hover:bg-[var(--pms-card)]">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--pms-card2)] text-[var(--pms-text-dim)]">{glyph}</span>
                      <span className="flex-1">{label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </button>
          ) : null}
          <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-[var(--pms-border)] pb-3 lg:hidden">
            {navItems.filter((item) => item.section === activeSection).map((item) => <Link key={item.href} href={item.href} onMouseDown={() => markNavigation(item.href)} onClick={() => markNavigation(item.href)} className="rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card)] px-3 py-1.5 text-xs">{item.label}</Link>)}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
