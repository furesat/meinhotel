/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { housekeepingStatuses } from "@/types/domain";
import { actionError, formString } from "@/server/actions/helpers";
import { toSafeErrorMessage } from "@/lib/app-errors";

const path = "/housekeeping";

const schema = z.object({
  room_ids: z.array(z.string().uuid()).min(1, "Select at least one room."),
  status: z.enum(housekeepingStatuses),
});

function revalidateHousekeeping() {
  // Keep every front-office surface in sync with housekeeping changes.
  revalidatePath("/housekeeping");
  revalidatePath("/room-rack");
  revalidatePath("/rooms");
  revalidatePath("/reception");
  revalidatePath("/dashboard");
}

/**
 * Sets the housekeeping status for one or more rooms. Handles both single-room
 * quick actions and bulk selection (comma-separated `room_ids`). The hotel is
 * always derived from the authenticated session — the client hotel_id is never
 * trusted — and the write is additionally scoped by `hotel_id` on top of RLS.
 */
export async function setHousekeepingStatusAction(formData: FormData) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(path, "Create a hotel first.");

  const parsed = schema.safeParse({
    room_ids: formString(formData, "room_ids").split(",").map((value) => value.trim()).filter(Boolean),
    status: formString(formData, "status"),
  });
  if (!parsed.success) actionError(path, parsed.error.issues[0]?.message ?? "Invalid housekeeping update.");

  const supabase = await createClient();
  // Column-safe housekeeping RPC (direct rooms UPDATE is denied for housekeeping;
  // it could otherwise edit number/category/capacity).
  for (const roomId of parsed.data.room_ids) {
    const { error } = await (supabase as any).rpc("set_room_housekeeping_status", {
      p_hotel_id: hotel.id,
      p_room_id: roomId,
      p_status: parsed.data.status,
    });
    if (error) actionError(path, toSafeErrorMessage(new Error(error.message ?? "")));
  }

  revalidateHousekeeping();
}
