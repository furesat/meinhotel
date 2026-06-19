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

export type CalendarRoom = Pick<Room, "id" | "number" | "floor" | "housekeeping_status" | "category_id"> & {
  room_categories: Pick<RoomCategory, "name" | "code"> | null;
};

export type CalendarReservation = Pick<
  Reservation,
  "id" | "room_id" | "primary_guest_id" | "status" | "check_in" | "check_out" | "adults" | "children"
> & {
  guests: Pick<Guest, "first_name" | "last_name" | "email"> | null;
};
