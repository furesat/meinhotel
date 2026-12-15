"use client";
import { BrandLogo } from "@/components/ui/brand-logo";

// PosShell: the terminal frame — serif gold brand top bar with clock/staff/
// quick actions and the left section sidebar. No PMS chrome in here.

import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { AppLanguage } from "@/lib/i18n";
import type { BarPosStrings } from "@/lib/pos/bar-i18n";
import { PosDot } from "@/components/pos/bar/primitives";

export type BarPosSection =
  | "order"
  | "tables"
  | "roomCharge"
  | "payments"
  | "reservations"
  | "reports"
  | "stock"
  | "settings";

const NAV_ICONS: Record<BarPosSection, React.ReactNode> = {
  order: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <circle cx="9" cy="20" r="1.4" />
      <circle cx="17" cy="20" r="1.4" />
      <path d="M3 4h2l2.4 11.2a1.6 1.6 0 0 0 1.6 1.3h7.6a1.6 1.6 0 0 0 1.6-1.2L20.5 8H6" />
    </svg>
  ),
  tables: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M4 10h16M6 10V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4M7 10v9M17 10v9M5 19h4M15 19h4" />
    </svg>
  ),
  roomCharge: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </svg>
  ),
  payments: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M3 10h18M7 15h4" />
    </svg>
  ),
  reservations: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <rect x="4" y="5" width="16" height="16" rx="2.5" />
      <path d="M8 3v4M16 3v4M4 10h16" />
    </svg>
  ),
  reports: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M4 20V9M10 20V4M16 20v-7M21 20H3" />
    </svg>
  ),
  stock: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M4 8l8-4 8 4v9l-8 4-8-4V8Z" />
      <path d="M4 8l8 4 8-4M12 12v9" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <circle cx="12" cy="12" r="3" />
      <path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.06-.4.1-.8.1-1.2Z" />
    </svg>
  ),
};

const SECTIONS: BarPosSection[] = ["order", "tables", "roomCharge", "payments", "reservations", "reports", "stock", "settings"];

const POS_THEME_KEY = "meinhotel_barpos_theme";

/**
 * Terminal theme (dark luxury default, warm-ivory light mode). Applied as an
 * html attribute so the CSS variables of the .bar-pos scope switch; stored in
 * localStorage and applied after mount, mirroring the PMS shell pattern.
 */
function usePosTheme() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    const stored = window.localStorage.getItem(POS_THEME_KEY);
    if (stored === "light" || stored === "dark") setTheme(stored);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.posTheme = theme;
    window.localStorage.setItem(POS_THEME_KEY, theme);
  }, [theme]);
  return [theme, setTheme] as const;
}

