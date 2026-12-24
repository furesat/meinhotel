/* eslint-disable @next/next/no-img-element */
"use client";

// Website header.
//
// Over a hero it is invisible chrome: the photograph reaches the top of the
// screen and only the wordmark, the menu and the two calls to action sit on it.
// Once the guest scrolls past the hero it becomes a solid cream bar, so the
// menu is always readable over whatever section is underneath.
//
// On a phone the menu is a full-screen panel rather than a dropdown — the brief
// asks for it, and a fourteen-item dropdown on a 390px screen is unusable.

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
    const onScroll = () => setScrolled(window.scrollY > 80);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // A scrollable page behind an open full-screen menu is disorienting.
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const solid = scrolled || !transparent;

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-[background-color,box-shadow,color] duration-500 ${
          solid
            ? "bg-[var(--w-surface)] text-[var(--w-ink)] shadow-[0_1px_0_var(--w-hairline)]"
            : "bg-[var(--w-surface)] text-[var(--w-ink)] shadow-[0_1px_0_var(--w-hairline)] xl:bg-transparent xl:bg-gradient-to-b xl:from-black/45 xl:to-transparent xl:text-white xl:shadow-none"
        }`}
      >
        <div
          className={`mx-auto flex w-full max-w-[1440px] items-center justify-between gap-6 px-6 transition-[height] duration-500 sm:px-10 ${
            solid ? "h-16 sm:h-[72px]" : "h-16 sm:h-[72px] xl:h-28"
          }`}
        >
          {/* Wordmark */}
          <Link href={nav.homeHref} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3 xl:flex-none" onClick={() => setOpen(false)}>
            {logoUrl ? <img src={logoUrl} alt="" className="h-8 w-auto max-w-[130px] object-contain sm:h-10" /> : null}
            <span className="website-heading block max-w-full truncate text-sm leading-tight tracking-[0.01em] sm:text-xl">{brandName}</span>
          </Link>

          {/* Centre menu */}
          <nav aria-label={dict.nav.menu} className="hidden flex-1 justify-center xl:flex">
            <ul className="flex items-center gap-8">
              {nav.items.map((item) => (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    className="relative text-[0.8125rem] tracking-[0.04em] transition-opacity duration-300 after:absolute after:-bottom-1.5 after:left-0 after:h-px after:w-0 after:bg-current after:transition-[width] after:duration-300 hover:after:w-full"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Actions: on phones the menu button must remain visible next to a long hotel name. */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-5">
            {nav.localeLinks.length > 1 ? (
              <div className="hidden items-center gap-2 text-[0.6875rem] uppercase tracking-[0.18em] sm:flex">
                {nav.localeLinks.map((link, index) => (
                  <span key={link.locale} className="flex items-center gap-2">
                    {index > 0 ? <span aria-hidden className="opacity-30">/</span> : null}
                    <Link
                      href={link.href}
                      hrefLang={link.locale}
                      aria-current={link.active ? "true" : undefined}
                      title={LOCALE_LABELS[link.locale]}
                      className={`transition-opacity ${link.active ? "opacity-100" : "opacity-50 hover:opacity-100"}`}
                    >
                      {link.locale}
                    </Link>
                  </span>
                ))}
              </div>
            ) : null}

            <Link
              href={nav.contactHref}
              className="hidden text-[0.6875rem] uppercase tracking-[0.18em] underline-offset-[6px] transition hover:underline lg:block"
            >
              {dict.nav.enquire}
            </Link>

            <Link
              href={nav.bookHref}
              className={`hidden h-10 items-center rounded-[2px] px-5 text-[0.6875rem] uppercase tracking-[0.18em] transition duration-300 sm:inline-flex sm:h-11 sm:px-6 ${
                solid
                  ? "bg-[var(--w-primary)] text-[var(--w-surface)] hover:bg-[var(--w-forest)]"
                  : "bg-[var(--w-primary)] text-white hover:bg-[var(--w-forest)] xl:bg-white/95 xl:text-[var(--w-ink)] xl:hover:bg-white"
              }`}
            >
              {dict.nav.book}
            </Link>

            <button
              type="button"
              onClick={() => setOpen((current) => !current)}
              aria-expanded={open}
              aria-controls="website-menu"
              aria-label={dict.nav.menu}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-current/20 xl:hidden"
            >
              <span aria-hidden className="relative block h-3 w-6">
                <span className="absolute inset-x-0 top-0 h-px bg-current" />
                <span className="absolute inset-x-0 top-1.5 h-px bg-current" />
                <span className="absolute inset-x-0 top-3 h-px bg-current" />
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Full-screen menu.
          Hidden by VISIBILITY, never by the `hidden` attribute: `hidden` sets
          display:none from the user-agent stylesheet, and an author rule — here
          Tailwind's `flex` — always beats the user agent, so the panel would
          stay on screen and cover the whole site. visibility:hidden also takes
          the links out of the tab order, which display:none would have done. */}
      <div
        id="website-menu"
        aria-hidden={!open}
        className={`fixed inset-0 z-[60] flex flex-col bg-[var(--w-primary)] text-[var(--w-surface)] transition-opacity duration-300 ${
          open ? "opacity-100" : "pointer-events-none invisible opacity-0"
        }`}
      >
        <div className="flex h-20 shrink-0 items-center justify-between px-6 sm:h-28 sm:px-10">
          <span className="website-heading text-base sm:text-xl">{brandName}</span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={dict.nav.close}
            className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none"
          >
            <span aria-hidden>×</span>
          </button>
        </div>

        <nav aria-label={dict.nav.menu} className="flex-1 overflow-y-auto px-6 pb-10 sm:px-10">
          <ul className="flex flex-col">
            {nav.items.map((item) => (
              <li key={item.key} className="border-b border-white/10">
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="website-heading block py-4 text-3xl sm:text-4xl"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>

          <ul className="mt-10 flex flex-wrap gap-x-8 gap-y-3">
            {nav.secondary.map((item) => (
              <li key={item.key}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="text-xs uppercase tracking-[0.18em] text-[var(--w-surface)]/70"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-10 flex flex-col gap-6">
            <Link
              href={nav.bookHref}
              onClick={() => setOpen(false)}
              className="inline-flex h-14 items-center justify-center rounded-[2px] bg-[var(--w-accent)] px-8 text-xs uppercase tracking-[0.18em] text-white"
            >
              {dict.nav.book}
            </Link>
            {phone ? (
              <a href={`tel:${phone.replace(/[^+\d]/g, "")}`} className="text-sm tracking-wide text-[var(--w-surface)]/80">
                {phone}
              </a>
            ) : null}
            {nav.localeLinks.length > 1 ? (
              <div className="flex items-center gap-3 text-xs uppercase tracking-[0.18em]">
                <span className="text-[var(--w-surface)]/50">{dict.nav.language}</span>
                {nav.localeLinks.map((link) => (
                  <Link
                    key={link.locale}
                    href={link.href}
                    hrefLang={link.locale}
                    onClick={() => setOpen(false)}
                    className={link.active ? "text-[var(--w-accent)]" : "text-[var(--w-surface)]/70"}
                  >
                    {link.locale}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        </nav>
      </div>
    </>
  );
}
