import { getAppLanguage } from "@/lib/i18n";

/** Rows a long list renders at once; the rest is reachable through the search. */
export const LIST_LIMIT = 300;

const texts = {
  de: (shown: string, total: string, search: boolean) => `${shown} von ${total} angezeigt.${search ? " Die übrigen finden Sie über die Suche." : ""}`,
  en: (shown: string, total: string, search: boolean) => `Showing ${shown} of ${total}.${search ? " Use the search to find the others." : ""}`,
  tr: (shown: string, total: string, search: boolean) => `${total} kayıttan ${shown} tanesi gösteriliyor.${search ? " Diğerlerini aramayla bulabilirsiniz." : ""}`,
};

/** Says so when a list is longer than what is on screen. Never cut a list silently. */
export async function ListLimitNote({ total, search = true }: { total: number; search?: boolean }) {
  if (total <= LIST_LIMIT) return null;
  const language = await getAppLanguage();
  const number = new Intl.NumberFormat(language === "de" ? "de-AT" : language);
  return <p className="px-3 py-2 text-sm text-muted-foreground">{texts[language](number.format(LIST_LIMIT), number.format(total), search)}</p>;
}
