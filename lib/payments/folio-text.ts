import type { AppLanguage } from "@/lib/i18n";
import { formatHotelDate } from "@/lib/dates/format";

// The database posts each night as "Accommodation 2026-12-24" and keeps the
// price reference as JSON in the entry's notes. Both are for machines: the
// guest's folio shows the night in the reader's language and no reference data.
const NIGHT: Record<AppLanguage, string> = { de: "Übernachtung", en: "Accommodation", tr: "Konaklama" };
const POSTED_NIGHT = /^Accommodation (\d{4}-\d{2}-\d{2})$/;

export function folioEntryText(description: string | null | undefined, language: AppLanguage): string {
  const text = (description ?? "").trim();
  const night = POSTED_NIGHT.exec(text);
  return night ? `${NIGHT[language]} · ${formatHotelDate(night[1], language)}` : text;
}

/** The operator's note, or null when the notes column holds reference data. */
export function folioEntryNote(notes: string | null | undefined): string | null {
  const text = (notes ?? "").trim();
  if (!text) return null;
  if (!text.startsWith("{")) return text;
  try {
    return typeof JSON.parse(text) === "object" ? null : text;
  } catch {
    return text;
  }
}
