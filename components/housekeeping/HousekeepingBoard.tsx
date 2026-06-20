"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { HousekeepingRoomCard } from "@/components/housekeeping/HousekeepingRoomCard";
import { HousekeepingFilters, type FilterState } from "@/components/housekeeping/HousekeepingFilters";
import { HousekeepingBulkActions } from "@/components/housekeeping/HousekeepingBulkActions";
import { setHousekeepingStatusAction } from "@/server/actions/housekeeping";
import { housekeepingStatusOrder, type HkLabels } from "@/lib/housekeeping/status";
import type { HkRoom } from "@/lib/housekeeping/room-state";
import { housekeepingStatusClasses } from "@/components/front-office/badges";
import { cn } from "@/lib/utils";
import type { HousekeepingStatus } from "@/types/domain";

const initialFilters: FilterState = { search: "", floor: "", category: "", status: "", occupancy: "", groupBy: "status" };

export function HousekeepingBoard({ rooms, labels, floors, categories }: {
  rooms: HkRoom[];
  labels: HkLabels;
  floors: string[];
  categories: { id: string; name: string }[];
}) {
  const [optimisticRooms, applyOptimistic] = useOptimistic(rooms, (state, change: { ids: string[]; status: HousekeepingStatus }) =>
    state.map((room) => (change.ids.includes(room.id) ? { ...room, status: change.status } : room)),
  );
  const [pending, startTransition] = useTransition();
  const [filters, setFilters] = useState<FilterState>(initialFilters);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  function setStatus(ids: string[], status: HousekeepingStatus) {
    startTransition(async () => {
      applyOptimistic({ ids, status });
      const data = new FormData();
      data.set("room_ids", ids.join(","));
      data.set("status", status);
      await setHousekeepingStatusAction(data);
    });
  }

  function applyBulk(status: HousekeepingStatus) {
    if (!selected.size) return;
    setStatus([...selected], status);
    setSelected(new Set());
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const counts = useMemo(() => {
    const base: Record<HousekeepingStatus, number> = { clean: 0, dirty: 0, inspected: 0, out_of_order: 0 };
    let arrivals = 0;
    let departures = 0;
    for (const room of optimisticRooms) {
      base[room.status] += 1;
      if (room.state.arrivalToday) arrivals += 1;
      if (room.state.departureToday) departures += 1;
    }
    return { base, arrivals, departures };
  }, [optimisticRooms]);

  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return optimisticRooms.filter((room) => {
      if (filters.floor && room.floor !== filters.floor) return false;
      if (filters.category && room.categoryId !== filters.category) return false;
      if (filters.status && room.status !== filters.status) return false;
      if (filters.occupancy === "vacant" && room.state.occupied) return false;
      if (filters.occupancy === "occupied" && !room.state.occupied) return false;
      if (filters.occupancy === "arriving" && !room.state.arrivalToday) return false;
      if (filters.occupancy === "departing" && !room.state.departureToday) return false;
      if (filters.occupancy === "out_of_order" && room.status !== "out_of_order") return false;
      if (q) {
        const haystack = `${room.number} ${room.state.currentGuest ?? ""} ${room.categoryName ?? ""} ${room.categoryCode ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [optimisticRooms, filters]);

  const groups = useMemo(() => groupRooms(filtered, filters.groupBy, labels), [filtered, filters.groupBy, labels]);
  const dirty = filters.search !== "" || filters.floor !== "" || filters.category !== "" || filters.status !== "" || filters.occupancy !== "" || filters.groupBy !== "status";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {housekeepingStatusOrder.map((status) => (
          <button key={status} type="button" onClick={() => setFilters((f) => ({ ...f, status: f.status === status ? "" : status }))} className={cn("rounded-2xl border p-3 text-left transition hover:shadow-soft", filters.status === status && "ring-2 ring-blue-500")}>
            <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-semibold", housekeepingStatusClasses[status])}>{labels.statuses[status]}</span>
            <p className="mt-1 text-2xl font-bold">{counts.base[status]}</p>
          </button>
        ))}
        <button type="button" onClick={() => setFilters((f) => ({ ...f, occupancy: f.occupancy === "arriving" ? "" : "arriving" }))} className={cn("rounded-2xl border p-3 text-left transition hover:shadow-soft", filters.occupancy === "arriving" && "ring-2 ring-blue-500")}>
          <span className="text-xs font-semibold text-blue-700">{labels.arrivalsToday}</span>
          <p className="mt-1 text-2xl font-bold">{counts.arrivals}</p>
        </button>
        <button type="button" onClick={() => setFilters((f) => ({ ...f, occupancy: f.occupancy === "departing" ? "" : "departing" }))} className={cn("rounded-2xl border p-3 text-left transition hover:shadow-soft", filters.occupancy === "departing" && "ring-2 ring-blue-500")}>
          <span className="text-xs font-semibold text-amber-700">{labels.departuresToday}</span>
          <p className="mt-1 text-2xl font-bold">{counts.departures}</p>
        </button>
      </div>

      <HousekeepingFilters
        state={filters}
        labels={labels}
        floors={floors}
        categories={categories}
        dirty={dirty}
        onChange={(next) => setFilters((f) => ({ ...f, ...next }))}
        onReset={() => setFilters(initialFilters)}
      />

      {groups.length === 0 ? <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">{labels.noMatch}</p> : null}

      <div className="space-y-6 pb-20">
        {groups.map((group) => (
          <section key={group.key}>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {group.title}
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{group.rooms.length}</span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {group.rooms.map((room) => (
                <HousekeepingRoomCard key={room.id} room={room} labels={labels} pending={pending} selected={selected.has(room.id)} onToggleSelect={toggleSelect} onSetStatus={setStatus} />
              ))}
            </div>
          </section>
        ))}
      </div>

      <HousekeepingBulkActions count={selected.size} labels={labels} pending={pending} onApply={applyBulk} onClear={() => setSelected(new Set())} />
    </div>
  );
}

type Group = { key: string; title: string; rooms: HkRoom[] };
function groupRooms(rooms: HkRoom[], groupBy: FilterState["groupBy"], labels: HkLabels): Group[] {
  if (groupBy === "status") {
    return housekeepingStatusOrder
      .map((status) => ({ key: status, title: labels.statuses[status], rooms: rooms.filter((room) => room.status === status) }))
      .filter((group) => group.rooms.length > 0);
  }
  if (groupBy === "floor") {
    const keys = Array.from(new Set(rooms.map((room) => room.floor ?? ""))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return keys.map((floor) => ({ key: floor || "none", title: floor ? `${labels.byFloor} ${floor}` : labels.byFloor, rooms: rooms.filter((room) => (room.floor ?? "") === floor) })).filter((group) => group.rooms.length > 0);
  }
  const keys = Array.from(new Set(rooms.map((room) => room.categoryId ?? "")));
  return keys
    .map((id) => {
      const sample = rooms.find((room) => (room.categoryId ?? "") === id);
      const title = sample?.categoryName ?? sample?.categoryCode ?? labels.byCategory;
      return { key: id || "none", title, rooms: rooms.filter((room) => (room.categoryId ?? "") === id) };
    })
    .filter((group) => group.rooms.length > 0)
    .sort((a, b) => a.title.localeCompare(b.title));
}
