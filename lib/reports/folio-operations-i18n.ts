import type { AppLanguage } from "@/lib/i18n";

export type FolioEntryType = "charge" | "payment" | "refund" | "discount" | "transfer" | "split";

type Strings = {
  eyebrow: string; title: string; subtitle: string;
  from: string; to: string; agency: string; department: string; type: string; all: string; apply: string;
  charges: string; discounts: string; net: string;
  date: string; description: string; revenueCode: string; guest: string; nationality: string; amount: string;
  empty: string; loadError: string;
  types: Record<FolioEntryType, string>;
};

export const folioOperationsStrings: Record<AppLanguage, Strings> = {
  de: {
    eyebrow: "Berichte", title: "Foliobuchungen", subtitle: "Alles, was im gewählten Zeitraum auf Gästefolios gebucht wurde. Zahlungen finden Sie unter „Zahlungen“ und im Kassenabschluss.",
    from: "Von", to: "Bis", agency: "Partner", department: "Abteilung", type: "Buchungsart", all: "Alle", apply: "Anzeigen",
    charges: "Leistungen", discounts: "Rabatte", net: "Summe",
    date: "Datum", description: "Beschreibung", revenueCode: "Erlöscode", guest: "Gast", nationality: "Nationalität", amount: "Betrag",
    empty: "Keine Buchungen in diesem Zeitraum.", loadError: "Die Buchungen konnten nicht geladen werden. Bitte laden Sie die Seite neu.",
    types: { charge: "Leistung", payment: "Zahlung", refund: "Rückzahlung", discount: "Rabatt", transfer: "Umbuchung", split: "Aufteilung" },
  },
  en: {
    eyebrow: "Reports", title: "Folio postings", subtitle: "Everything posted to guest folios in the selected period. Payments are under “Payments” and in the cash closing.",
    from: "From", to: "To", agency: "Partner", department: "Department", type: "Posting type", all: "All", apply: "Show",
    charges: "Charges", discounts: "Discounts", net: "Total",
    date: "Date", description: "Description", revenueCode: "Revenue code", guest: "Guest", nationality: "Nationality", amount: "Amount",
    empty: "No postings in this period.", loadError: "The postings could not be loaded. Please reload the page.",
    types: { charge: "Charge", payment: "Payment", refund: "Refund", discount: "Discount", transfer: "Transfer", split: "Split" },
  },
  tr: {
    eyebrow: "Raporlar", title: "Folyo işlemleri", subtitle: "Seçilen dönemde misafir folyolarına işlenen her şey. Ödemeler “Ödemeler” sayfasında ve kasa kapanışındadır.",
    from: "Başlangıç", to: "Bitiş", agency: "Acente", department: "Departman", type: "İşlem türü", all: "Tümü", apply: "Göster",
    charges: "Harcamalar", discounts: "İndirimler", net: "Toplam",
    date: "Tarih", description: "Açıklama", revenueCode: "Gelir kodu", guest: "Misafir", nationality: "Uyruk", amount: "Tutar",
    empty: "Bu dönemde işlem yok.", loadError: "İşlemler yüklenemedi. Lütfen sayfayı yenileyin.",
    types: { charge: "Harcama", payment: "Ödeme", refund: "İade", discount: "İndirim", transfer: "Aktarma", split: "Bölme" },
  },
};
