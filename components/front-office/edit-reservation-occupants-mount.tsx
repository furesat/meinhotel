"use client";

// Real wiring for the occupant edit panel. Kept apart from
// edit-reservation-occupants.tsx (which imports NO server action, so it stays
// mountable in a DOM harness with mocks): this thin client boundary injects the
// authoritative availability service, the atomic update action and the default
// reception guest adapters. Rendered by the reservation-detail Guest tab.

import { EditReservationOccupants } from "@/components/front-office/edit-reservation-occupants";
import { defaultGuestPickerAdapters } from "@/components/front-office/guest-picker-adapters";
import { loadAvailableRooms } from "@/server/actions/room-availability";
import { updateReservationOccupants } from "@/server/actions/reservation-occupants";
import type { GuestRequirements } from "@/lib/front-office/guest-requirements";
import type { EditOccupantsInitial } from "@/lib/front-office/edit-occupants-initial";

export function EditReservationOccupantsMount({
  hotelId,
  guestReq,
  initial,
}: {
  hotelId: string;
  guestReq: GuestRequirements;
  initial: EditOccupantsInitial;
}) {
  return (
    <EditReservationOccupants
      hotelId={hotelId}
      guestReq={guestReq}
      adapters={defaultGuestPickerAdapters}
      loadRooms={loadAvailableRooms}
      submitAction={updateReservationOccupants}
      initial={initial}
    />
  );
}
