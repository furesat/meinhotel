import { addDays } from "@/lib/calendar/date-range";
import { getHotelDay, normalizeHotelDateInput } from "@/lib/dates/hotel-day";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";

export type FrontOfficeRoom = {
  id: string;
  number: string;
  floor: string | null;
  housekeeping_status: HousekeepingStatus;
  room_categories: { id?: string; name: string; code: string | null; max_occupancy?: number | null; base_price_cents?: number | null } | null;
};

export type FrontOfficeGuest = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  date_of_birth?: string | null;
  nationality?: string | null;
  vip?: boolean | null;
  blacklist?: boolean | null;
  internal_warning?: string | null;
  document_number?: string | null;
  company_name?: string | null;
  notes?: string | null;
};

export type FrontOfficeReservation = {
  id: string;
  room_id: string | null;
  primary_guest_id: string;
  status: ReservationStatus;
  check_in: string;
  check_out: string;
  adults: number;
  children: number;
  notes: string | null;
  rooms: (Pick<FrontOfficeRoom, "id" | "number" | "housekeeping_status"> & { room_categories?: { code: string | null; name: string } | null }) | null;
  guests: FrontOfficeGuest | null;
  reservation_guests?: { guest_id: string; guests: FrontOfficeGuest | null }[];
};

export type ReservationFilter = "all" | "arrivals" | "departures" | "in_house" | "future" | "checked_out" | "cancelled" | "no_show";
export type ReservationSort = "arrival" | "departure" | "guest" | "room" | "status" | "created";

export function guestDisplayName(guest: Pick<FrontOfficeGuest, "first_name" | "last_name" | "email"> | null) {
  if (!guest) return "Unknown guest";
  return `${guest.first_name ? `${guest.first_name} ` : ""}${guest.last_name ?? ""}`.trim() || guest.email || "Unknown guest";
}

export function dateNights(checkIn: string, checkOut: string) {
  return Math.max(0, Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000));
}

export function overlapsStay(reservation: Pick<FrontOfficeReservation, "check_in" | "check_out">, start: string, end: string) {
  return reservation.check_in < end && reservation.check_out > start;
}

export function isBlockingReservation(status: ReservationStatus) {
  return status === "confirmed" || status === "checked_in";
}

export function isBlockingOn(reservation: Pick<FrontOfficeReservation, "check_in" | "check_out" | "status">, day: string) {
  return isBlockingReservation(reservation.status) && reservation.check_in <= day && reservation.check_out > day;
}

export function isInHouseOn(reservation: Pick<FrontOfficeReservation, "check_in" | "check_out" | "status">, day: string) {
  return reservation.status === "checked_in" && reservation.check_in <= day && reservation.check_out > day;
}

export function isOccupiedOn(reservation: Pick<FrontOfficeReservation, "check_in" | "check_out" | "status">, day: string) {
  return isBlockingOn(reservation, day);
}

export function isArrivalToday(reservation: Pick<FrontOfficeReservation, "check_in" | "status">, today: string) {
  return reservation.check_in === today && reservation.status === "confirmed";
}

export function isDepartureToday(reservation: Pick<FrontOfficeReservation, "check_out" | "status">, today: string) {
  return reservation.check_out === today && (reservation.status === "checked_in" || reservation.status === "confirmed");
}

export function filterReservations(reservations: FrontOfficeReservation[], filter: ReservationFilter, today: string) {
  return reservations.filter((reservation) => {
    if (filter === "arrivals") return isArrivalToday(reservation, today);
    if (filter === "departures") return isDepartureToday(reservation, today);
    if (filter === "in_house") return isInHouseOn(reservation, today);
    if (filter === "future") return reservation.check_in > today && reservation.status === "confirmed";
    if (filter === "checked_out") return reservation.status === "checked_out";
    if (filter === "cancelled") return reservation.status === "cancelled";
    if (filter === "no_show") return reservation.status === "no_show";
    return true;
  });
}

export function searchReservations(reservations: FrontOfficeReservation[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return reservations;
  return reservations.filter((reservation) => [
    reservation.id,
    reservation.rooms?.number,
    guestDisplayName(reservation.guests),
    reservation.guests?.email,
    reservation.guests?.phone,
    reservation.status,
  ].some((value) => (value ?? "").toLowerCase().includes(q)));
}

export function sortReservations(reservations: FrontOfficeReservation[], sort: ReservationSort) {
  return [...reservations].sort((a, b) => {
    if (sort === "departure") return a.check_out.localeCompare(b.check_out) || a.check_in.localeCompare(b.check_in);
    if (sort === "guest") return guestDisplayName(a.guests).localeCompare(guestDisplayName(b.guests));
    if (sort === "room") return (a.rooms?.number ?? "").localeCompare(b.rooms?.number ?? "", undefined, { numeric: true });
    if (sort === "status") return a.status.localeCompare(b.status) || a.check_in.localeCompare(b.check_in);
    return a.check_in.localeCompare(b.check_in) || (a.rooms?.number ?? "").localeCompare(b.rooms?.number ?? "", undefined, { numeric: true });
  });
}

export function nextDate(date: string) {
  return addDays(normalizeDateInput(date), 1);
}

export const normalizeDateInput = normalizeHotelDateInput;
export const hotelToday = getHotelDay;

export function calculateDashboard(rooms: FrontOfficeRoom[], reservations: FrontOfficeReservation[], today: string) {
  const tomorrow = addDays(today, 1);
  const arrivals = reservations.filter((reservation) => isArrivalToday(reservation, today));
  const departures = reservations.filter((reservation) => isDepartureToday(reservation, today));
  const inHouse = reservations.filter((reservation) => isInHouseOn(reservation, today));
  const occupiedTonight = reservations.filter((reservation) => isBlockingOn(reservation, today));
  const outOfOrderRooms = rooms.filter((room) => room.housekeeping_status === "out_of_order");
  const dirtyRooms = rooms.filter((room) => room.housekeeping_status === "dirty");
  const inspectedRooms = rooms.filter((room) => room.housekeeping_status === "inspected");
  const cleanRooms = rooms.filter((room) => room.housekeeping_status === "clean");
  const occupiedRoomIds = new Set(occupiedTonight.map((reservation) => reservation.room_id));
  const inHouseGuestCount = inHouse.reduce((sum, reservation) => sum + reservation.adults + reservation.children, 0);
  const blockedRoomIds = new Set([...occupiedRoomIds, ...outOfOrderRooms.map((room) => room.id)]);
  const availableRooms = rooms.filter((room) => !blockedRoomIds.has(room.id));
  const sellableRooms = rooms.length - outOfOrderRooms.length;
  const activeReservations = reservations.filter((reservation) => (reservation.status === "confirmed" || reservation.status === "checked_in") && reservation.check_out >= today);
  const futureArrivals = reservations.filter((reservation) => reservation.check_in >= tomorrow && reservation.status === "confirmed");
  return {
    arrivals,
    departures,
    inHouse,
    inHouseGuestCount,
    occupiedTonight,
    availableRooms,
    sellableRooms,
    dirtyRooms,
    outOfOrderRooms,
    cleanRooms,
    inspectedRooms,
    futureArrivals,
    occupancyPercent: sellableRooms > 0 ? Math.round((occupiedRoomIds.size / sellableRooms) * 100) : 0,
    statusCounts: activeReservations.reduce<Record<ReservationStatus, number>>((counts, reservation) => {
      counts[reservation.status] += 1;
      return counts;
    }, { inquiry: 0, confirmed: 0, checked_in: 0, checked_out: 0, cancelled: 0, no_show: 0 }),
  };
}
