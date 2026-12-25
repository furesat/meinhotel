/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { AppError } from "@/lib/app-errors";
import { buildStartingRates, parsePriceCents, type StartingPrice } from "@/lib/rates/starting-calendar";
import { hotelToday } from "@/lib/front-office/metrics";
import type { RateNoticeCode, RateErrorCode } from "@/lib/rates/management-i18n";

async function hotelId() { const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) throw new Error("No hotel selected."); return hotel.id; }

// Every rate-administration write is management-grade. The server re-checks the
// role from the session (never trusts a hidden UI button) and RLS enforces the
// same owner/manager gate at the database.
async function requireRatesManage() { const id = await hotelId(); await requireHotelPermission(id, "rates.manage"); return id; }

// The rate screens are plain forms: every outcome comes back as a notice on
// the same page, never as an error screen with an English database message.
class RateInputError extends Error {
  constructor(readonly code: RateErrorCode) { super(code); }
}

async function finish(path: string, work: () => Promise<RateNoticeCode>): Promise<never> {
  let query: string;
  try {
    query = `message=${await work()}`;
  } catch (error) {
    unstable_rethrow(error);
    const code: RateErrorCode =
      error instanceof RateInputError ? error.code
        : error instanceof z.ZodError ? "invalid"
        : error instanceof AppError ? "notAllowed"
        : "failed";
    if (code === "failed") console.error("rates:write-failed", { path, message: error instanceof Error ? error.message : String(error) });
    query = `error=${code}`;
  }
  redirect(`${path}?${query}`);
}

const uuid = z.string().uuid();
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const euroToCents = z
  .union([z.literal(""), z.coerce.number().min(0)])
  .optional()
  .transform((v) => (v === "" || v === undefined ? 0 : Math.round((v as number) * 100)));

export async function createRatePlan(formData: FormData) {
  await finish("/dashboard/rates/rate-plans", async () => {
    const supabase = await createClient();
    const hid = await requireRatesManage();
    const v = z.object({
      name: z.string().trim().min(1),
      code: z.string().trim().min(1),
      meal_plan: z.string().default("RO"),
      pricing_model: z.string().default("PER_ROOM"),
      is_refundable: z.coerce.boolean().default(false),
      board_type_id: optionalUuid,
      rate_type_id: optionalUuid,
      agency_id: optionalUuid,
      adult_meal: euroToCents,
      child_meal: euroToCents,
    }).parse(Object.fromEntries(formData));
    const { adult_meal, child_meal, ...rest } = v;
    let { error } = await (supabase.from("rate_plans" as never) as any)
      .insert({ ...rest, adult_meal_cents: adult_meal, child_meal_cents: child_meal, hotel_id: hid });
    if (error && /(?:board_type_id|rate_type_id|agency_id|adult_meal_cents|child_meal_cents)/.test(error.message) && /(?:does not exist|schema cache|could not find)/i.test(error.message)) {
      // bridge migration not applied yet — create the plan without the new fields
      ({ error } = await (supabase.from("rate_plans" as never) as any).insert({
        name: rest.name, code: rest.code, meal_plan: rest.meal_plan, pricing_model: rest.pricing_model, is_refundable: rest.is_refundable, hotel_id: hid,
      }));
    }
    if (error?.code === "23505") throw new RateInputError("duplicateCode");
    if (error) throw new Error(error.message);
    revalidatePath("/dashboard/rates");
    return "saved";
  });
}

/** Update a rate plan's definition links + board supplements (Settings → Fiyatlandırma). */
export async function updateRatePlan(formData: FormData) {
  await finish("/dashboard/rates/rate-plans", async () => {
    const supabase = await createClient();
    const hid = await requireRatesManage();
    const v = z.object({
      id: uuid,
      meal_plan: z.string().min(1),
      is_refundable: z.coerce.boolean().default(false),
      active: z.coerce.boolean().default(false),
      board_type_id: optionalUuid,
      rate_type_id: optionalUuid,
      agency_id: optionalUuid,
      adult_meal: euroToCents,
      child_meal: euroToCents,
    }).parse(Object.fromEntries(formData));
    const { id, adult_meal, child_meal, ...rest } = v;
    const { error } = await (supabase.from("rate_plans" as never) as any)
      .update({ ...rest, adult_meal_cents: adult_meal, child_meal_cents: child_meal })
      .eq("id", id)
      .eq("hotel_id", hid);
    if (error) throw new Error(error.message);
    revalidatePath("/dashboard/rates/rate-plans");
    return "saved";
  });
}

