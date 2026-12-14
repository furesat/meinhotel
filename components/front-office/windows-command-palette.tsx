"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import type { AppLanguage } from "@/lib/i18n";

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

const PALETTE_TEXT: Record<AppLanguage, {
  aria: string;
  placeholder: string;
  noMatch: string;
  select: string;
  open: string;
  close: string;
  commands: Record<string, { label: string; hint: string }>;
}> = {
  de: {
    aria: "Schnellaktionen",
    placeholder: "Aktion suchen: Zahlung, Rechnung, Gast, Zimmer...",
    noMatch: "Keine passende Aktion. Die globale Suche in Gästen, Reservierungen und Rechnungen folgt in einer späteren Ausbaustufe.",
    select: "auswählen",
    open: "öffnen",
    close: "schließen",
    commands: {
      "new-reservation": { label: "Neue Reservierung", hint: "Schnell eine Reservierung anlegen" },
      arrivals: { label: "Check-in-Liste", hint: "Heutige erwartete Anreisen öffnen" },
      departures: { label: "Check-out-Liste", hint: "Heutige erwartete Abreisen öffnen" },
      payments: { label: "Zahlung erfassen", hint: "Zahlungen öffnen" },
      invoices: { label: "Rechnung erstellen / suchen", hint: "Rechnungen öffnen" },
      reception: { label: "Rezeptionsplan", hint: "Zimmer-Zeitachse" },
      reservations: { label: "Reservierungszentrale", hint: "Alle Reservierungen öffnen" },
      guests: { label: "Gäste", hint: "Gästekarten öffnen" },
      rooms: { label: "Zimmer", hint: "Zimmerliste öffnen" },
      "front-cash": { label: "Frontkasse", hint: "Kassenbewegungen und Saldo" },
      "room-rack": { label: "Zimmerstatus", hint: "Kompakte Zimmeransicht" },
      housekeeping: { label: "Housekeeping", hint: "Zimmer-Reinigungsstatus" },
    },
  },
  en: {
    aria: "Quick actions",
    placeholder: "Search action: payment, invoice, guest, room...",
    noMatch: "No matching action. Global guest, reservation and invoice content search will be connected in a later layer.",
    select: "select",
    open: "open",
    close: "close",
    commands: {
      "new-reservation": { label: "New reservation", hint: "Create a reservation quickly" },
      arrivals: { label: "Check-in list", hint: "Open today's pending arrivals" },
      departures: { label: "Check-out list", hint: "Open today's pending departures" },
      payments: { label: "Take payment", hint: "Open payments" },
      invoices: { label: "Create / find invoice", hint: "Open invoices" },
      reception: { label: "Front desk plan", hint: "Room timeline" },
      reservations: { label: "Reservation center", hint: "Open all reservations" },
      guests: { label: "Guests", hint: "Open guest profiles" },
      rooms: { label: "Rooms", hint: "Open room list" },
      "front-cash": { label: "Front cash", hint: "Cash movements and balance" },
      "room-rack": { label: "Room rack", hint: "Dense room overview" },
      housekeeping: { label: "Housekeeping", hint: "Room cleaning statuses" },
    },
  },
  tr: {
    aria: "Hızlı işlem paleti",
    placeholder: "İşlem ara: ödeme, fatura, misafir, oda...",
    noMatch: "Eşleşen işlem yok. Misafir, rezervasyon ve fatura içeriğinde global arama sonraki katmanda bağlanacak.",
    select: "seç",
    open: "aç",
    close: "kapat",
    commands: {
      "new-reservation": { label: "Yeni rezervasyon", hint: "Hızlı rezervasyon oluştur" },
      arrivals: { label: "Check-in listesi", hint: "Bugünkü giriş bekleyenleri aç" },
      departures: { label: "Check-out listesi", hint: "Bugünkü çıkış bekleyenleri aç" },
      payments: { label: "Ödeme al", hint: "Ödemeler ekranını aç" },
      invoices: { label: "Fatura oluştur / bul", hint: "Faturalar ekranını aç" },
      reception: { label: "Resepsiyon planı", hint: "Oda zaman çizelgesi" },
      reservations: { label: "Rezervasyon merkezi", hint: "Tüm rezervasyonları aç" },
      guests: { label: "Misafirler", hint: "Misafir kartlarını aç" },
      rooms: { label: "Odalar", hint: "Oda listesini aç" },
      "front-cash": { label: "Ön kasa", hint: "Kasa hareketleri ve bakiye" },
      "room-rack": { label: "Oda durumu", hint: "Yoğun oda görünümü" },
      housekeeping: { label: "Kat Hizmetleri", hint: "Oda temizlik durumları" },
    },
  },
};

const localeFor = (language: AppLanguage) =>
  language === "en" ? "en-US" : language === "tr" ? "tr-TR" : "de-DE";

const normalize = (value: string, locale: string) =>
  value
    .toLocaleLowerCase(locale)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

