export type ReservationStayStatus =
  | "inquiry"
  | "confirmed"
  | "checked_in"
  | "checked_out"
  | "cancelled"
  | "no_show"
  | string;

export type RoomStayStatus =
  | "reserved"
  | "in_house"
  | "departed"
  | "cancelled"
  | "no_show";

export type StayGuestStatus =
  | "EXPECTED"
  | "IN_HOUSE"
  | "DEPARTED"
  | "REMOVED"
  | "NO_SHOW";

export function roomStayStatusForReservation(
  status: ReservationStayStatus,
): RoomStayStatus {
  if (status === "checked_in") return "in_house";
  if (status === "checked_out") return "departed";
  if (status === "cancelled") return "cancelled";
  if (status === "no_show") return "no_show";
  return "reserved";
}

export function stayGuestStatusForReservation(
  status: ReservationStayStatus,
): Exclude<StayGuestStatus, "REMOVED"> {
  if (status === "checked_in") return "IN_HOUSE";
  if (status === "checked_out") return "DEPARTED";
  if (status === "no_show") return "NO_SHOW";
  return "EXPECTED";
}

export function shouldHaveDefaultRoomStay(roomId: string | null | undefined) {
  return Boolean(roomId);
}
