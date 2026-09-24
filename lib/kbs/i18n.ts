import type { AppLanguage } from "@/lib/i18n";
import type { KbsIssue } from "@/lib/kbs/police-list";

type Strings = {
  eyebrow: string;
  title: string;
  subtitle: string;
  date: string;
  show: string;
  csv: string;
  print: string;
  arrivals: string;
  departures: string;
  inHouse: string;
  empty: string;
  incomplete: string;
  allComplete: string;
  mode: string;
  modes: Record<"police" | "gendarmerie" | "none", string>;
  settings: string;
  transportNote: string;
  forbidden: string;
  loadError: string;
  cols: { room: string; name: string; id: string; nationality: string; birth: string; stay: string; missing: string };
  citizen: Record<"tr" | "foreign" | "unknown", string>;
  issues: Record<KbsIssue, string>;
};

const tr: Strings = {
  eyebrow: "Ön Büro",
  title: "Polis Listesi (KBS)",
  subtitle: "Kimlik Bildirim Sistemi için günlük giriş, çıkış ve konaklayan misafir listeleri. Eksik kimlik bilgisi olan misafirler işaretlenir.",
  date: "Tarih",
  show: "Göster",
  csv: "CSV indir",
  print: "Yazdır",
  arrivals: "Giriş bildirimi",
  departures: "Çıkış bildirimi",
  inHouse: "Konaklayanlar",
  empty: "Kayıt yok.",
  incomplete: "{n} misafirin kimlik bilgisi eksik — bildirimden önce tamamlayın.",
  allComplete: "Tüm misafirlerin kimlik bilgisi tam.",
  mode: "Bildirim türü",
  modes: { police: "Emniyet", gendarmerie: "Jandarma", none: "Tanımlı değil" },
  settings: "KBS ayarları",
  transportNote: "Otomatik KBS web servisi gönderimi otelin KBS kullanıcı bilgileriyle ayrı bir adımda bağlanacak; şimdilik listeyi CSV/çıktı olarak kullanın.",
  forbidden: "Bu listeyi görme yetkiniz yok.",
  loadError: "Liste yüklenemedi: {msg}",
  cols: { room: "Oda", name: "Ad Soyad", id: "TCKN / Pasaport", nationality: "Uyruk", birth: "Doğum", stay: "Giriş – Çıkış", missing: "Eksik" },
  citizen: { tr: "T.C.", foreign: "Yabancı", unknown: "?" },
  issues: {
    first_name: "ad",
    last_name: "soyad",
    birth_date: "doğum tarihi",
    gender: "cinsiyet",
    nationality: "uyruk",
    tckn_invalid: "geçerli TCKN",
    document_number: "pasaport no",
  },
};

const de: Strings = {
  eyebrow: "Front Office",
  title: "Meldeliste (KBS)",
  subtitle: "Tägliche An-, Abreise- und Gästelisten für das türkische Meldesystem (KBS). Gäste mit fehlenden Ausweisdaten werden markiert.",
  date: "Datum",
  show: "Anzeigen",
  csv: "CSV herunterladen",
  print: "Drucken",
  arrivals: "Anreisemeldung",
  departures: "Abreisemeldung",
  inHouse: "Gäste im Haus",
  empty: "Keine Einträge.",
  incomplete: "Bei {n} Gäst(en) fehlen Ausweisdaten — vor der Meldung ergänzen.",
  allComplete: "Alle Ausweisdaten vollständig.",
  mode: "Meldestelle",
  modes: { police: "Polizei", gendarmerie: "Gendarmerie", none: "Nicht festgelegt" },
  settings: "KBS-Einstellungen",
  transportNote: "Die automatische Übermittlung an den KBS-Webdienst wird in einem eigenen Schritt mit den KBS-Zugangsdaten angebunden; bis dahin Liste als CSV/Druck verwenden.",
  forbidden: "Sie haben keine Berechtigung für diese Liste.",
  loadError: "Liste konnte nicht geladen werden: {msg}",
  cols: { room: "Zimmer", name: "Name", id: "TCKN / Pass", nationality: "Nationalität", birth: "Geburt", stay: "An – Ab", missing: "Fehlt" },
  citizen: { tr: "TR", foreign: "Ausland", unknown: "?" },
  issues: {
    first_name: "Vorname",
    last_name: "Nachname",
    birth_date: "Geburtsdatum",
    gender: "Geschlecht",
    nationality: "Nationalität",
    tckn_invalid: "gültige TCKN",
    document_number: "Passnummer",
  },
};

const en: Strings = {
  eyebrow: "Front Office",
  title: "Police List (KBS)",
  subtitle: "Daily arrival, departure and in-house lists for the Turkish identity reporting system (KBS). Guests with missing identity data are flagged.",
  date: "Date",
  show: "Show",
  csv: "Download CSV",
  print: "Print",
  arrivals: "Arrival report",
  departures: "Departure report",
  inHouse: "In house",
  empty: "No entries.",
  incomplete: "{n} guest(s) have missing identity data — complete it before reporting.",
  allComplete: "All identity data complete.",
  mode: "Reporting authority",
  modes: { police: "Police", gendarmerie: "Gendarmerie", none: "Not set" },
  settings: "KBS settings",
  transportNote: "Automatic transmission to the KBS web service will be connected in a separate step using the hotel's KBS credentials; until then use the CSV / print-out.",
  forbidden: "You are not allowed to view this list.",
  loadError: "The list could not be loaded: {msg}",
  cols: { room: "Room", name: "Name", id: "TCKN / Passport", nationality: "Nationality", birth: "Birth", stay: "Arrival – Departure", missing: "Missing" },
  citizen: { tr: "TR", foreign: "Foreign", unknown: "?" },
  issues: {
    first_name: "first name",
    last_name: "last name",
    birth_date: "birth date",
    gender: "gender",
    nationality: "nationality",
    tckn_invalid: "valid TCKN",
    document_number: "passport no",
  },
};

export const kbsStrings: Record<AppLanguage, Strings> = { tr, de, en };
