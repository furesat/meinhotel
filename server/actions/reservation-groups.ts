"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { actionError, describeDbError, formString, safeRedirectPath } from "@/server/actions/helpers";

const groupsPath = "/reservations/groups";
const uuid = z.string().uuid("Invalid record id.");
const groupSchema = z.object({ name: z.string().trim().min(1, "Group name is required."), notes: z.string().trim().optional().transform((v) => v || null) });
const assignmentSchema = z.object({ reservation_id: uuid, group_id: uuid.optional().or(z.literal("")).transform((v) => v || null) });

async function currentHotel(errorPath = groupsPath) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) actionError(errorPath, "Create a hotel first.");
  return hotel;
}

function revalidateGroups() {
  [groupsPath, "/reservations", "/reception", "/dashboard"].forEach((p) => revalidatePath(p));
}

export async function createReservationGroup(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), groupsPath);
  const hotel = await currentHotel(returnTo);
  const parsed = groupSchema.safeParse({ name: formString(formData, "name"), notes: formString(formData, "notes") });
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid group data.");
  const supabase = await createClient();
  const { error } = await supabase.from("reservation_groups").insert({ ...parsed.data, hotel_id: hotel.id });
  if (error) actionError(returnTo, describeDbError(error, "Could not create reservation group."));
  revalidateGroups();
  redirect(returnTo);
}

export async function assignReservationGroup(formData: FormData) {
  const returnTo = safeRedirectPath(formString(formData, "return_to"), groupsPath);
  const hotel = await currentHotel(returnTo);
  const parsed = assignmentSchema.safeParse({ reservation_id: formString(formData, "reservation_id"), group_id: formString(formData, "group_id") });
  if (!parsed.success) actionError(returnTo, parsed.error.issues[0]?.message ?? "Invalid group assignment.");
  const supabase = await createClient();
  if (parsed.data.group_id) {
    const { data: group, error: groupError } = await supabase.from("reservation_groups").select("id").eq("id", parsed.data.group_id).eq("hotel_id", hotel.id).maybeSingle();
    if (groupError) actionError(returnTo, groupError.message);
    if (!group) actionError(returnTo, "Reservation group not found.");
  }
  const reservationsTable = supabase.from("reservations" as never) as unknown as {
    update: (values: { group_id: string | null }) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => Promise<{ error: { message: string; code?: string } | null }>;
      };
    };
  };
  const { error } = await reservationsTable.update({ group_id: parsed.data.group_id }).eq("id", parsed.data.reservation_id).eq("hotel_id", hotel.id);
  if (error) actionError(returnTo, describeDbError(error, "Could not update reservation group assignment."));
  revalidateGroups();
  redirect(returnTo);
}