export function WindowsCommandPalette({ language }: { language: AppLanguage }) {
  const router = useRouter();
  const text = PALETTE_TEXT[language];
  const locale = localeFor(language);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const commands = useMemo<Command[]>(
    () => [
      {
        id: "new-reservation",
        label: text.commands["new-reservation"].label,
        hint: text.commands["new-reservation"].hint,
        glyph: "+",
        href: "/reservations?selected=new",
        keywords: ["yeni", "rezervasyon", "booking", "reservation"],
      },
      {
        id: "arrivals",
        label: text.commands["arrivals"].label,
        hint: text.commands["arrivals"].hint,
        glyph: "→",
        href: "/reception?filter=arrivals",
        shortcut: "F5",
        keywords: ["giris", "checkin", "arrival", "bugun"],
      },
      {
        id: "departures",
        label: text.commands["departures"].label,
        hint: text.commands["departures"].hint,
        glyph: "←",
        href: "/reception?filter=departures",
        shortcut: "F6",
        keywords: ["cikis", "checkout", "departure", "bugun"],
      },
      {
        id: "payments",
        label: text.commands["payments"].label,
        hint: text.commands["payments"].hint,
        glyph: "₺",
        href: "/payments",
        shortcut: "F3",
        keywords: ["odeme", "tahsilat", "nakit", "kart", "payment"],
      },
      {
        id: "invoices",
        label: text.commands["invoices"].label,
        hint: text.commands["invoices"].hint,
        glyph: "▤",
        href: "/invoices",
        shortcut: "F4",
        keywords: ["fatura", "invoice", "fis", "belge"],
      },
      {
        id: "reception",
        label: text.commands["reception"].label,
        hint: text.commands["reception"].hint,
        glyph: "▦",
        href: "/reception",
        keywords: ["resepsiyon", "oda", "plan", "takvim", "calendar"],
      },
      {
        id: "reservations",
        label: text.commands["reservations"].label,
        hint: text.commands["reservations"].hint,
        glyph: "≣",
        href: "/reservations",
        keywords: ["rezervasyon", "reservation", "booking", "liste"],
      },
      {
        id: "guests",
        label: text.commands["guests"].label,
        hint: text.commands["guests"].hint,
        glyph: "☺",
        href: "/guests",
        keywords: ["misafir", "guest", "musteri", "isim", "telefon"],
      },
      {
        id: "rooms",
        label: text.commands["rooms"].label,
        hint: text.commands["rooms"].hint,
        glyph: "⌂",
        href: "/rooms",
        keywords: ["oda", "room", "numara"],
      },
      {
        id: "front-cash",
        label: text.commands["front-cash"].label,
        hint: text.commands["front-cash"].hint,
        glyph: "₺",
        href: "/front-cash",
        shortcut: "F7",
        keywords: ["kasa", "cash", "tahsilat", "para"],
      },
      {
        id: "room-rack",
        label: text.commands["room-rack"].label,
        hint: text.commands["room-rack"].hint,
        glyph: "▣",
        href: "/room-rack",
        keywords: ["rack", "oda", "doluluk", "room"],
      },
      {
        id: "housekeeping",
        label: text.commands["housekeeping"].label,
        hint: text.commands["housekeeping"].hint,
        glyph: "✦",
        href: "/housekeeping",
        keywords: ["housekeeping", "temizlik", "kirli", "temiz", "oda"],
      },
    ],
    [text],
  );

  const filtered = useMemo(() => {
    const needle = normalize(query, locale);
    if (!needle) return commands;
    return commands.filter((command) => {
      const haystack = normalize(
        [command.label, command.hint, command.shortcut ?? "", ...command.keywords].join(" "),
        locale,
      );
      return haystack.includes(needle);
    });
  }, [commands, locale, query]);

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
    const show = () => setOpen(true);
    window.addEventListener("meinhotel:open-command-palette", show);
    return () => window.removeEventListener("meinhotel:open-command-palette", show);
  }, []);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.showModal();
    inputRef.current?.focus();
    return () => {
      dialog?.close();
      previousFocus.current?.focus();
    };
  }, [open]);

  useEffect(() => { setActiveIndex(0); }, [query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A native account dialog owns focus and its contextual F3/F4 shortcuts.
      if (event.defaultPrevented || event.isComposing || (!open && document.querySelector('dialog[open]'))) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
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
        if (event.key === "Enter" && event.target === inputRef.current) {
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
    <dialog
      ref={dialogRef}
      aria-label={text.aria}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.currentTarget === event.target) close(); }}
      className="pms-command-dialog m-auto w-[calc(100%-1.5rem)] max-w-2xl overflow-hidden rounded-2xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] text-[var(--pms-text)] shadow-2xl backdrop:bg-black/55"
    >
      <section>
        <div className="flex items-center gap-3 border-b border-[var(--pms-border)] px-4 py-3">
          <Search className="h-5 w-5 shrink-0 text-[var(--pms-text-faint)]" />
          <input
            ref={inputRef}
            aria-label={text.placeholder}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={text.placeholder}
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
                onFocus={() => setActiveIndex(index)}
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
              {text.noMatch}
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--pms-border)] px-4 py-2.5 text-[11px] text-[var(--pms-text-dim)]">
          <span><kbd>↑↓</kbd> {text.select}</span>
          <span><kbd>Enter</kbd> {text.open}</span>
          <span><kbd>Esc</kbd> {text.close}</span>
          <span className="ml-auto font-semibold text-[var(--pms-text)]">Ctrl / ⌘ + K</span>
        </footer>
      </section>
    </dialog>
  );
}
