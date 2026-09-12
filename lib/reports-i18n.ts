import type { AppLanguage } from "@/lib/i18n";

const de = {
  revenue: {
    eyebrow: "Berichte",
    title: "Umsatz nach Abteilung",
    subtitle:
      "Folio-Belastungen gruppiert nach Abteilung und Erlöscode (Bar, Restaurant, Logis, Extras …) für den gewählten Zeitraum.",
    from: "Von",
    to: "Bis",
    filter: "Filtern",
    department: "Abteilung",
    revenueCode: "Erlöscode",
    gross: "Brutto",
    net: "Netto",
    tax: "USt",
    count: "Buchungen",
    total: "Gesamtumsatz",
    bySource: "Nach Quelle",
    source: { front_desk: "Rezeption", pos: "POS / Kasse", channel: "Channel", import: "Import" },
    noData: "Keine Umsätze in diesem Zeitraum.",
    unassigned: "Ohne Abteilung",
    posHint:
      "POS-bereit: Bar-/Restaurant-Kassen können später über dieselbe Folio-Schnittstelle (Quelle „POS“) buchen; dieser Bericht trennt die Quellen bereits.",
  },
};

type ReportStrings = typeof de;

const en: ReportStrings = {
  revenue: {
    eyebrow: "Reports",
    title: "Revenue by department",
    subtitle:
      "Folio charges grouped by department and revenue code (bar, restaurant, lodging, extras …) for the selected period.",
    from: "From",
    to: "To",
    filter: "Filter",
    department: "Department",
    revenueCode: "Revenue code",
    gross: "Gross",
    net: "Net",
    tax: "Tax",
    count: "Postings",
    total: "Total revenue",
    bySource: "By source",
    source: { front_desk: "Front desk", pos: "POS / till", channel: "Channel", import: "Import" },
    noData: "No revenue in this period.",
    unassigned: "No department",
    posHint:
      "POS ready: bar/restaurant tills can later post through the same folio seam (source “POS”); this report already splits the sources.",
  },
};

const es: ReportStrings = {
  revenue: {
    eyebrow: "Reports",
    title: "Revenue by department",
    subtitle:
      "Folio charges grouped by department and revenue code (bar, restaurant, lodging, extras …) for the selected period.",
    from: "From",
    to: "To",
    filter: "Filter",
    department: "Department",
    revenueCode: "Revenue code",
    gross: "Gross",
    net: "Net",
    tax: "Tax",
    count: "Postings",
    total: "Total revenue",
    bySource: "By source",
    source: { front_desk: "Front desk", pos: "POS / till", channel: "Channel", import: "Import" },
    noData: "No revenue in this period.",
    unassigned: "No department",
    posHint:
      "POS ready: bar/restaurant tills can later post through the same folio seam (source “POS”); this report already splits the sources.",
  },
};

const tr: ReportStrings = {
  revenue: {
    eyebrow: "Raporlar",
    title: "Departman bazlı gelir",
    subtitle:
      "Seçilen dönem için folyo borçları departman ve gelir koduna göre gruplanır (bar, restoran, konaklama, ekstralar …).",
    from: "Başlangıç",
    to: "Bitiş",
    filter: "Filtrele",
    department: "Departman",
    revenueCode: "Gelir kodu",
    gross: "Brüt",
    net: "Net",
    tax: "Vergi",
    count: "Kayıt",
    total: "Toplam gelir",
    bySource: "Kaynağa göre",
    source: { front_desk: "Ön büro", pos: "POS / Kasa", channel: "Kanal", import: "İçe aktarım" },
    noData: "Bu dönemde gelir yok.",
    unassigned: "Departmansız",
    posHint:
      "POS hazır: bar/restoran kasaları ileride aynı folyo dikişinden (kaynak “POS”) işleyebilir; bu rapor kaynakları şimdiden ayırır.",
  },
};

const dictionaries: Record<AppLanguage, ReportStrings> = { de, en, es, tr };

export function getReportStrings(language: AppLanguage): ReportStrings {
  return dictionaries[language] ?? de;
}
