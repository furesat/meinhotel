"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { logoutAction } from "@/server/actions/auth";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/language-switcher";
import { PmsWorkspaceManager } from "@/components/pms-workspace-manager";
import { cn } from "@/lib/utils";
import type { AppLanguage, Dictionary } from "@/lib/i18n";

type NavStrings = Dictionary["nav"];
type ShellStrings = Dictionary["shell"];
type WorkspaceStrings = Dictionary["workspace"];

const navItems: { href: string; key: keyof NavStrings }[] = [
  { href: "/dashboard", key: "dashboard" },
  { href: "/reservations", key: "reservations" },
  { href: "/calendar", key: "calendar" },
  { href: "/room-rack", key: "roomRack" },
  { href: "/guests", key: "guests" },
  { href: "/housekeeping", key: "housekeeping" },
  { href: "/invoices", key: "invoices" },
  { href: "/payments", key: "payments" },
  { href: "/settings", key: "settings" },
];

const SIDEBAR_KEY = "meinhotel_sidebar_open";

export function AppShell({ children, userEmail, hotelName, language, nav, shell, workspace }: { children: React.ReactNode; userEmail: string; hotelName: string | null; language: AppLanguage; nav: NavStrings; shell: ShellStrings; workspace: WorkspaceStrings }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);

  // Default closed to maximize PMS workspace width; remember explicit choice.
  useEffect(() => {
    const stored = window.localStorage.getItem(SIDEBAR_KEY);
    setOpen(stored === "1");
    setReady(true);
  }, []);

  function toggle() {
    setOpen((value) => {
      const next = !value;
      window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      return next;
    });
  }

  // Close the off-canvas menu after navigating on small screens.
  useEffect(() => {
    if (ready && window.innerWidth < 1024) setOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <div className="flex min-h-screen">
      {open ? <button aria-label={shell.closeMenu} tabIndex={-1} onClick={toggle} className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" /> : null}

      <aside className={cn("fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r bg-card transition-transform duration-200 lg:static lg:z-auto lg:translate-x-0", !ready && "lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full lg:w-0 lg:-translate-x-full lg:overflow-hidden lg:border-r-0")}>
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">{shell.brand}</p>
            <h1 className="mt-1 line-clamp-1 text-lg font-semibold">{hotelName ?? shell.noHotelYet}</h1>
          </div>
          <button type="button" onClick={toggle} aria-label={shell.closeMenu} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted lg:hidden">✕</button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {navItems.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link key={item.href} href={item.href} className={cn("block whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium transition", active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                {nav[item.key]}
              </Link>
            );
          })}
        </nav>

        <div className="border-t">
          <LanguageSwitcher language={language} label={shell.language} />
          <div className="px-5 pb-4 text-xs text-muted-foreground">
            {shell.loggedInAs}<br />
            <span className="font-medium text-foreground">{userEmail}</span>
          </div>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-card/90 px-4 py-2.5 backdrop-blur">
          <button type="button" onClick={toggle} aria-label={open ? shell.closeMenu : shell.menu} aria-expanded={open} className="rounded-lg border p-2 text-muted-foreground hover:bg-muted">
            <span className="block h-0.5 w-5 bg-current shadow-[0_6px_0_currentColor,0_-6px_0_currentColor]" />
          </button>
          <span className="line-clamp-1 text-sm font-semibold">{hotelName ?? shell.noHotelYet}</span>
          <form action={logoutAction} className="ml-auto">
            <Button type="submit" variant="ghost" size="sm">{shell.logout}</Button>
          </form>
        </header>

        <PmsWorkspaceManager labels={workspace}><main className="flex-1 px-2 py-3 sm:px-3 lg:px-4">{children}</main></PmsWorkspaceManager>
      </div>
    </div>
  );
}
