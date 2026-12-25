import type { AppLanguage } from "@/lib/i18n";

/** Settings → system messages (owner/manager view of captured errors). */
const de = {
  title: "Systemmeldungen",
  intro: "Die letzten 1.000 aufgezeichneten Fehler dieses Hotels, zum Prüfen und für den Support.",
  export: "Als CSV-Datei speichern",
  table: "Tabelle der Systemmeldungen",
  empty: "Es wurden keine Fehler aufgezeichnet.",
  latest: "Angezeigt werden die neuesten {{count}}. Die Datei enthält alle.",
  columns: { time: "Zeit", type: "Art", menu: "Bereich", link: "Seite", context: "Zusammenhang", message: "Meldung", details: "Technische Details" },
};

export type SystemHealthStrings = typeof de;

export const systemHealthStrings: Record<AppLanguage, SystemHealthStrings> = {
  de,
  en: {
    title: "System messages",
    intro: "The last 1,000 errors recorded for this hotel, for checking and for support.",
    export: "Save as CSV file",
    table: "System messages table",
    empty: "No errors have been recorded.",
    latest: "The latest {{count}} are shown. The file contains all of them.",
    columns: { time: "Time", type: "Type", menu: "Area", link: "Page", context: "Context", message: "Message", details: "Technical details" },
  },
  tr: {
    title: "Sistem mesajları",
    intro: "Bu otel için kaydedilen son 1.000 hata; inceleme ve destek için.",
    export: "CSV dosyası olarak kaydet",
    table: "Sistem mesajları tablosu",
    empty: "Kaydedilmiş hata yok.",
    latest: "En yeni {{count}} kayıt gösteriliyor. Dosyada tümü bulunur.",
    columns: { time: "Zaman", type: "Tür", menu: "Bölüm", link: "Sayfa", context: "Bağlam", message: "Mesaj", details: "Teknik ayrıntılar" },
  },
};