type Category = { id: string; name: string; code: string | null; max_occupancy: number | null; base_price_cents: number | null; room_type_id: string | null };

/**
 * Make sure every room category has a rate-engine room type (created from the
 * category's name/code/occupancy) and is linked to it, so daily rates and
 * Google-style availability can be produced per category.
 */
async function linkRoomTypes(db: any, hid: string): Promise<(Category & { room_type_id: string })[]> {
  const { data, error } = await db
    .from("room_categories")
    .select("id, name, code, max_occupancy, base_price_cents, room_type_id")
    .eq("hotel_id", hid)
    .order("name");
  if (error) throw new Error(error.message);
  const linked: (Category & { room_type_id: string })[] = [];
  for (const cat of (data ?? []) as Category[]) {
    let roomTypeId = cat.room_type_id;
    if (!roomTypeId) {
      // Reuse an existing room type with the same code (e.g. from an earlier sync).
      if (cat.code) {
        const { data: existing } = await db.from("room_types").select("id").eq("hotel_id", hid).eq("code", cat.code).maybeSingle();
        roomTypeId = existing?.id ?? null;
      }
      if (!roomTypeId) {
        const occupancy = Math.max(1, Number(cat.max_occupancy ?? 2));
        const { data: created, error: insertError } = await db
          .from("room_types")
          .insert({
            hotel_id: hid,
            name: cat.name,
            code: cat.code || null,
            standard_occupancy: Math.min(2, occupancy),
            max_adults: occupancy,
            max_children: Math.max(0, occupancy - 1),
            max_total: occupancy,
            max_infants: 1,
          })
          .select("id")
          .single();
        if (insertError) throw new Error(insertError.message);
        roomTypeId = created.id as string;
      }
      const { error: linkError } = await db.from("room_categories").update({ room_type_id: roomTypeId }).eq("id", cat.id).eq("hotel_id", hid);
      if (linkError) throw new Error(linkError.message);
    }
    linked.push({ ...cat, room_type_id: roomTypeId as string });
  }
  return linked;
}

export async function syncRoomTypesFromCategories() {
  await finish("/dashboard/rates/rate-plans", async () => {
    const supabase = await createClient();
    const hid = await requireRatesManage();
    await linkRoomTypes(supabase, hid);
    revalidatePath("/dashboard/rates");
    revalidatePath("/dashboard/rates/calendar");
    return "saved";
  });
}

/**
 * First prices of a new hotel: one nightly price per room category for a year.
 * Never overwrites a price that is already in the calendar.
 */
export async function createStartingRates(formData: FormData) {
  await finish("/dashboard/rates/calendar", async () => {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) throw new RateInputError("failed");
    const hid = await requireRatesManage();
    const db = (await createClient()) as any;
    const plan = uuid.parse(formData.get("rate_plan_id"));
    const { data: ownPlan } = await db.from("rate_plans").select("id").eq("id", plan).eq("hotel_id", hid).maybeSingle();
    if (!ownPlan) throw new RateInputError("invalid");

    const prices: StartingPrice[] = [];
    for (const category of await linkRoomTypes(db, hid)) {
      const priceCents = parsePriceCents(formData.get(`price_${category.id}`));
      if (priceCents === null) continue; // left empty: this category gets no price yet
      prices.push({ roomTypeId: category.room_type_id, priceCents });
      if (category.base_price_cents === null) {
        await db.from("room_categories").update({ base_price_cents: priceCents }).eq("id", category.id).eq("hotel_id", hid);
      }
    }
    const rows = buildStartingRates({ prices, ratePlanId: plan, startDate: hotelToday(hotel.timezone), currency: hotel.currency });
    if (!rows.length) throw new RateInputError("noPrice");
    for (let i = 0; i < rows.length; i += 2000) {
      const { error } = await db
        .from("rate_calendar")
        .upsert(rows.slice(i, i + 2000).map((row) => ({ ...row, hotel_id: hid })), {
          onConflict: "hotel_id,room_type_id,rate_plan_id,date,priority",
          ignoreDuplicates: true,
        });
      if (error) throw new Error(error.message);
    }
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/rates/calendar");
    return "pricesCreated";
  });
}

