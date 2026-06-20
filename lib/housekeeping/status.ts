import { housekeepingStatuses, type HousekeepingStatus } from "@/types/domain";

export { housekeepingStatuses };
export type { HousekeepingStatus };

// Board section order: the work queue first (dirty), then ready states, blocked last.
export const housekeepingStatusOrder: HousekeepingStatus[] = ["dirty", "clean", "inspected", "out_of_order"];

export function isHousekeepingStatus(value: string): value is HousekeepingStatus {
  return (housekeepingStatuses as readonly string[]).includes(value);
}

export const occupancyFilters = ["vacant", "occupied", "arriving", "departing", "out_of_order"] as const;
export type OccupancyFilter = (typeof occupancyFilters)[number];

export const groupByOptions = ["status", "floor", "category"] as const;
export type GroupBy = (typeof groupByOptions)[number];

// Plain (serializable) label bag passed from the server page into the client board.
export type HkLabels = {
  statuses: Record<HousekeepingStatus, string>;
  set: string;
  search: string;
  groupBy: string;
  byStatus: string;
  byFloor: string;
  byCategory: string;
  allFloors: string;
  allCategories: string;
  allStatuses: string;
  anyOccupancy: string;
  occVacant: string;
  occOccupied: string;
  occArriving: string;
  occDeparting: string;
  occOutOfOrder: string;
  arrivalsToday: string;
  departuresToday: string;
  arrivalToday: string;
  departureToday: string;
  nextArrival: string;
  currentGuest: string;
  noInHouseGuest: string;
  outOfOrderWarning: string;
  selected: string;
  clearSelection: string;
  bulkConfirmOOO: string;
  noMatch: string;
  reset: string;
};

