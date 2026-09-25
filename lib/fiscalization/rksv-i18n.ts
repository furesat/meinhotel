import type { AppLanguage } from "@/lib/i18n";
import type { RksvCheck } from "@/lib/fiscalization/rksv";

type RksvStrings = {
  title: string;
  intro: string;
  cashRegisterId: string;
  cashRegisterHelp: string;
  registeredOn: string;
  registeredHelp: string;
  credentials: string;
  credentialsSet: string;
  credentialsUnset: string;
  credentialsHelp: string;
  clearCredentials: string;
  save: string;
  ready: string;
  notReady: string;
  checks: Record<RksvCheck, string>;
  pending: string;
  unsigned: string;
  signPending: string;
  signPendingHelp: string;
  forbidden: string;
  saved: string;
  signed: string;
};

const de: RksvStrings = {
  title: "Registrierkasse (RKSV)",
  intro: "Bar- und Kartenzahlungen sind Barumsätze und müssen signiert werden. Die Signatur kommt von einem zertifizierten Anbieter (z. B. fiskaltrust, A-Trust); das PMS liefert Beleg, MwSt.-Aufteilung und Kassen-ID und ist dafür bereit.",
  cashRegisterId: "Kassen-ID",
  cashRegisterHelp: "Wie bei FinanzOnline registriert (Buchstaben, Ziffern, . _ -).",
  registeredOn: "FinanzOnline-Registrierung am",
  registeredHelp: "Datum der Registrierung von Kasse und Signaturerstellungseinheit.",
  credentials: "Zugangsdaten des Anbieters",
  credentialsSet: "Gespeichert",
  credentialsUnset: "Nicht gesetzt",
  credentialsHelp: "Wird nur gespeichert, nie wieder angezeigt. Leer lassen = unverändert.",
  clearCredentials: "Gespeicherte Zugangsdaten löschen",
  save: "RKSV-Einstellungen speichern",
  ready: "Bereit: Belege werden beim Zahlen signiert.",
  notReady: "Noch nicht bereit — Zahlungen werden erfasst, Belege warten auf die Signatur:",
  checks: {
    provider: "Signaturanbieter wählen (Modus „Provider“ + Name)",
    credentials: "Zugangsdaten des Anbieters hinterlegen",
    cashRegisterId: "Kassen-ID eintragen",
    registered: "FinanzOnline-Registrierung bestätigen",
    taxRates: "Steuersätze prüfen — nur 20/10/13/0/19 % sind RKSV-fähig",
  },
  pending: "Wartende Belege (Bar/Karte)",
  unsigned: "Ohne Signatur erfasst",
  signPending: "Wartende Belege jetzt signieren",
  signPendingHelp: "Signiert alle wartenden Bar- und Kartenbelege, sobald der Anbieter bereit ist.",
  forbidden: "Nur Inhaber und Manager dürfen die RKSV-Einstellungen ändern.",
  saved: "RKSV-Einstellungen gespeichert.",
  signed: "Wartende Belege verarbeitet: {n}.",
};

const tr: RksvStrings = {
  title: "Yazar kasa (RKSV)",
  intro: "Nakit ve kart ödemeleri Barumsatz'dır ve imzalanmalıdır. İmzayı sertifikalı bir sağlayıcı atar (ör. fiskaltrust, A-Trust); PMS fişi, KDV dağılımını ve Kassen-ID'yi hazırlar ve buna hazırdır.",
  cashRegisterId: "Kassen-ID",
  cashRegisterHelp: "FinanzOnline'a kayıtlı haliyle (harf, rakam, . _ -).",
  registeredOn: "FinanzOnline kayıt tarihi",
  registeredHelp: "Kasa ve imza biriminin kaydedildiği tarih.",
  credentials: "Sağlayıcı erişim bilgisi",
  credentialsSet: "Kayıtlı",
  credentialsUnset: "Girilmedi",
  credentialsHelp: "Sadece kaydedilir, bir daha gösterilmez. Boş bırakırsan değişmez.",
  clearCredentials: "Kayıtlı erişim bilgisini sil",
  save: "RKSV ayarlarını kaydet",
  ready: "Hazır: fişler ödeme anında imzalanır.",
  notReady: "Henüz hazır değil — ödemeler kaydediliyor, fişler imzayı bekliyor:",
  checks: {
    provider: "İmza sağlayıcısını seç (mod „Provider“ + ad)",
    credentials: "Sağlayıcı erişim bilgisini gir",
    cashRegisterId: "Kassen-ID gir",
    registered: "FinanzOnline kaydını onayla",
    taxRates: "Vergi oranlarını kontrol et — yalnızca %20/10/13/0/19 RKSV uyumlu",
  },
  pending: "İmza bekleyen fişler (nakit/kart)",
  unsigned: "İmzasız kaydedilmiş",
  signPending: "Bekleyen fişleri şimdi imzala",
  signPendingHelp: "Sağlayıcı hazır olunca bekleyen tüm nakit ve kart fişlerini imzalar.",
  forbidden: "RKSV ayarlarını yalnızca otel sahibi ve yönetici değiştirebilir.",
  saved: "RKSV ayarları kaydedildi.",
  signed: "Bekleyen fişler işlendi: {n}.",
};

const en: RksvStrings = {
  ...de,
  title: "Cash register (RKSV)",
  intro: "Cash and card payments are cash turnover (Barumsatz) and must be signed. A certified provider (e.g. fiskaltrust, A-Trust) signs; the PMS supplies the receipt, VAT split and register id and is ready for it.",
  cashRegisterId: "Cash register id (Kassen-ID)",
  cashRegisterHelp: "As registered with FinanzOnline (letters, digits, . _ -).",
  registeredOn: "FinanzOnline registration date",
  registeredHelp: "Date the register and signature unit were registered.",
  credentials: "Provider credentials",
  credentialsSet: "Stored",
  credentialsUnset: "Not set",
  credentialsHelp: "Stored only, never shown again. Leave empty to keep.",
  clearCredentials: "Delete stored credentials",
  save: "Save RKSV settings",
  ready: "Ready: receipts are signed at payment.",
  notReady: "Not ready yet — payments are recorded, receipts wait for signing:",
  checks: {
    provider: "Choose the signing provider (mode \"provider\" + name)",
    credentials: "Store the provider credentials",
    cashRegisterId: "Enter the cash register id",
    registered: "Confirm the FinanzOnline registration",
    taxRates: "Check tax rates — only 20/10/13/0/19 % are RKSV buckets",
  },
  pending: "Receipts waiting (cash/card)",
  unsigned: "Recorded unsigned",
  signPending: "Sign waiting receipts now",
  signPendingHelp: "Signs every waiting cash and card receipt once the provider is ready.",
  forbidden: "Only owners and managers may change the RKSV settings.",
  saved: "RKSV settings saved.",
  signed: "Waiting receipts processed: {n}.",
};

export function getRksvStrings(language: AppLanguage): RksvStrings {
  return language === "tr" ? tr : language === "en" ? en : de;
}
