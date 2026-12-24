// Texts for a guest's data protection requests (Art. 15 / 17 GDPR). Dependency-free.

import type { SupportedLocale } from "@/lib/localization/registry";

const STRINGS = {
  de: {
    title: "Datenschutz-Anfrage",
    export: "Daten herunterladen",
    exportHint: "Alle gespeicherten Daten dieses Gastes als Datei, um eine Auskunft zu beantworten.",
    erase: "Daten löschen",
    eraseHint: "Entfernt Kontaktdaten, Vorlieben, Notizen und Newsletter. Meldedaten, Rechnungsdaten und Hausverbote bleiben bis zum Ende der gesetzlichen Aufbewahrung (7 Jahre), danach wird der Gast vollständig anonymisiert.",
    eraseConfirm: "Daten dieses Gastes löschen? Das lässt sich nicht rückgängig machen.",
    reduced: "Kontaktdaten, Vorlieben und Notizen sind gelöscht. Melde- und Rechnungsdaten bleiben bis zum Ende der gesetzlichen Aufbewahrung gespeichert.",
    anonymized: "Der Gast ist anonymisiert. Ausgestellte Rechnungen bleiben unverändert.",
    openStay: "Dieser Gast hat noch einen offenen oder kommenden Aufenthalt. Bitte erst nach der Abreise löschen oder die Reservierung stornieren.",
    failed: "Die Daten konnten nicht gelöscht werden. Bitte noch einmal versuchen.",
  },
  en: {
    title: "Privacy request",
    export: "Download data",
    exportHint: "Everything stored about this guest in one file, to answer an access request.",
    erase: "Erase data",
    eraseHint: "Removes contact details, preferences, notes and newsletter. Registration data, billing data and house bans stay until the legal retention period (7 years) ends; after that the guest is fully anonymised.",
    eraseConfirm: "Erase this guest's data? This cannot be undone.",
    reduced: "Contact details, preferences and notes have been erased. Registration and billing data stay until the legal retention period ends.",
    anonymized: "The guest has been anonymised. Issued invoices stay unchanged.",
    openStay: "This guest still has a current or upcoming stay. Erase the data after departure, or cancel the reservation first.",
    failed: "The data could not be erased. Please try again.",
  },
  tr: {
    title: "Kişisel veri talebi",
    export: "Verileri indir",
    exportHint: "Bilgi talebini yanıtlamak için bu misafir hakkında kayıtlı her şey tek dosyada.",
    erase: "Verileri sil",
    eraseHint: "İletişim bilgilerini, tercihleri, notları ve bülten kaydını siler. Kayıt ve fatura bilgileri ile konaklama yasağı, yasal saklama süresi (7 yıl) bitene kadar kalır; sonrasında misafir tamamen anonimleştirilir.",
    eraseConfirm: "Bu misafirin verileri silinsin mi? Bu işlem geri alınamaz.",
    reduced: "İletişim bilgileri, tercihler ve notlar silindi. Kayıt ve fatura bilgileri yasal saklama süresi bitene kadar kalır.",
    anonymized: "Misafir anonimleştirildi. Kesilmiş faturalar değişmedi.",
    openStay: "Bu misafirin süren veya yaklaşan bir konaklaması var. Verileri çıkıştan sonra silin ya da önce rezervasyonu iptal edin.",
    failed: "Veriler silinemedi. Lütfen yeniden deneyin.",
  },
} as const;

export type GuestPrivacyStrings = { [K in keyof (typeof STRINGS)["de"]]: string };
export type GuestPrivacyNotice = "reduced" | "anonymized" | "openStay" | "failed";

export function getGuestPrivacyStrings(language: string): GuestPrivacyStrings {
  return STRINGS[(language in STRINGS ? language : "de") as SupportedLocale];
}

/** What the page may show for `?privacy=…` — never free text from the address bar. */
export function guestPrivacyNotice(value: string | null | undefined): GuestPrivacyNotice | null {
  return value === "reduced" || value === "anonymized" || value === "openStay" || value === "failed" ? value : null;
}
