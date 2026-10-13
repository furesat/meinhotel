import type { HousekeepingStatus } from "@/types/domain";

// Lean, serializable shapes for the client housekeeping board.
export type HkRoomInput = {
  id: string;
  number: string;
  floor: string | null;
  housekeeping_status: HousekeepingStatus;
  room_categories: { id: string | null; name: string | null; code: string | null } | null;
};

export type HkReservationInput = {
  room_id: string;
  status: string;
  check_in: string;
  check_out: string;
  guests: { first_name: string | null; last_name: string | null } | null;
};

export type RoomState = {
  occupied: boolean;
  currentGuest: string | null;
  currentStay: string | null;
  arrivalToday: boolean;
  departureToday: boolean;
  nextArrival: string | null;
};

export type HkRoom = {
  id: string;
  number: string;
  floor: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryCode: string | null;
  status: HousekeepingStatus;
  state: RoomState;
};

function guestName(guest: HkReservationInput["guests"]): string | null {
  if (!guest) return null;
  const name = `${guest.first_name ? `${guest.first_name} ` : ""}${guest.last_name ?? ""}`.trim();
  return name || null;
}

/**
 * Derives the per-room operational state from this hotel's confirmed/checked-in
 * reservations. All date logic uses the supplied hotel-local `today` and the
 * half-open `[check_in, check_out)` interval convention.
 */
export function buildHkRooms(rooms: HkRoomInput[], reservations: HkReservationInput[], today: string): HkRoom[] {
  const byRoom = new Map<string, HkReservationInput[]>();
  for (const reservation of reservations) {
    byRoom.set(reservation.room_id, [...(byRoom.get(reservation.room_id) ?? []), reservation]);
  }

  return rooms.map((room) => {
    const roomReservations = byRoom.get(room.id) ?? [];
    // A guest still checked in after their departure date is still in the room
    // and due out: occupied, with the departure clean pending.
    const inHouse = roomReservations.find((r) => r.status === "checked_in" && r.check_in <= today && r.check_out > today)
      ?? roomReservations.find((r) => r.status === "checked_in" && r.check_out < today);
    const arrival = roomReservations.find((r) => r.status === "confirmed" && r.check_in === today);
    const departure = roomReservations.find((r) => (r.status === "checked_in" || r.status === "confirmed") && r.check_out === today)
      ?? roomReservations.find((r) => r.status === "checked_in" && r.check_out < today);
    const nextArrival = roomReservations
      .filter((r) => r.status === "confirmed" && r.check_in > today)
      .map((r) => r.check_in)
      .sort()[0] ?? null;

    return {
      id: room.id,
      number: room.number,
      floor: room.floor,
      categoryId: room.room_categories?.id ?? null,
      categoryName: room.room_categories?.name ?? null,
      categoryCode: room.room_categories?.code ?? null,
      status: room.housekeeping_status,
      state: {
        occupied: Boolean(inHouse),
        currentGuest: guestName(inHouse?.guests ?? arrival?.guests ?? departure?.guests ?? null),
        currentStay: inHouse ? `${inHouse.check_in}–${inHouse.check_out}` : null,
        arrivalToday: Boolean(arrival),
        departureToday: Boolean(departure),
        nextArrival,
      },
    };
  });
}
