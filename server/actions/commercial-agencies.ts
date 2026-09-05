/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { createClient } from "@/lib/supabase/server";

const optionalUuid = z.union([z.string().uuid(), z.literal("")]).optional().transform((v) => v || null);

export async function saveCommercialAgencyAction(formData: FormData) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) throw new Error("No hotel selected.");
  await requireHotelPermission(hotel.id, "agency.manage");
  const supabase: any = await createClient();

  const parsed = z.object({
    id: optionalUuid,
    code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(180),
    type: z.enum(["agency", "company", "tour_operator", "ota"]),
    contact_person: z.string().trim().max(180).optional().default(""),
    email: z.union([z.string().trim().email(), z.literal("")]).optional().default(""),
    phone: z.string().trim().max(80).optional().default(""),
    commission_percent: z.union([z.literal(""), z.coerce.number().min(0).max(100)]).optional(),
    notes: z.string().trim().max(4000).optional().default(""),
  }).parse(Object.fromEntries(formData));

  const values = {
    hotel_id: hotel.id,
    code: parsed.code.toUpperCase(),
    name: parsed.name,
    type: parsed.type,
    contact_person: parsed.contact_person || null,
    email: parsed.email || null,
    phone: parsed.phone || null,
    commission_percent: parsed.commission_percent === "" || parsed.commission_percent === undefined ? null : Number(parsed.commission_percent),
    notes: parsed.notes || null,
    is_active: formData.has("is_active"),
  };

  if (parsed.id) {
    const { error } = await supabase.from("agencies").update(values).eq("hotel_id", hotel.id).eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("agencies").insert(values);
    if (error) throw new Error(error.message);
  }

  revalidatePath("/dashboard/rates/commercial");
  revalidatePath("/settings");
  revalidatePath("/reservations");
}
