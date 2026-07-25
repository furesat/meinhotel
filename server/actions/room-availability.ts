"use server";

// The safe, typed room-availability action for interactive selectors. Delegates
// to the authoritative hotel-scoped service — the browser sends only the stay
// parameters, never hotel inventory. Used for reactive selectors and for the
// save-time race recovery (reload the real list after a room_unavailable
// conflict).

import { loadHotelAvailability, type AvailabilityInput, type AvailabilityResult } from "@/server/room-availability/service";

export type { AvailabilityResult };

export async function loadAvailableRooms(input: AvailabilityInput): Promise<AvailabilityResult> {
  return loadHotelAvailability(input);
}
