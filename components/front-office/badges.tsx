import { cn } from "@/lib/utils";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";

// Client-safe presentational badges and color maps (no server-only imports), so
// they can be rendered from both Server Components and Client Components. The
// localized async <StatusBadge>/<HousekeepingBadge> wrappers live in
// components/front-office-utils.tsx and render these with a resolved label.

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

const pill = "inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold";

export function StatusPill({ status, label }: { status: ReservationStatus; label: string }) {
  return <span className={cn(pill, reservationStatusClasses[status])}>{label}</span>;
}

export function HousekeepingPill({ status, label }: { status: HousekeepingStatus; label: string }) {
  return <span className={cn(pill, housekeepingStatusClasses[status])}>{label}</span>;
}
