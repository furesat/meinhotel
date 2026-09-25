"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
import { useWindows } from "@/components/windows/window-context";
import { cn } from "@/lib/utils";
import type { AppLanguage, Dictionary } from "@/lib/i18n";

type NavStrings = Dictionary["nav"];
type ShellStrings = Dictionary["shell"];

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  section: string;
  count?: string;
};

function buildNav(nav: NavStrings, modules: { vacationRentals?: boolean } = {}): NavItem[] {
  const items: NavItem[] = [
    {
      href: "/dashboard",
      label: nav.dashboard,
      icon: LayoutDashboard,
      section: nav.sections.operations,
    },
    {
      href: "/reception",
      label: nav.reception,
      icon: Calendar,
      section: nav.sections.operations,
    },
    {
      href: "/reservations",
      label: nav.reservations,
      icon: ClipboardList,
      section: nav.sections.operations,
    },
    {
      href: "/room-rack",
      label: nav.roomRack,
      icon: Home,
      section: nav.sections.operations,
    },
    {
      href: "/housekeeping",
      label: nav.housekeeping,
      icon: Sparkles,
      section: nav.sections.operations,
    },
    {
      href: "/housekeeping/my",
      label: nav.myRooms,
      icon: Sparkles,
      section: nav.sections.operations,
    },
    {
      href: "/guests",
      label: nav.guests,
      icon: Users,
      section: nav.sections.frontOffice,
    },
    {
      href: "/rooms/available",
      label: nav.availableRooms,
      icon: Home,
      section: nav.sections.frontOffice,
    },
    {
      href: "/rooms/type-availability",
      label: nav.typeAvailability,
      icon: Home,
      section: nav.sections.frontOffice,
    },
    {
      href: "/guest-register",
      label: nav.guestRegister,
      icon: ClipboardList,
      section: nav.sections.frontOffice,
    },
    {
      href: "/police-list",
      label: nav.policeList,
      icon: ClipboardList,
      section: nav.sections.frontOffice,
    },
    {
      href: "/reservations/groups",
      label: nav.groups,
      icon: Users,
      section: nav.sections.frontOffice,
    },
    {
      href: "/invoices",
      label: nav.invoices,
      icon: WalletCards,
      section: nav.sections.finance,
    },
    {
      href: "/invoices/bulk-create",
      label: nav.bulkInvoices,
      icon: WalletCards,
      section: nav.sections.finance,
    },
    {
      href: "/invoices/credit-control",
      label: nav.creditControl,
      icon: WalletCards,
      section: nav.sections.finance,
    },
    {
      href: "/payments",
      label: nav.payments,
      icon: WalletCards,
      section: nav.sections.finance,
    },
    {
      href: "/front-cash",
      label: nav.frontCash,
      icon: WalletCards,
      section: nav.sections.finance,
    },
    {
      href: "/night-audit",
      label: nav.nightAudit,
      icon: Calendar,
      section: nav.sections.finance,
    },
    {
      href: "/pos",
      label: nav.pos,
      icon: ShoppingCart,
      section: nav.sections.finance,
    },
    {
      href: "/bar-pos",
      label: nav.barPos,
      icon: ShoppingCart,
      section: nav.sections.finance,
    },
    {
      href: "/reports/manager",
      label: nav.managerReport,
      icon: BarChart3,
      section: nav.sections.management,
    },
    {
      href: "/reports/revenue",
      label: nav.revenueReport,
      icon: BarChart3,
      section: nav.sections.management,
    },
    {
      href: "/reports/folio-operations",
      label: nav.folioOperations,
      icon: BarChart3,
      section: nav.sections.management,
    },
    {
      href: "/dashboard/rates",
      label: nav.rateManagement,
      icon: BarChart3,
      section: nav.sections.management,
    },
    {
      href: "/dashboard/rates/calendar",
      label: nav.rateCalendar,
      icon: Calendar,
      section: nav.sections.management,
    },
    {
      href: "/dashboard/rates/rate-plans",
      label: nav.ratePlans,
      icon: BarChart3,
      section: nav.sections.management,
    },
    {
      href: "/dashboard/rates/child-pricing",
      label: nav.childPricing,
      icon: Users,
      section: nav.sections.management,
    },
    {
      href: "/dashboard/rates/age-policy",
      label: nav.agePolicy,
      icon: Users,
      section: nav.sections.management,
    },
    {
      href: "/settings",
      label: nav.settings,
      icon: Settings,
      section: nav.sections.management,
    },
  ];
  // Optional modules appear only when switched on (Settings / module page).
  if (modules.vacationRentals) {
    const at = items.findIndex((item) => item.href === "/guest-register");
    items.splice(at + 1, 0, { href: "/apartments", label: nav.apartments, icon: Home, section: nav.sections.frontOffice });
  }
  return items;
}

