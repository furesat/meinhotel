"use client";

import { HousekeepingPill } from "@/components/front-office/badges";
import { cn } from "@/lib/utils";
import { housekeepingStatusOrder, type HkLabels } from "@/lib/housekeeping/status";
import type { HkRoom } from "@/lib/housekeeping/room-state";
import type { HousekeepingStatus } from "@/types/domain";

const buttonTone: Record<HousekeepingStatus, string> = {
  clean: "data-[active=true]:bg-emerald-600 data-[active=true]:text-white",
  dirty: "data-[active=true]:bg-orange-600 data-[active=true]:text-white",
  inspected: "data-[active=true]:bg-sky-600 data-[active=true]:text-white",
  out_of_order: "data-[active=true]:bg-rose-600 data-[active=true]:text-white",
};

export function HousekeepingRoomCard({ room, selected, labels, pending, onToggleSelect, onSetStatus }: {
  room: HkRoom;
  selected: boolean;
  labels: HkLabels;
  pending: boolean;
  onToggleSelect: (id: string) => void;
  onSetStatus: (ids: string[], status: HousekeepingStatus) => void;
}) {
  const ooo = room.status === "out_of_order";
  return (
    <div className={cn("flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-sm transition", selected && "ring-2 ring-blue-500", ooo && "border-[var(--pms-red)] bg-[var(--pms-red-soft)]", pending && "opacity-70")}>
      <div className="flex items-start justify-between gap-2">
        <label className="flex min-w-0 items-start gap-2">
          <input type="checkbox" checked={selected} onChange={() => onToggleSelect(room.id)} className="mt-1 h-5 w-5 shrink-0 rounded border-slate-300" aria-label={`${room.number}`} />
          <span className="min-w-0">
            <span className="block text-xl font-bold leading-none">{room.number}</span>
            <span className="mt-1 block truncate text-xs text-muted-foreground">{room.categoryCode ?? room.categoryName ?? "—"}{room.floor ? ` · ${labels.byFloor} ${room.floor}` : ""}</span>
          </span>
        </label>
        <HousekeepingPill status={room.status} label={labels.statuses[room.status]} />
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
        {ooo ? <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700">{labels.outOfOrderWarning}</span> : null}
        {room.state.arrivalToday ? <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">{labels.arrivalToday}</span> : null}
        {room.state.departureToday ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">{labels.departureToday}</span> : null}
        {room.state.occupied && !room.state.departureToday ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">{labels.occOccupied}</span> : null}
        {!room.state.occupied && !ooo ? <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{labels.occVacant}</span> : null}
      </div>

      <div className="space-y-0.5 text-sm">
        <p className="truncate text-muted-foreground"><span className="text-foreground">{room.state.currentGuest ?? labels.noInHouseGuest}</span></p>
        {room.state.currentStay ? <p className="text-xs text-muted-foreground">{room.state.currentStay}</p> : null}
        {room.state.nextArrival ? <p className="text-xs text-muted-foreground">{labels.nextArrival}: {room.state.nextArrival}</p> : null}
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {housekeepingStatusOrder.map((status) => (
          <button
            key={status}
            type="button"
            data-active={room.status === status}
            aria-pressed={room.status === status}
            disabled={pending}
            aria-label={`${labels.set} ${labels.statuses[status]}`}
            onClick={() => onSetStatus([room.id], status)}
            className={cn("min-h-10 rounded-xl border bg-card text-card-foreground px-1 text-[0.68rem] font-semibold transition hover:bg-muted disabled:opacity-50", buttonTone[status])}
          >
            {labels.statuses[status]}
          </button>
        ))}
      </div>
    </div>
  );
}
