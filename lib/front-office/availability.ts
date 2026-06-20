import { addDays } from "@/lib/calendar/date-range";
import type { HousekeepingStatus } from "@/types/domain";

export type AvailableRoomEntry = {
  id: string;
  number: string;
  floor: string | null;
  housekeeping_status: HousekeepingStatus;
  category_id: string | null;
  category_name: string | null;
  category_code: string | null;
  availability: "available" | "occupied" | "arriving" | "departing" | "out_of_order";
  blocking_reservation_id: string | null;
};

type RoomRow = {
  id: string;
  number: string;
  floor: string | null;
  housekeeping_status: HousekeepingStatus;
  category_id: string | null;
  room_categories: { name: string; code: string | null } | null;
};

type ReservationRow = {
  id: string;
  room_id: string | null;
  status: string;
  check_in: string;
  check_out: string;
};

export function buildAvailableRooms(
  rooms: RoomRow[],
  reservations: ReservationRow[],
  from: string,
  to: string,
  today: string,
): AvailableRoomEntry[] {
  const blocking = reservations.filter(
    (r) =>
      (r.status === "confirmed" || r.status === "checked_in") &&
      r.check_in < to &&
      r.check_out > from,
  );

  return rooms.map((room) => {
    if (room.housekeeping_status === "out_of_order") {
      return {
        id: room.id,
        number: room.number,
        floor: room.floor,
        housekeeping_status: room.housekeeping_status,
        category_id: room.category_id,
        category_name: room.room_categories?.name ?? null,
        category_code: room.room_categories?.code ?? null,
        availability: "out_of_order",
        blocking_reservation_id: null,
      };
    }

    const occupying = blocking.find((r) => r.room_id === room.id);
    if (occupying) {
      let availability: AvailableRoomEntry["availability"] = "occupied";
      if (occupying.check_in === today) availability = "arriving";
      else if (occupying.check_out === today) availability = "departing";
      return {
        id: room.id,
        number: room.number,
        floor: room.floor,
        housekeeping_status: room.housekeeping_status,
        category_id: room.category_id,
        category_name: room.room_categories?.name ?? null,
        category_code: room.room_categories?.code ?? null,
        availability,
        blocking_reservation_id: occupying.id,
      };
    }

    return {
      id: room.id,
      number: room.number,
      floor: room.floor,
      housekeeping_status: room.housekeeping_status,
      category_id: room.category_id,
      category_name: room.room_categories?.name ?? null,
      category_code: room.room_categories?.code ?? null,
      availability: "available",
      blocking_reservation_id: null,
    };
  });
}

export type CategoryAvailabilityDay = {
  date: string;
  total: number;
  available: number;
  occupied: number;
};

export type CategoryAvailabilityRow = {
  category_id: string;
  category_name: string;
  category_code: string | null;
  days: CategoryAvailabilityDay[];
};

export function buildTypeAvailabilityMatrix(
  rooms: { id: string; category_id: string | null; housekeeping_status: HousekeepingStatus }[],
  categories: { id: string; name: string; code: string | null }[],
  reservations: { room_id: string | null; status: string; check_in: string; check_out: string }[],
  startDate: string,
  days = 7,
): CategoryAvailabilityRow[] {
  const dates = Array.from({ length: days }, (_, i) => addDays(startDate, i));
  const sellableRooms = rooms.filter((r) => r.housekeeping_status !== "out_of_order");

  return categories.map((category) => {
    const categoryRooms = sellableRooms.filter((r) => r.category_id === category.id);
    const total = categoryRooms.length;

    const dayStats: CategoryAvailabilityDay[] = dates.map((date) => {
      const nextDay = addDays(date, 1);
      const blocking = reservations.filter(
        (r) =>
          r.room_id !== null &&
          (r.status === "confirmed" || r.status === "checked_in") &&
          r.check_in < nextDay &&
          r.check_out > date &&
          categoryRooms.some((room) => room.id === r.room_id),
      );
      const occupied = blocking.length;
      return { date, total, available: Math.max(0, total - occupied), occupied };
    });

    return {
      category_id: category.id,
      category_name: category.name,
      category_code: category.code,
      days: dayStats,
    };
  });
}
