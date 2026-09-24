/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Out-of-order / out-of-service periods (room_blocks). A block may not be laid
// over a stay that already holds the room — the desk must move the guest first,
// otherwise the block would silently break an existing booking.

import { revalidatePath } from "next/cache";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage, isAppError } from "@/lib/app-errors";
import { hotelToday } from "@/lib/front-office/metrics";
import { roomBlockStrings } from "@/lib/housekeeping/room-blocks-i18n";
import { validateRoomBlock } from "@/lib/housekeeping/room-blocks";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { actionError, actionNotice, formString, safeRedirectPath } from "@/server/actions/helpers";

const defaultPath = "/housekeeping";

function isMissingTable(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error) && (error!.code === "42P01" || error!.code === "PGRST205" || /room_blocks/.test(error!.message ?? ""));
}

async function context(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), defaultPath);
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(returnTo, "Create a hotel first.");
  try {
    await requireHotelPermission(hotel.id, "room.update_housekeeping");
  } catch (error) {
    if (isAppError(error)) actionError(returnTo, appErrorMessage(error.code));
    throw error;
  }
  const t = roomBlockStrings[await getAppLanguage()];
  return { returnTo, user, hotel, t, db: (await createClient()) as any };
}

export async function createRoomBlock(formData: FormData) {
  const { returnTo, user, hotel, t, db } = await context(formData);
  const input = {
    roomId: formString(formData, "block_room_id"),
    startDate: formString(formData, "start_date"),
    endDate: formString(formData, "end_date"),
    kind: formString(formData, "kind") || "out_of_order",
    reason: formString(formData, "reason"),
  };
  const invalid = validateRoomBlock(input, hotelToday(hotel.timezone));
  if (invalid) actionError(returnTo, t.errors[invalid]);

  // Stays that already hold the room in the window.
  const [stays, reservations, blocks] = await Promise.all([
    db
      .from("room_stays")
      .select("reservation_id")
      .eq("hotel_id", hotel.id)
      .eq("room_id", input.roomId)
      .in("status", ["reserved", "in_house"])
      .lt("check_in", input.endDate)
      .gt("check_out", input.startDate)
      .limit(1),
    db
      .from("reservations")
      .select("id")
      .eq("hotel_id", hotel.id)
      .eq("room_id", input.roomId)
      .in("status", ["confirmed", "checked_in"])
      .lt("check_in", input.endDate)
      .gt("check_out", input.startDate)
      .limit(1),
    db
      .from("room_blocks")
      .select("id")
      .eq("hotel_id", hotel.id)
      .eq("room_id", input.roomId)
      .is("released_at", null)
      .lt("start_date", input.endDate)
      .gt("end_date", input.startDate)
      .limit(1),
  ]);
  if (isMissingTable(blocks.error)) actionError(returnTo, t.errors.unavailable);
  if (stays.data?.length || reservations.data?.length) actionError(returnTo, t.errors.occupied);
  if (blocks.data?.length) actionError(returnTo, t.errors.overlap);

  const { error } = await db.from("room_blocks").insert({
    hotel_id: hotel.id,
    room_id: input.roomId,
    start_date: input.startDate,
    end_date: input.endDate,
    kind: input.kind,
    reason: input.reason.trim(),
    created_by: user.id,
  });
  if (error) actionError(returnTo, isMissingTable(error) ? t.errors.unavailable : t.errors.saveFailed);
  for (const p of ["/housekeeping", "/room-rack", "/reception", "/rooms/available", "/dashboard"]) revalidatePath(p);
  actionNotice(returnTo, t.created);
}

export async function releaseRoomBlock(formData: FormData) {
  const { returnTo, user, hotel, t, db } = await context(formData);
  const id = formString(formData, "id");
  const { error } = await db
    .from("room_blocks")
    .update({ released_at: new Date().toISOString(), released_by: user.id })
    .eq("hotel_id", hotel.id)
    .eq("id", id);
  if (error) actionError(returnTo, t.errors.saveFailed);
  for (const p of ["/housekeeping", "/room-rack", "/reception", "/rooms/available", "/dashboard"]) revalidatePath(p);
  actionNotice(returnTo, t.released);
}
