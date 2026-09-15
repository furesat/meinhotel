"use client";

// Mobile conversion anchor: a compact, always-reachable BOOK NOW bar. It appears
// after the hero so it never covers the booking bar itself, and it is not
// rendered on the booking engine (where the summary already carries the CTA).

import Link from "next/link";
import { useEffect, useState } from "react";

export function StickyBookCta({ bookHref, label, phone }: { bookHref: string; label: string; phone: string | null }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 420);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3 backdrop-blur transition-transform duration-300 lg:hidden ${
        visible ? "translate-y-0" : "translate-y-full"
      }`}
      style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex max-w-2xl items-center gap-3">
        {phone ? (
          <a
            href={`tel:${phone.replace(/[^+\d]/g, "")}`}
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-lg"
            aria-label={phone}
          >
            ☎
          </a>
        ) : null}
        <Link
          href={bookHref}
          className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-[var(--w-accent)] text-sm font-semibold uppercase tracking-[0.12em] text-[#1b1b1b]"
        >
          {label}
        </Link>
      </div>
    </div>
  );
}