export async function createAgeBand(formData: FormData) {
  await finish("/dashboard/rates/age-policy", async () => {
    const supabase = await createClient();
    const hid = await requireRatesManage();
    const v = z.object({
      name: z.string().trim().min(1),
      min_age: z.coerce.number().int().min(0),
      max_age: z.coerce.number().int().min(0),
      guest_type: z.enum(["infant", "child", "teen", "adult"]),
      counts_as_occupant: z.coerce.boolean().default(false),
      counts_as_adult: z.coerce.boolean().default(false),
    }).parse(Object.fromEntries(formData));
    if (v.max_age < v.min_age) throw new RateInputError("invalid");
    const { data } = await (supabase.from("age_bands" as never) as any).select("id,min_age,max_age").eq("hotel_id", hid);
    if ((data ?? []).some((b: any) => v.min_age <= b.max_age && v.max_age >= b.min_age)) throw new RateInputError("ageOverlap");
    const { error } = await (supabase.from("age_bands" as never) as any).insert({ ...v, hotel_id: hid });
    if (error) throw new Error(error.message);
    revalidatePath("/dashboard/rates/age-policy");
    return "saved";
  });
}

export async function createChildPricingRule(formData: FormData) {
  await finish("/dashboard/rates/child-pricing", async () => {
    const supabase = await createClient();
    const hid = await requireRatesManage();
    const v = z.object({
      rate_plan_id: uuid,
      room_type_id: z.string().optional(),
      age_band_id: uuid,
      pricing_type: z.string(),
      value_cents: z.coerce.number().int().default(0),
      percentage: z.coerce.number().default(0),
      free_child_limit: z.coerce.number().int().default(0),
    }).parse(Object.fromEntries(formData));
    const { error } = await (supabase.from("child_pricing_rules" as never) as any).insert({ ...v, room_type_id: v.room_type_id || null, hotel_id: hid });
    if (error) throw new Error(error.message);
    revalidatePath("/dashboard/rates/child-pricing");
    return "saved";
  });
}

const optionalNights = z.union([z.literal(""), z.coerce.number().int().min(0)]).optional();

export async function upsertRateCalendarRange(formData: FormData) {
  await finish("/dashboard/rates/calendar", async () => {
    const supabase = await createClient();
    const hid = await requireRatesManage();
    const hotel = await getCurrentHotel();
    const v = z.object({
      room_type_id: uuid,
      rate_plan_id: uuid,
      start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      base_price: z.coerce.number().min(0),
      currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional().or(z.literal("")),
      min_stay: optionalNights,
      max_stay: optionalNights,
      closed_to_arrival: z.coerce.boolean().default(false),
      closed_to_departure: z.coerce.boolean().default(false),
      stop_sell: z.coerce.boolean().default(false),
    }).parse(Object.fromEntries(formData));
    if (v.end < v.start) throw new RateInputError("dateOrder");
    const rows = [];
    for (let d = new Date(`${v.start}T00:00Z`), end = new Date(`${v.end}T00:00Z`); d <= end; d = new Date(d.getTime() + 86400000)) {
      if (rows.length >= 750) throw new RateInputError("rangeTooLong");
      rows.push({
        hotel_id: hid,
        room_type_id: v.room_type_id,
        rate_plan_id: v.rate_plan_id,
        date: d.toISOString().slice(0, 10),
        base_price_cents: Math.round(v.base_price * 100),
        currency: v.currency || hotel?.currency || "EUR",
        min_stay: v.min_stay || null,
        max_stay: v.max_stay || null,
        closed_to_arrival: v.closed_to_arrival,
        closed_to_departure: v.closed_to_departure,
        stop_sell: v.stop_sell,
        priority: 10,
      });
    }
    const { error } = await (supabase.from("rate_calendar" as never) as any).upsert(rows, { onConflict: "hotel_id,room_type_id,rate_plan_id,date,priority" });
    if (error) throw new Error(error.message);
    revalidatePath("/dashboard/rates/calendar");
    return "saved";
  });
}
