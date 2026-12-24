import type { AppLanguage } from "@/lib/i18n";
import type { SetupStepKey } from "./checklist";

type SetupStrings = {
  title: string;
  progress: (done: number, total: number) => string;
  done: string;
  hide: string;
  steps: Record<SetupStepKey, { title: string; text: string }>;
};

export const setupStrings: Record<AppLanguage, SetupStrings> = {
  de: {
    title: "Haus einrichten",
    progress: (done, total) => `${done} von ${total} erledigt`,
    done: "Erledigt",
    hide: "Liste ausblenden",
    steps: {
      invoiceData: { title: "Rechnungsdaten eintragen", text: "Firmenname, Anschrift und UID stehen auf jeder Rechnung." },
      rooms: { title: "Zimmer anlegen", text: "Kategorien und Zimmernummern, damit Sie buchen können." },
      prices: { title: "Erste Preise eintragen", text: "Ein Preis pro Kategorie genügt für 12 Monate." },
      cityTax: { title: "Ortstaxe eintragen", text: "Der Betrag Ihrer Gemeinde kommt dann von selbst auf die Rechnung." },
      foodTax: { title: "Umsatzsteuer für Speisen prüfen", text: "In Österreich gelten für Speisen im Restaurant 10 %. Bei Ihnen steht ein anderer Satz." },
    },
  },
  en: {
    title: "Set up your hotel",
    progress: (done, total) => `${done} of ${total} done`,
    done: "Done",
    hide: "Hide this list",
    steps: {
      invoiceData: { title: "Enter invoice details", text: "Company name, address and VAT number appear on every invoice." },
      rooms: { title: "Add rooms", text: "Categories and room numbers, so you can take bookings." },
      prices: { title: "Enter your first prices", text: "One price per category covers 12 months." },
      cityTax: { title: "Enter the city tax", text: "Your municipality's amount is then added to invoices by itself." },
      foodTax: { title: "Check the VAT rate for food", text: "Restaurant food in Austria is taxed at 10%. Your hotel uses a different rate." },
    },
  },
  tr: {
    title: "Oteli kurun",
    progress: (done, total) => `${total} adımdan ${done} tamam`,
    done: "Tamam",
    hide: "Listeyi gizle",
    steps: {
      invoiceData: { title: "Fatura bilgilerini girin", text: "Firma adı, adres ve vergi numarası her faturada yer alır." },
      rooms: { title: "Odaları ekleyin", text: "Rezervasyon alabilmek için kategoriler ve oda numaraları." },
      prices: { title: "İlk fiyatları girin", text: "Kategori başına tek fiyat 12 ay için yeterli." },
      cityTax: { title: "Konaklama vergisini girin", text: "Belediyenizin tutarı faturaya kendiliğinden eklenir." },
      foodTax: { title: "Yemek KDV oranını kontrol edin", text: "Avusturya'da restoranda yemek için oran %10. Sizde farklı bir oran kayıtlı." },
    },
  },
};
