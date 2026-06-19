export const reservationStatuses = [
  "inquiry",
  "confirmed",
  "checked_in",
  "checked_out",
  "cancelled",
  "no_show",
] as const;

export type ReservationStatus = (typeof reservationStatuses)[number];

export const housekeepingStatuses = [
  "clean",
  "dirty",
  "inspected",
  "out_of_order",
] as const;

export type HousekeepingStatus = (typeof housekeepingStatuses)[number];

export type HotelRole = "owner" | "staff";
