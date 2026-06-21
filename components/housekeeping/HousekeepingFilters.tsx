"use client";

import { Button } from "@/components/ui/button";
import { groupByOptions, housekeepingStatuses, occupancyFilters, type GroupBy, type HkLabels, type OccupancyFilter } from "@/lib/housekeeping/status";
import type { HousekeepingStatus } from "@/types/domain";

export type FilterState = {
  search: string;
  floor: string;
  category: string;
  status: "" | HousekeepingStatus;
  occupancy: "" | OccupancyFilter;
  groupBy: GroupBy;
};

const selectClass = "h-10 rounded-xl border border-neutral-800/80 bg-neutral-900/60 px-3 text-sm text-neutral-200 outline-none transition focus:border-[var(--pms-accent)]";

export function HousekeepingFilters({ state, labels, floors, categories, onChange, onReset, dirty }: {
  state: FilterState;
  labels: HkLabels;
  floors: string[];
  categories: { id: string; name: string }[];
  onChange: (next: Partial<FilterState>) => void;
  onReset: () => void;
  dirty: boolean;
}) {
  const occLabel: Record<OccupancyFilter, string> = {
    vacant: labels.occVacant,
    occupied: labels.occOccupied,
    arriving: labels.occArriving,
    departing: labels.occDeparting,
    out_of_order: labels.occOutOfOrder,
  };
  const groupLabel: Record<GroupBy, string> = { status: labels.byStatus, floor: labels.byFloor, category: labels.byCategory };
  return (
    <div className="sticky top-14 z-10 rounded-2xl border border-neutral-800/80 bg-neutral-900/60 p-3 shadow-sm backdrop-blur">
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-6">
        <input value={state.search} onChange={(e) => onChange({ search: e.target.value })} placeholder={labels.search} aria-label={labels.search} className="h-10 rounded-xl border border-neutral-800/80 bg-neutral-900/60 px-3 text-sm text-neutral-200 outline-none placeholder:text-neutral-500 xl:col-span-2" />
        <select value={state.floor} onChange={(e) => onChange({ floor: e.target.value })} aria-label={labels.allFloors} className={selectClass}>
          <option value="">{labels.allFloors}</option>
          {floors.map((floor) => <option key={floor} value={floor}>{labels.byFloor} {floor}</option>)}
        </select>
        <select value={state.category} onChange={(e) => onChange({ category: e.target.value })} aria-label={labels.allCategories} className={selectClass}>
          <option value="">{labels.allCategories}</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
        <select value={state.status} onChange={(e) => onChange({ status: e.target.value as FilterState["status"] })} aria-label={labels.allStatuses} className={selectClass}>
          <option value="">{labels.allStatuses}</option>
          {housekeepingStatuses.map((status) => <option key={status} value={status}>{labels.statuses[status]}</option>)}
        </select>
        <select value={state.occupancy} onChange={(e) => onChange({ occupancy: e.target.value as FilterState["occupancy"] })} aria-label={labels.anyOccupancy} className={selectClass}>
          <option value="">{labels.anyOccupancy}</option>
          {occupancyFilters.map((value) => <option key={value} value={value}>{occLabel[value]}</option>)}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-neutral-400">{labels.groupBy}:</span>
        {groupByOptions.map((option) => (
          <Button key={option} type="button" size="sm" variant={state.groupBy === option ? "default" : "secondary"} onClick={() => onChange({ groupBy: option })}>{groupLabel[option]}</Button>
        ))}
        {dirty ? <Button type="button" size="sm" variant="ghost" onClick={onReset} className="ml-auto">{labels.reset}</Button> : null}
      </div>
    </div>
  );
}
