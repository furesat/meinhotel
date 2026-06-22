"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { housekeepingStatuses } from "@/types/domain";
import { actionError, formString } from "@/server/actions/helpers";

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
  const { error } = await supabase
    .from("rooms")
    .update({ housekeeping_status: parsed.data.status })
    .in("id", parsed.data.room_ids)
    .eq("hotel_id", hotel.id);
  if (error) actionError(path, error.message);

  revalidateHousekeeping();
}
