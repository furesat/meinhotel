/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { appErrorMessage } from "@/lib/app-errors";
import { getAppLanguage } from "@/lib/i18n";
import { dayEndSettingsLocked } from "@/lib/night-audit/policy";
import { createClient } from "@/lib/supabase/server";
import { hotelDefinitionSchemas } from "@/lib/validations/hotel-definition";
import { setup03Schemas, SETUP03_GROUPS } from "@/lib/validations/hotel-definition-fields";
import type { Json } from "@/types/database";

const setup03Set = new Set(SETUP03_GROUPS);

// Setup 01/02 hand-written groups + Setup 03 catalog-built groups share one
// lookup and one save action.
const allSchemas: Record<string, z.ZodObject<z.ZodRawShape>> = {
  ...(hotelDefinitionSchemas as unknown as Record<string, z.ZodObject<z.ZodRawShape>>),
  ...setup03Schemas,
};

const path = "/settings";
// The hotel-profile group lives in its own settings section; every other group
// is an accordion panel inside "hotel-defaults".
function sectionFor(group: string) {
  if (group === "profile") return "hotel-profile";
  if (setup03Set.has(group)) return "hotel-defaults-2";
  return "hotel-defaults";
}
function ok(group: string) {
  return `${path}?section=${sectionFor(group)}&open=${group}&message=${encodeURIComponent("Saved.")}`;
}
function fail(group: string, message: string): never {
  redirect(`${path}?section=${sectionFor(group)}&open=${group}&error=${encodeURIComponent(message)}`);
}
function revalidate() {
  revalidatePath(path);
  revalidatePath("/dashboard");
  revalidatePath("/reservations");
}

function settingsObject(value: unknown): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Json | undefined>) : {};
}

// Deep-merge a parsed group into hotels.settings.hotelDefinition[group] while
// preserving every other settings key (posTheme, operational flags, other
// definition groups). Never overwrites unrelated data.
function mergeHotelDefinition(current: Record<string, Json | undefined>, group: string, data: Record<string, unknown>): Record<string, Json | undefined> {
  const existing = settingsObject(current.hotelDefinition);
  return {
    ...current,
    hotelDefinition: {
      ...existing,
      [group]: data as Json,
    },
  };
}

// One server action drives every hotel-definition group. The form carries a
// hidden `__group` field naming which schema to validate against, so new
// settings groups need only a schema entry and a form — no new action.
export async function saveHotelDefinitionGroupAction(formData: FormData) {
  await requireUser();
  const group = String(formData.get("__group") ?? "");
  const schema = Object.prototype.hasOwnProperty.call(allSchemas, group) ? allSchemas[group] : undefined;
  if (!schema) fail("profile", "Unknown settings group.");

  const membership = await getCurrentMembership();
  const hotel = membership?.hotel;
  if (!hotel) fail(group, "Create a hotel first.");
  if (!hasPermission(membership?.role, "view_profile.hotel_manage")) fail(group, appErrorMessage("role_not_allowed", await getAppLanguage()));
  if (group === "dayEnd" && dayEndSettingsLocked((hotel as any).settings, membership?.role))
    fail(group, "Gün sonu ayarları kilitli (\"Gün sonu seçenekleri değiştirilemez\"). Yalnızca otel sahibi değiştirebilir.");

  const shape = schema.shape;
  const raw: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) {
    const value = formData.get(key);
    // Absent (unchecked checkbox) → undefined so optional/checkbox rules apply.
    raw[key] = value === null ? undefined : value;
  }

  const parsed = (schema as any).safeParse(raw);
  if (!parsed.success) fail(group, parsed.error.issues[0]?.message ?? "Invalid settings.");

  const supabase = await createClient();
  const currentSettings = settingsObject((hotel as any).settings);
  const nextSettings = mergeHotelDefinition(currentSettings, group, parsed.data);
  const { error } = await supabase.from("hotels").update({ settings: nextSettings as Json }).eq("id", hotel.id);
  if (error) fail(group, error.message);

  revalidate();
  redirect(ok(group));
}
