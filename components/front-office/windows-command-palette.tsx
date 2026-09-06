"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

type Command = {
  id: string;
  label: string;
  hint: string;
  glyph: string;
  href?: string;
  shortcut?: string;
  keywords: string[];
  run?: () => void;
};

const normalize = (value: string) =>
  value
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

export function WindowsCommandPalette() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const commands = useMemo<Command[]>(
    () => [
      {
        id: "new-reservation",
        label: "Yeni rezervasyon",
        hint: "Hızlı rezervasyon oluştur",
        glyph: "+",
        href: "/reservations?selected=new",
        keywords: ["yeni", "rezervasyon", "booking", "reservation"],
      },
      {
        id: "arrivals",
        label: "Check-in listesi",
        hint: "Bugünkü giriş bekleyenleri aç",
        glyph: "→",
        href: "/reception?filter=arrivals",
        shortcut: "F5",
        keywords: ["giris", "checkin", "arrival", "bugun"],
      },
      {
        id: "departures",
        label: "Check-out listesi",
        hint: "Bugünkü çıkış bekleyenleri aç",
        glyph: "←",
        href: "/reception?filter=departures",
        shortcut: "F6",
        keywords: ["cikis", "checkout", "departure", "bugun"],
      },
      {
        id: "payments",
        label: "Ödeme al",
        hint: "Ödemeler ekranını aç",
        glyph: "₺",
        href: "/payments",
        shortcut: "F3",
        keywords: ["odeme", "tahsilat", "nakit", "kart", "payment"],
      },
      {
        id: "invoices",
        label: "Fatura oluştur / bul",
        hint: "Faturalar ekranını aç",
        glyph: "▤",
        href: "/invoices",
        shortcut: "F4",
        keywords: ["fatura", "invoice", "fis", "belge"],
      },
      {
        id: "reception",
        label: "Resepsiyon planı",
        hint: "Oda zaman çizelgesi",
        glyph: "▦",
        href: "/reception",
        keywords: ["resepsiyon", "oda", "plan", "takvim", "calendar"],
      },
      {
        id: "reservations",
        label: "Rezervasyon merkezi",
        hint: "Tüm rezervasyonları aç",
        glyph: "≣",
        href: "/reservations",
        keywords: ["rezervasyon", "reservation", "booking", "liste"],
      },
      {
        id: "guests",
        label: "Misafirler",
        hint: "Misafir kartlarını aç",
        glyph: "☺",
        href: "/guests",
        keywords: ["misafir", "guest", "musteri", "isim", "telefon"],
      },
      {
        id: "rooms",
        label: "Odalar",
        hint: "Oda listesini aç",
        glyph: "⌂",
        href: "/rooms",
        keywords: ["oda", "room", "numara"],
      },
      {
        id: "front-cash",
        label: "Ön kasa",
        hint: "Kasa hareketleri ve bakiye",
        glyph: "₺",
        href: "/front-cash",
        shortcut: "F7",
        keywords: ["kasa", "cash", "tahsilat", "para"],
      },
      {
        id: "room-rack",
        label: "Oda rack",
        hint: "Yoğun oda görünümü",
        glyph: "▣",
        href: "/room-rack",
        keywords: ["rack", "oda", "doluluk", "room"],
      },
      {
        id: "housekeeping",
        label: "Housekeeping",
        hint: "Oda temizlik durumları",
        glyph: "✦",
        href: "/housekeeping",
        keywords: ["housekeeping", "temizlik", "kirli", "temiz", "oda"],
      },
    ],
    [],
  );

  const filtered = useMemo(() => {
    const needle = normalize(query);
    if (!needle) return commands;
    return commands.filter((command) => {
      const haystack = normalize(
        [command.label, command.hint, command.shortcut ?? "", ...command.keywords].join(" "),
      );
      return haystack.includes(needle);
    });
  }, [commands, query]);

  function close() {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  }

  function execute(command: Command | undefined) {
    if (!command) return;
    close();
    if (command.run) {
      command.run();
      return;
    }
    if (command.href) router.push(command.href);
  }

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A native account dialog owns focus and its contextual F3/F4 shortcuts.
      if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
        return;
      }

      if (open) {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
          return;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setActiveIndex((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)));
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setActiveIndex((index) => Math.max(index - 1, 0));
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          execute(filtered[activeIndex]);
          return;
        }
      }

      // Function keys are global only when the operator is not editing a field.
      // This prevents a payment/reference input from unexpectedly navigating away.
      if (isTypingTarget(event.target)) return;
      const shortcut = event.key.toUpperCase();
      const command = commands.find((item) => item.shortcut === shortcut);
      if (!command) return;
      event.preventDefault();
      execute(command);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, commands, filtered, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/55 p-3 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) close();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Hızlı işlem paleti"
        className="mx-auto mt-[10vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-[var(--pms-border)] px-4 py-3">
          <Search className="h-5 w-5 shrink-0 text-[var(--pms-text-faint)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="İşlem ara: ödeme, fatura, misafir, oda..."
            className="h-10 min-w-0 flex-1 bg-transparent text-base text-[var(--pms-text)] outline-none placeholder:text-[var(--pms-text-faint)]"
          />
          <kbd className="rounded-md border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2 py-1 text-[11px] font-semibold text-[var(--pms-text-dim)]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {filtered.length ? (
            filtered.map((command, index) => (
              <button
                key={command.id}
                type="button"
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => execute(command)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition",
                  index === activeIndex
                    ? "bg-[var(--pms-accent-soft)] text-[var(--pms-accent)]"
                    : "text-[var(--pms-text)] hover:bg-[var(--pms-card)]",
                )}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card2)] text-base font-semibold">
                  {command.glyph}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{command.label}</span>
                  <span className="block truncate text-xs text-[var(--pms-text-dim)]">{command.hint}</span>
                </span>
                {command.shortcut ? (
                  <kbd className="shrink-0 rounded-md border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-2 py-1 text-[11px] font-semibold text-[var(--pms-text-dim)]">
                    {command.shortcut}
                  </kbd>
                ) : null}
              </button>
            ))
          ) : (
            <div className="px-4 py-10 text-center text-sm text-[var(--pms-text-dim)]">
              Eşleşen işlem yok. Misafir/rezervasyon/fatura içeriğinde global arama bir sonraki katmanda bağlanacak.
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--pms-border)] px-4 py-2.5 text-[11px] text-[var(--pms-text-dim)]">
          <span><kbd>↑↓</kbd> seç</span>
          <span><kbd>Enter</kbd> aç</span>
          <span><kbd>Esc</kbd> kapat</span>
          <span className="ml-auto font-semibold text-[var(--pms-text)]">Ctrl + K</span>
        </footer>
      </section>
    </div>
  );
}
