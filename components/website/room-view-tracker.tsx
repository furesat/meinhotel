"use client";

// Fires the `room_view` funnel event once per room detail view. Kept as its own
// tiny client component so the room page itself stays a Server Component.

import { useEffect } from "react";
import { trackWebsiteEvent } from "@/lib/website/analytics";

export function RoomViewTracker({
  hotelId,
  locale,
  roomTypeId,
  roomName,
}: {
  hotelId: string;
  locale: string;
  roomTypeId: string;
  roomName: string;
}) {
  useEffect(() => {
    trackWebsiteEvent("room_view", { hotelId, locale, roomTypeId, roomName });
  }, [hotelId, locale, roomName, roomTypeId]);
  return null;
}