const THEME_KEY = "meinhotel_design_theme";
const DENSITY_KEY = "meinhotel_design_density";
const SIDEBAR_KEY = "pms.sidebar";

export function AppShell({
  children,
  userEmail,
  hotelName,
  language,
  nav,
  shell,
  modules,
}: {
  children: React.ReactNode;
  userEmail: string;
  hotelName: string | null;
  language: AppLanguage;
  nav: NavStrings;
  shell: ShellStrings;
  modules?: { vacationRentals?: boolean };
}) {
  const pathname = usePathname();
  const { openWindow } = useWindows();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [density, setDensity] = useState<"comfortable" | "compact">(
    "comfortable",
  );
  const [query, setQuery] = useState("");
  const [clock, setClock] = useState("");
  const [today, setToday] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarState, setSidebarState] = useState<"expanded" | "collapsed">(
    "expanded",
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [optimisticPath, setOptimisticPath] = useState<string | null>(null);
  // When a screen is embedded inside a floating window (iframe), drop the shell
  // chrome so only the page content shows inside the window.
  const [embedded, setEmbedded] = useState(false);
  const vacationRentals = modules?.vacationRentals === true;
  const navItems = useMemo(() => buildNav(nav, { vacationRentals }), [nav, vacationRentals]);

  useEffect(() => {
    try {
      setEmbedded(window.self !== window.top);
    } catch {
      setEmbedded(true);
    }
  }, []);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem(THEME_KEY);
    const storedDensity = window.localStorage.getItem(DENSITY_KEY);
    if (storedTheme === "light" || storedTheme === "dark")
      setTheme(storedTheme);
    if (storedDensity === "comfortable" || storedDensity === "compact")
      setDensity(storedDensity);
    const storedSidebar = window.localStorage.getItem(SIDEBAR_KEY);
    if (storedSidebar === "expanded" || storedSidebar === "collapsed")
      setSidebarState(storedSidebar);
    // Clock and date are set only after mount: server time/locale output and
    // the visitor's browser output differ (timezone, ICU), which would break
    // hydration if rendered on the server.
    const locale =
      language === "en" ? "en-US" : language === "tr" ? "tr-TR" : "de-DE";
    const tick = () => {
      setClock(
        new Intl.DateTimeFormat(locale, {
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date()),
      );
      setToday(
        new Intl.DateTimeFormat(locale, {
          day: "numeric",
          month: "long",
          year: "numeric",
          weekday: "short",
        }).format(new Date()),
      );
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [language]);

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_KEY, sidebarState);
  }, [sidebarState]);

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
      try {
        performance.measure(
          "pms:menu-click-to-active",
          "pms-menu-click",
          "pms-menu-active",
        );
      } catch {}
    }
  }, [pathname]);

  function markNavigation(href: string) {
    setOptimisticPath(href);
    setMobileSidebarOpen(false);
    if (process.env.NODE_ENV === "development")
      performance.mark("pms-menu-click");
  }

  const effectivePath = optimisticPath ?? pathname;
  const locale =
    language === "en" ? "en-US" : language === "tr" ? "tr-TR" : "de-DE";
  const filteredNav = query.trim()
    ? navItems.filter((item) =>
        item.label
          .toLocaleLowerCase(locale)
          .includes(query.toLocaleLowerCase(locale)),
      )
    : navItems;
  const sections = [
    nav.sections.operations,
    nav.sections.frontOffice,
    nav.sections.finance,
    nav.sections.management,
  ] as const;
  const sidebarExpanded = sidebarState === "expanded";
  const toggleSidebar = () =>
    setSidebarState((value) =>
      value === "expanded" ? "collapsed" : "expanded",
    );

  if (embedded) {
    return (
      <main className="pms-touch-scroll min-h-screen overflow-auto bg-[var(--pms-bg)] p-3 font-sans text-[length:var(--pms-fs)] text-[var(--pms-text)] antialiased sm:p-4">
        {children}
      </main>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--pms-bg)] font-sans text-[var(--pms-text)] antialiased">
      <header className="relative z-30 shrink-0 overflow-visible border-b border-[var(--pms-border)] bg-[var(--pms-panel)]">
        <div className="flex min-w-0 items-center gap-2 px-2 py-2 sm:gap-3 sm:px-3 lg:gap-4 lg:px-4 lg:py-2.5">
          <button
            type="button"
            aria-label={sidebarExpanded ? shell.collapseMenu : shell.expandMenu}
            aria-expanded={sidebarExpanded}
            onClick={toggleSidebar}
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-lg transition hover:bg-[var(--pms-card)] lg:flex"
          >
            ☰
          </button>
          <button
            type="button"
            aria-label={shell.menu}
            onClick={() => setMobileSidebarOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-lg transition hover:bg-[var(--pms-card)] lg:hidden"
          >
            ☰
          </button>
          <Link
            href="/dashboard"
            className="flex min-w-0 shrink items-center gap-2 sm:gap-3 lg:min-w-[230px] lg:shrink-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.png" alt="MeinHotel" className="h-9 w-9 shrink-0 rounded-[10px] object-contain shadow-sm" />
            <div className="min-w-0 max-w-[12rem] sm:max-w-[16rem] lg:max-w-none">
              <p className="truncate text-sm font-semibold tracking-[0.01em]">
                {hotelName ?? shell.noHotelYet}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[11px] text-[var(--pms-text-dim)] sm:gap-2">
                <span className="font-semibold tabular-nums text-[var(--pms-text)]">
                  {clock}
                </span>
                <span className="hidden h-1 w-1 rounded-full bg-[var(--pms-text-faint)] sm:inline-block" />
                <span className="hidden sm:inline">{today}</span>
                <span className="hidden h-1 w-1 rounded-full bg-[var(--pms-text-faint)] sm:inline-block" />
                <span className="rounded-md bg-[var(--pms-accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--pms-accent)] sm:px-2">
                  {shell.receptionLabel}
                </span>
              </div>
            </div>
          </Link>

          <form
            className="mx-auto hidden w-full max-w-xl md:block"
            onSubmit={(event) => {
              event.preventDefault();
            }}
          >
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pms-text-faint)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={shell.menuSearch}
                className="h-10 w-full rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] pl-10 pr-16 text-sm text-[var(--pms-text)] outline-none placeholder:text-[var(--pms-text-faint)] focus:border-[var(--pms-accent)]"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md border border-[var(--pms-border-strong)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pms-text-dim)]">
                ⌘K
              </span>
            </div>
          </form>

          <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
            <div className="pms-touch-scroll min-w-0 overflow-x-auto overscroll-x-contain">
              <div className="flex min-w-max items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => {
                    // On the reception screen its rich inline quick-form handles
                    // this; everywhere else open a new-reservation window so the
                    // action works from any page.
                    if (pathname === "/reception") {
                      window.dispatchEvent(
                        new CustomEvent("meinhotel:new-reservation"),
                      );
                      return;
                    }
                    openWindow({
                      id: `win-new-reservation-${Date.now()}`,
                      type: "route",
                      title: shell.newReservation,
                      props: { url: "/reservations?selected=new" },
                      width: 920,
                      height: 620,
                    });
                  }}
                  className="hidden h-9 shrink-0 items-center whitespace-nowrap rounded-[10px] bg-[var(--pms-accent)] px-4 text-sm font-semibold leading-none text-white sm:inline-flex"
                >
                  ＋ {shell.newReservation}
                </button>
                <button
                  type="button"
                  title={shell.toggleTheme}
                  aria-label={shell.toggleTheme}
                  onClick={() =>
                    setTheme((v) => (v === "dark" ? "light" : "dark"))
                  }
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm leading-none"
                >
                  {theme === "dark" ? "☀" : "☾"}
                </button>
                <button
                  type="button"
                  title={shell.density}
                  aria-label={shell.density}
                  onClick={() =>
                    setDensity((v) =>
                      v === "comfortable" ? "compact" : "comfortable",
                    )
                  }
                  className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm leading-none sm:flex"
                >
                  {density === "comfortable" ? "▤" : "▦"}
                </button>
                <button
                  type="button"
                  title={shell.commandPalette}
                  aria-label={shell.commandPalette}
                  onClick={() => setPaletteOpen((value) => !value)}
                  className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] text-sm leading-none sm:flex"
                >
                  ⌘
                </button>
              </div>
            </div>
            <WindowLauncher language={language} />
            <form action={logoutAction} className="shrink-0">
              <button
                type="submit"
                className="flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-xs font-semibold leading-none text-[var(--pms-text)]"
              >
                <LogOut className="h-4 w-4 text-rose-400" />
                <span className="hidden sm:inline">{shell.logout}</span>
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {mobileSidebarOpen ? (
          <button
            aria-label={shell.closeMenu}
            className="fixed inset-0 z-40 bg-black/50 lg:hidden"
            onClick={() => setMobileSidebarOpen(false)}
          />
        ) : null}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-[240px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-[var(--pms-border)] bg-[var(--pms-panel)] px-2.5 py-3 transition-[transform,opacity,width] duration-[250ms] ease-in-out lg:static lg:z-auto",
            mobileSidebarOpen
              ? "translate-x-0 opacity-100"
              : "-translate-x-full opacity-0 lg:translate-x-0 lg:opacity-100",
            sidebarExpanded ? "lg:w-[240px]" : "lg:w-[72px]",
          )}
        >
          {sections.map((section) => {
            const items = filteredNav.filter(
              (item) => item.section === section,
            );
            if (!items.length) return null;
            return (
              <div key={section} className="mb-2">
                <div
                  className={cn(
                    "overflow-hidden px-2 py-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)] transition-opacity duration-[250ms] ease-in-out",
                    sidebarExpanded
                      ? "opacity-100"
                      : "hidden opacity-0 lg:block lg:h-2 lg:py-0",
                  )}
                >
                  {section}
                </div>
                {items.map((item) => {
                  const active =
                    effectivePath === item.href ||
                    effectivePath.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={!sidebarExpanded ? item.label : undefined}
                      onMouseDown={() => markNavigation(item.href)}
                      onClick={() => markNavigation(item.href)}
                      className={cn(
                        "group relative flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[13px] font-medium transition-all duration-[250ms] ease-in-out hover:bg-[var(--pms-card)]",
                        active
                          ? "bg-[var(--pms-accent-soft)] text-[var(--pms-accent)]"
                          : "text-[var(--pms-text)]",
                        !sidebarExpanded && "lg:justify-center lg:px-0",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate transition-[opacity,transform] duration-[250ms] ease-in-out",
                          sidebarExpanded
                            ? "opacity-100"
                            : "lg:pointer-events-none lg:w-0 lg:flex-none lg:-translate-x-1 lg:opacity-0",
                        )}
                      >
                        {item.label}
                      </span>
                      {active ? (
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-sm bg-[var(--pms-accent)]",
                            !sidebarExpanded && "lg:absolute lg:right-1.5",
                          )}
                        />
                      ) : null}
                      {!sidebarExpanded ? (
                        <span className="pointer-events-none absolute left-[calc(100%+0.5rem)] top-1/2 z-[70] hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)] px-2 py-1 text-xs text-[var(--pms-text)] opacity-0 shadow-lg transition group-hover:opacity-100 lg:block">
                          {item.label}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            );
          })}
          <div
            className={cn(
              "mt-auto space-y-2 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] p-3 transition-opacity duration-[250ms] ease-in-out",
              sidebarExpanded
                ? "opacity-100"
                : "hidden opacity-0 lg:block lg:p-2",
            )}
          >
            <div
              className={cn(
                "flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)]",
                !sidebarExpanded && "lg:hidden",
              )}
            >
              <span>{shell.legend}</span>
              <span className="normal-case tracking-normal text-[var(--pms-text-dim)]">
                {shell.status}
              </span>
            </div>
            {[
              [shell.inHouse, "var(--pms-blue-soft)", "var(--pms-blue)"],
              [shell.pendingArrival, "var(--pms-green-soft)", "var(--pms-green)"],
              [shell.pendingDeparture, "var(--pms-amber-soft)", "var(--pms-amber)"],
              [shell.openBalance, "var(--pms-red-soft)", "var(--pms-red)"],
              ["VIP", "var(--pms-purple-soft)", "var(--pms-purple)"],
            ].map(([label, fill, accent]) => (
              <div
                key={label}
                title={label}
                className={cn(
                  "flex items-center gap-2.5 px-0.5 py-0.5 text-xs text-[var(--pms-text-dim)]",
                  !sidebarExpanded && "lg:justify-center",
                )}
              >
                <span
                  className="h-3.5 w-3.5 rounded"
                  style={{
                    background: fill,
                    borderLeft: `3px solid ${accent}`,
                  }}
                />
                <span className={cn(sidebarExpanded ? "" : "lg:hidden")}>
                  {label}
                </span>
              </div>
            ))}
          </div>
          <div className={cn(sidebarExpanded ? "" : "lg:hidden")}>
            <LanguageSwitcher language={language} label={shell.language} />
          </div>
          <p
            className={cn(
              "px-2 text-[11px] text-[var(--pms-text-dim)]",
              sidebarExpanded ? "" : "lg:hidden",
            )}
          >
            {shell.loggedInAs}
            <br />
            <span className="text-[var(--pms-text)]">{userEmail}</span>
          </p>
        </aside>

        <main className="pms-touch-scroll min-w-0 flex-1 overflow-auto bg-[var(--pms-bg)] p-3 text-[length:var(--pms-fs)] sm:p-4">
          {paletteOpen ? (
            <button
              aria-label={shell.closeCommandPalette}
              className="fixed inset-0 z-40 bg-black/45"
              onClick={() => setPaletteOpen(false)}
            >
              <div
                className="mx-auto mt-24 w-[min(560px,calc(100vw-2rem))] animate-[popIn_.12s_ease-out] rounded-2xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-3 text-left shadow-[var(--pms-shadow)]"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="mb-2 px-2 text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)]">
                  {shell.commandPalette}
                </div>
                <div className="grid gap-1">
                  {[
                    ["＋", shell.newReservation, "/reservations?selected=new"],
                    ["⌕", shell.commandGuestRoomSearch, "/reservations"],
                    [
                      "→",
                      shell.commandCheckIn,
                      "/reservations?filter=arrivals",
                    ],
                    [
                      "←",
                      shell.commandCheckOut,
                      "/reservations?filter=departures",
                    ],
                    ["▦", shell.commandRoomTimeline, "/reception"],
                    ["▣", shell.commandDensityGrid, "/room-rack"],
                    ["≣", shell.commandListView, "/reservations"],
                    ["€", shell.commandFrontCashPos, "/front-cash"],
                  ].map(([glyph, label, href]) => (
                    <Link
                      key={label}
                      href={href}
                      onClick={() => setPaletteOpen(false)}
                      className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--pms-text)] hover:bg-[var(--pms-card)]"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--pms-card2)] text-[var(--pms-text-dim)]">
                        {glyph}
                      </span>
                      <span className="flex-1">{label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </button>
          ) : null}

          {children}
        </main>
      </div>
    </div>
  );
}
