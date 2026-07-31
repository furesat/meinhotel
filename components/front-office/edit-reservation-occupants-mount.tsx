"use client";

// Real wiring for the occupant edit panel. Kept apart from
// edit-reservation-occupants.tsx (which imports NO server action, so it stays
// mountable in a DOM harness with mocks): this thin client boundary injects the
// authoritative availability service, the atomic update action, the default
// reception guest adapters and the live pricing preview action. Rendered by the
// reservation-detail Guest tab.

import { EditReservationOccupants, type EditPricingContext } from "@/components/front-office/edit-reservation-occupants";
import { defaultGuestPickerAdapters } from "@/components/front-office/guest-picker-adapters";
import { loadAvailableRooms } from "@/server/actions/room-availability";
import { updateReservationOccupants } from "@/server/actions/reservation-occupants";
import { previewReservationPricing } from "@/server/actions/reservation-pricing-preview";
import { commitReservationPricing } from "@/server/actions/reservation-pricing-commit";
import type { GuestRequirements } from "@/lib/front-office/guest-requirements";
import type { EditOccupantsInitial } from "@/lib/front-office/edit-occupants-initial";

/** The reservation's commercial fields (from the loaded row) that drive the
 *  live preview; `previewAction` is injected here, not by the server page. */
export type EditPricingSeed = Omit<EditPricingContext, "previewAction" | "commit"> & {
  /** Snapshot version the operator is confirming against (0 = never priced). */
  snapshotVersion: number;
};

export function EditReservationOccupantsMount({
  hotelId,
  guestReq,
  initial,
  pricing,
}: {
  hotelId: string;
  guestReq: GuestRequirements;
  initial: EditOccupantsInitial;
  pricing?: EditPricingSeed | null;
}) {
  return (
    <EditReservationOccupants
      hotelId={hotelId}
      guestReq={guestReq}
      adapters={defaultGuestPickerAdapters}
      loadRooms={loadAvailableRooms}
      submitAction={updateReservationOccupants}
      initial={initial}
      pricing={
        pricing
          ? {
              ...pricing,
              previewAction: previewReservationPricing,
              commit: {
                action: commitReservationPricing,
                reservationId: initial.reservationId,
                expectedVersion: pricing.snapshotVersion,
                contractId: pricing.contractId,
              },
            }
          : undefined
      }
    />
  );
}