function useClock(language: AppLanguage, timezone: string) {
  const [clock, setClock] = useState<{ time: string; date: string }>({ time: "", date: "" });
  useEffect(() => {
    // Rendered only after mount: server and client locale/timezone output can
    // differ, which would break hydration (same pattern as the PMS shell).
    const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-DE";
    const tick = () => {
      const now = new Date();
      setClock({
        time: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(now),
        date: new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", weekday: "long", timeZone: timezone }).format(now),
      });
    };
    tick();
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, [language, timezone]);
  return clock;
}

export function PosShell({
  s,
  hotelName,
  language,
  timezone,
  staffName,
  staffRole,
  section,
  onSectionChange,
  searchQuery,
  onSearchChange,
  topActions,
  children,
}: {
  s: BarPosStrings;
  hotelName: string;
  language: AppLanguage;
  timezone: string;
  staffName: string;
  staffRole: string;
  section: BarPosSection;
  onSectionChange: (section: BarPosSection) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  topActions: React.ReactNode;
  children: React.ReactNode;
}) {
  const clock = useClock(language, timezone);
  const [theme, setTheme] = usePosTheme();
  const themeLabel = theme === "dark" ? s.topbar.lightMode : s.topbar.darkMode;

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {/* Top bar */}
      <header className="relative z-30 flex shrink-0 items-center gap-3 border-b border-[var(--pos-border)] bg-gradient-to-b from-[var(--pos-panel2)] to-[var(--pos-panel)] px-4 py-3 shadow-[0_1px_0_var(--pos-accent-bg)_inset,0_10px_30px_rgba(0,0,0,0.35)] lg:gap-5 lg:px-6">
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--pos-accent-border)] to-transparent" />
        <BrandLogo variant="icon" className="h-9 w-9 shrink-0 object-contain" />
        <h1 className="bar-pos-serif min-w-0 truncate text-xl font-medium tracking-[0.02em] text-[var(--pos-accent-text)] drop-shadow-[0_2px_10px_var(--pos-accent-glow)] lg:text-2xl">
          {hotelName} <span className="text-[var(--pos-accent)]">{s.brandSuffix}</span>
        </h1>

        <div className="hidden items-center gap-2.5 border-l border-[var(--pos-border)] pl-5 md:flex">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="h-5 w-5 text-[var(--pos-text-dim)]" aria-hidden>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          <div className="leading-tight">
            <p className="text-sm font-semibold tabular-nums text-[var(--pos-text)]">{clock.time || "—"}</p>
            <p className="text-[11px] text-[var(--pos-text-dim)]">{clock.date}</p>
          </div>
        </div>

        <div className="hidden items-center gap-2.5 border-l border-[var(--pos-border)] pl-5 lg:flex">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--pos-border-strong)] bg-[var(--pos-card)] text-[var(--pos-accent)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="h-4 w-4" aria-hidden>
              <circle cx="12" cy="8" r="3.4" />
              <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
            </svg>
          </span>
          <div className="leading-tight">
            <p className="text-sm font-semibold text-[var(--pos-text)]">{staffName}</p>
            <p className="text-[11px] text-[var(--pos-text-dim)]">{staffRole}</p>
          </div>
        </div>

        <div className="ml-auto flex min-w-0 items-center gap-2">
          <label className="relative hidden md:block">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pos-text-faint)]" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="sr-only">{s.topbar.search}</span>
            <input
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={s.topbar.searchPlaceholder}
              className="h-10 w-44 rounded-xl border border-[var(--pos-border)] pl-9 pr-3 text-sm shadow-[inset_0_2px_6px_rgba(0,0,0,0.35)] outline-none transition focus:border-[var(--pos-border-active)] focus:shadow-[inset_0_2px_6px_rgba(0,0,0,0.35),0_0_0_3px_var(--pos-focus-ring)] xl:w-56"
            />
          </label>
          <button
            type="button"
            title={themeLabel}
            aria-label={themeLabel}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--pos-border-strong)] bg-[var(--pos-card)]/70 text-base text-[var(--pos-text)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
          {topActions}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Sidebar */}
        <aside className="flex w-[92px] shrink-0 flex-col border-r border-[var(--pos-border)] bg-gradient-to-b from-[var(--pos-panel)] to-[var(--pos-bg2)] py-3 lg:w-[190px]">
          <nav className="flex flex-1 flex-col gap-1 px-2.5" aria-label="POS">
            {SECTIONS.map((key) => {
              const active = section === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSectionChange(key)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-12 items-center justify-center gap-3 rounded-xl border px-2 text-sm font-medium transition-all duration-150 lg:justify-start lg:px-3.5",
                    active
                      ? "border-[var(--pos-border-strong)] bg-[image:var(--pos-active-bg)] text-[var(--pos-accent-text)] shadow-[var(--pos-active-shadow)]"
                      : "border-transparent text-[var(--pos-text-dim)] hover:bg-[var(--pos-card)] hover:text-[var(--pos-text)]",
                  )}
                >
                  {active ? (
                    <span aria-hidden className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--pos-accent)] shadow-[0_0_10px_var(--pos-accent)]" />
                  ) : null}
                  <span className={cn(active ? "text-[var(--pos-accent)]" : "text-[var(--pos-text-faint)]")}>{NAV_ICONS[key]}</span>
                  <span className="hidden truncate lg:inline">{s.nav[key]}</span>
                </button>
              );
            })}
          </nav>
          <div className="mx-2.5 mt-auto rounded-xl border border-[var(--pos-border)] bg-[var(--pos-glass)] px-3 py-2.5">
            <p className="flex min-w-0 items-center justify-center gap-2 text-[11px] text-[var(--pos-text-dim)] lg:justify-start">
              <PosDot tone="green" />
              <span className="hidden truncate whitespace-nowrap lg:inline">{s.systemOnline}</span>
            </p>
            <div className="mt-1.5 hidden items-center justify-between gap-2 lg:flex">
              <Link
                href="/dashboard"
                className="min-w-0 truncate text-[11px] font-medium text-[var(--pos-text-faint)] underline-offset-2 transition hover:text-[var(--pos-accent)] hover:underline"
              >
                ← {s.backToPms}
              </Link>
              <span className="shrink-0 text-[10px] text-[var(--pos-text-faint)]">{s.version}</span>
            </div>
          </div>
        </aside>

        {/* Screen */}
        <main className="pms-touch-scroll min-w-0 flex-1 overflow-auto p-3 lg:p-4">{children}</main>
      </div>
    </div>
  );
}
