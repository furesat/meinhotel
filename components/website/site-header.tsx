/* eslint-disable @next/next/no-img-element */
"use client";

// Website header: brand, navigation, language switch and the primary BOOK NOW
// call to action — which stays reachable on every screen size (desktop: in the
// bar, mobile: in the bar AND in the opened menu).

import Link from "next/link";
import { useEffect, useState } from "react";
import type { WebsiteNav } from "@/lib/website/nav";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import { LOCALE_LABELS } from "@/lib/localization/registry";

export function SiteHeader({
  nav,
  brandName,
  logoUrl,
  phone,
  dict,
  transparent = false,
}: {
  nav: WebsiteNav;
  brandName: string;
  logoUrl: string | null;
  phone: string | null;
  dict: WebsiteDictionary;
  transparent?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const solid = scrolled || !transparent || open;

  return (
    <header
      className={`sticky top-0 z-40 transition-colors duration-300 ${
        solid ? "bg-white/95 text-slate-900 shadow-[0_1px_0_rgba(15,23,42,0.08)] backdrop-blur" : "bg-transparent text-white"
      }`}
    >
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-5 sm:h-20 sm:px-8">
        <Link href={nav.homeHref} className="flex items-center gap-3" onClick={() => setOpen(false)}>
          {logoUrl ? (
            <img src={logoUrl} alt="" className="h-9 w-auto max-w-[140px] object-contain sm:h-11" />
          ) : null}
          <span className="website-heading text-lg font-semibold tracking-wide sm:text-xl">{brandName}</span>
        </Link>

        <nav className="hidden items-center gap-7 lg:flex">
          {nav.items.map((item) => (
            <Link key={item.key} href={item.href} className="text-sm font-medium transition hover:text-[var(--w-accent)]">
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden items-center gap-1 text-xs font-semibold uppercase sm:flex">
            {nav.localeLinks.map((link) => (
              <Link
                key={link.locale}
                href={link.href}
                aria-current={link.active ? "true" : undefined}
                title={LOCALE_LABELS[link.locale]}
                className={`rounded px-1.5 py-1 transition ${link.active ? "text-[var(--w-accent)]" : "opacity-70 hover:opacity-100"}`}
              >
                {link.locale}
              </Link>
            ))}
          </div>
          {phone ? (
            <a href={`tel:${phone.replace(/[^+\d]/g, "")}`} className="hidden text-sm font-medium xl:block">
              {phone}
            </a>
          ) : null}
          <Link
            href={nav.bookHref}
            className="inline-flex h-10 items-center rounded-full bg-[var(--w-accent)] px-4 text-xs font-semibold uppercase tracking-[0.12em] text-[#1b1b1b] transition hover:opacity-90 sm:h-11 sm:px-6 sm:text-sm"
          >
            {dict.nav.book}
          </Link>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-label={open ? dict.nav.close : dict.nav.menu}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-current/25 lg:hidden"
          >
            <span aria-hidden className="text-lg leading-none">{open ? "✕" : "☰"}</span>
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-slate-200 bg-white text-slate-900 lg:hidden">
          <nav className="mx-auto grid w-full max-w-6xl gap-1 px-5 py-4">
            {nav.items.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-3 text-base font-medium hover:bg-slate-50"
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-2 flex items-center gap-2 px-3 pb-2 text-xs font-semibold uppercase">
              <span className="text-slate-400">{dict.nav.language}</span>
              {nav.localeLinks.map((link) => (
                <Link
                  key={link.locale}
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className={`rounded px-2 py-1 ${link.active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}
                >
                  {link.locale}
                </Link>
              ))}
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
