"use client";

import { useAppLanguage } from "@/components/i18n/language-context";
import { formatHotelDate, formatHotelDateRange } from "@/lib/dates/format";

/** A date, or a stay with `to`, in the reader's language. Usable from server and client components. */
export function HotelDate({ value, to, empty = "—" }: { value: string | null | undefined; to?: string | null; empty?: string }) {
  const language = useAppLanguage();
  return <>{(to === undefined ? formatHotelDate(value, language) : formatHotelDateRange(value, to, language)) || empty}</>;
}
