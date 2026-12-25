import type { AppLanguage } from "@/lib/i18n";

/** Texts of the crash screens. They must work without the dictionary or a server round trip. */
export const errorScreenStrings: Record<AppLanguage, { title: string; body: string; crashed: string; crashedBody: string; retry: string; dashboard: string; reference: string }> = {
  de: {
    title: "Etwas ist schiefgelaufen",
    body: "Diese Seite konnte nicht geladen werden. Der Rest des Programms funktioniert weiter. Versuchen Sie es erneut oder gehen Sie zum Dashboard.",
    crashed: "Das Programm wurde unterbrochen",
    crashedBody: "Ein unerwarteter Fehler hat die Anzeige gestoppt. Bitte versuchen Sie es erneut.",
    retry: "Erneut versuchen",
    dashboard: "Zum Dashboard",
    reference: "Fehlernummer für den Support",
  },
  en: {
    title: "Something went wrong",
    body: "This page could not be loaded. The rest of the program keeps working. Try again or go to the dashboard.",
    crashed: "The program was interrupted",
    crashedBody: "An unexpected error stopped the page. Please try again.",
    retry: "Try again",
    dashboard: "Go to dashboard",
    reference: "Error number for support",
  },
  tr: {
    title: "Bir şeyler ters gitti",
    body: "Bu sayfa yüklenemedi. Programın geri kalanı çalışmaya devam ediyor. Tekrar deneyin veya panele dönün.",
    crashed: "Program kesintiye uğradı",
    crashedBody: "Beklenmeyen bir hata sayfayı durdurdu. Lütfen tekrar deneyin.",
    retry: "Tekrar dene",
    dashboard: "Panele dön",
    reference: "Destek için hata numarası",
  },
};

/** For the root crash screen, which replaces the whole page including the language provider. */
export function languageFromCookie(cookie: string): AppLanguage {
  const value = /(?:^|;\s*)meinhotel_lang=(de|en|tr)(?:;|$)/.exec(cookie)?.[1];
  return (value as AppLanguage | undefined) ?? "de";
}
