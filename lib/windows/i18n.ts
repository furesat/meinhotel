import type { AppLanguage } from "@/lib/i18n";

const de = {
  minimize: "Minimieren",
  maximize: "Maximieren",
  restore: "Wiederherstellen",
  close: "Schließen",
  closeAll: "Alle schließen",
  windows: "Fenster",
  newWindow: "Neues Fenster",
  demoTitle: "Arbeitsfenster",
  demoBody:
    "Window-Manager-Grundlage: Fenster lassen sich öffnen, fokussieren, verschieben, minimieren und maximieren. Auf dem Desktop mehrere Fenster gleichzeitig, auf Mobilgeräten als Vollbild.",
  modules: {
    reservations: "Reservierungen",
    newReservation: "Neue Reservierung",
    reception: "Rezeption",
    roomPlan: "Zimmerplan",
    housekeeping: "Housekeeping",
    guests: "Gäste",
    frontCashFolio: "Rezeptionskasse / Folio",
    pos: "POS",
    invoices: "Rechnungen",
  },
};

type WindowStrings = typeof de;

const en: WindowStrings = {
  minimize: "Minimize",
  maximize: "Maximize",
  restore: "Restore",
  close: "Close",
  closeAll: "Close all",
  windows: "Windows",
  newWindow: "New window",
  demoTitle: "Workspace window",
  demoBody:
    "Window manager foundation: windows can be opened, focused, moved, minimized and maximized. Multiple at once on desktop, full-screen on mobile.",
  modules: {
    reservations: "Reservations",
    newReservation: "New reservation",
    reception: "Front Desk",
    roomPlan: "Room Plan",
    housekeeping: "Housekeeping",
    guests: "Guests",
    frontCashFolio: "Front Desk Cashier / Folio",
    pos: "POS",
    invoices: "Invoices",
  },
};

const tr: WindowStrings = {
  minimize: "Küçült",
  maximize: "Büyüt",
  restore: "Geri yükle",
  close: "Kapat",
  closeAll: "Tümünü kapat",
  windows: "Pencereler",
  newWindow: "Yeni pencere",
  demoTitle: "Çalışma penceresi",
  demoBody:
    "Pencere yöneticisi temeli: pencereler açılabilir, öne alınabilir, taşınabilir, küçültülüp büyütülebilir. Masaüstünde çoklu, mobilde tam ekran.",
  modules: {
    reservations: "Rezervasyonlar",
    newReservation: "Yeni Rezervasyon",
    reception: "Ön Büro",
    roomPlan: "Oda Planı",
    housekeeping: "Kat Hizmetleri",
    guests: "Misafirler",
    frontCashFolio: "Resepsiyon Kasası / Folyo",
    pos: "POS",
    invoices: "Faturalar",
  },
};

const dictionaries: Record<AppLanguage, WindowStrings> = { de, en, tr };

export function getWindowStrings(language: AppLanguage): WindowStrings {
  return dictionaries[language] ?? de;
}
