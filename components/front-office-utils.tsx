import { cn } from "@/lib/utils";
import { dateNights, guestDisplayName } from "@/lib/front-office/metrics";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";

export const formatGuestName = guestDisplayName;
export const nights = dateNights;

export function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function StatusBadge({ status }: { status: ReservationStatus }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", reservationStatusClasses[status])}>{label(status)}</span>;
}

export function HousekeepingBadge({ status }: { status: HousekeepingStatus }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", housekeepingStatusClasses[status])}>{label(status)}</span>;
}

export const reservationStatusClasses: Record<ReservationStatus, string> = {
  inquiry: "border border-slate-200 bg-slate-100 text-slate-700",
  confirmed: "border border-blue-200 bg-blue-50 text-blue-700",
  checked_in: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  checked_out: "border border-zinc-200 bg-zinc-100 text-zinc-700",
  cancelled: "border border-rose-200 bg-rose-50 text-rose-700",
  no_show: "border border-amber-200 bg-amber-50 text-amber-800",
};

export const housekeepingStatusClasses: Record<HousekeepingStatus, string> = {
  clean: "border border-emerald-200 bg-emerald-50 text-emerald-700",
  dirty: "border border-orange-200 bg-orange-50 text-orange-700",
  inspected: "border border-sky-200 bg-sky-50 text-sky-700",
  out_of_order: "border border-rose-200 bg-rose-50 text-rose-700",
};
