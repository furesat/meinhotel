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
export type RoomCategory = import("@/types/database").Database["public"]["Tables"]["room_categories"]["Row"];
export type Room = import("@/types/database").Database["public"]["Tables"]["rooms"]["Row"];
export type Guest = import("@/types/database").Database["public"]["Tables"]["guests"]["Row"];
export type Reservation = import("@/types/database").Database["public"]["Tables"]["reservations"]["Row"];
export type ReservationGuest = import("@/types/database").Database["public"]["Tables"]["reservation_guests"]["Row"];
