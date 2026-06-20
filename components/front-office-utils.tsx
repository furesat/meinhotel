import { dateNights, guestDisplayName } from "@/lib/front-office/metrics";
import { getTranslations } from "@/lib/i18n";
import { HousekeepingPill, StatusPill, housekeepingStatusClasses, reservationStatusClasses } from "@/components/front-office/badges";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";

export const formatGuestName = guestDisplayName;
export const nights = dateNights;
export { reservationStatusClasses, housekeepingStatusClasses };

export function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// Async server components: badge text is localized from the active language.
// These are only rendered inside Server Components.
export async function StatusBadge({ status }: { status: ReservationStatus }) {
  const t = await getTranslations();
  return <StatusPill status={status} label={t.status[status]} />;
}

export async function HousekeepingBadge({ status }: { status: HousekeepingStatus }) {
  const t = await getTranslations();
  return <HousekeepingPill status={status} label={t.housekeepingStatus[status]} />;
}
