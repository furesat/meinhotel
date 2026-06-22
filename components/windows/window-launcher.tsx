"use client";

import { useEffect, useRef, useState } from "react";
import { Square } from "@/components/ui/icons";
import type { AppLanguage } from "@/lib/i18n";
import { getWindowStrings } from "@/lib/windows/i18n";
import { useWindows } from "@/components/windows/window-context";

// Modules that can be popped open as floating, movable windows from anywhere.
const MODULES: { glyph: string; label: string; url: string }[] = [
  { glyph: "≣", label: "Rezervasyonlar", url: "/reservations" },
  { glyph: "＋", label: "Yeni Rezervasyon", url: "/reservations?selected=new" },
  { glyph: "▦", label: "Resepsiyon", url: "/reception" },
  { glyph: "▣", label: "Oda Planı", url: "/room-rack" },
  { glyph: "✦", label: "Housekeeping", url: "/housekeeping" },
  { glyph: "☺", label: "Misafirler", url: "/guests" },
  { glyph: "₺", label: "Ön Kasa / Folyo", url: "/front-cash" },
  { glyph: "◇", label: "POS", url: "/pos" },
  { glyph: "⎙", label: "Faturalar", url: "/invoices" },
];

/** Header entry point that opens any module as a draggable managed window. */
export function WindowLauncher({ language }: { language: AppLanguage }) {
  const { openWindow } = useWindows();
  const s = getWindowStrings(language);
  const counter = useRef(0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function openModule(label: string, url: string) {
    counter.current += 1;
    openWindow({
      id: `win-${url}-${counter.current}`,
      type: "route",
      title: label,
      props: { url },
      width: 920,
      height: 620,
    });
    setOpen(false);
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={s.newWindow}
        aria-expanded={open}
        title={s.newWindow}
        className="hidden h-9 items-center gap-2 rounded-[10px] border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text-dim)] hover:bg-[var(--pms-card)] sm:flex"
      >
        <Square className="h-4 w-4" aria-hidden="true" />
        {s.windows}
      </button>
      {open ? (
        <div className="absolute right-0 z-[80] mt-1 w-64 rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-1 shadow-[var(--pms-shadow)]">
          <div className="px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)]">
            {s.windows}
          </div>
          {MODULES.map((module) => (
            <button
              key={module.label}
              type="button"
              onClick={() => openModule(module.label, module.url)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-[var(--pms-text)] hover:bg-[var(--pms-card)]"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--pms-card2)] text-[var(--pms-text-dim)]">
                {module.glyph}
              </span>
              <span className="flex-1">{module.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
