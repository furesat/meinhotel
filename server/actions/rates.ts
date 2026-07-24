/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { requireHotelPermission } from "@/lib/auth/require-permission";

async function hotelId() { const user = await requireUser(); const hotel = await getCurrentHotel(user.id); if (!hotel) throw new Error("No hotel selected."); return hotel.id; }

// Every rate-administration write is management-grade. The server re-checks the
// role from the session (never trusts a hidden UI button) and RLS enforces the
// same owner/manager gate at the database.
async function requireRatesManage() { const id = await hotelId(); await requireHotelPermission(id, "rates.manage"); return id; }
const uuid = z.string().uuid();
const optionalUuid = z.string().uuid().optional().or(z.literal("")).transform((v) => v || null);
const euroToCents = z
  .union([z.literal(""), z.coerce.number().min(0)])
  .optional()
  .transform((v) => (v === "" || v === undefined ? 0 : Math.round((v as number) * 100)));

export async function createRatePlan(formData: FormData) { const supabase = await createClient(); const hid = await requireRatesManage(); const v = z.object({ name:z.string().min(1), code:z.string().min(1), meal_plan:z.string().default('RO'), pricing_model:z.string().default('PER_ROOM'), is_refundable:z.coerce.boolean().default(false), board_type_id: optionalUuid, rate_type_id: optionalUuid, agency_id: optionalUuid, adult_meal: euroToCents, child_meal: euroToCents }).parse(Object.fromEntries(formData)); const { adult_meal, child_meal, ...rest } = v; let { error } = await (supabase.from('rate_plans' as never) as any).insert({ ...rest, adult_meal_cents: adult_meal, child_meal_cents: child_meal, hotel_id: hid }); if (error && /(?:board_type_id|rate_type_id|agency_id|adult_meal_cents|child_meal_cents)/.test(error.message) && /(?:does not exist|schema cache|could not find)/i.test(error.message)) { // bridge migration not applied yet — create the plan without the new fields
    ({ error } = await (supabase.from('rate_plans' as never) as any).insert({ name: rest.name, code: rest.code, meal_plan: rest.meal_plan, pricing_model: rest.pricing_model, is_refundable: rest.is_refundable, hotel_id: hid }));
  } if (error) throw new Error(error.message); revalidatePath('/dashboard/rates'); }

/** Update a rate plan's definition links + board supplements (Settings → Fiyatlandırma). */
export async function updateRatePlan(formData: FormData) {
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
  const { error } = await (supabase.from('rate_plans' as never) as any)
    .update({ ...rest, adult_meal_cents: adult_meal, child_meal_cents: child_meal })
    .eq('id', id)
    .eq('hotel_id', hid);
  if (error) throw new Error(error.message);
  revalidatePath('/dashboard/rates/rate-plans');
}

/**
 * One-click bridge: make sure every room category has a rate-engine room type
 * (created from the category's name/code/occupancy) and is linked to it, so
 * daily rates and Google-style availability can be produced per category.
 */
export async function syncRoomTypesFromCategories() {
  const supabase = await createClient();
  const hid = await requireRatesManage();
  const db = supabase as any;
  const { data: categories, error } = await db
    .from('room_categories')
    .select('id, name, code, max_occupancy, room_type_id')
    .eq('hotel_id', hid);
  if (error) throw new Error(error.message);
  for (const cat of (categories ?? []) as { id: string; name: string; code: string | null; max_occupancy: number | null; room_type_id: string | null }[]) {
    if (cat.room_type_id) continue;
    // Reuse an existing room type with the same code (e.g. from an earlier sync).
    let roomTypeId: string | null = null;
    if (cat.code) {
      const { data: existing } = await db.from('room_types').select('id').eq('hotel_id', hid).eq('code', cat.code).maybeSingle();
      roomTypeId = existing?.id ?? null;
    }
    if (!roomTypeId) {
      const occupancy = Math.max(1, Number(cat.max_occupancy ?? 2));
      const { data: created, error: insertError } = await db
        .from('room_types')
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
        .select('id')
        .single();
      if (insertError) throw new Error(insertError.message);
      roomTypeId = created.id as string;
    }
    const { error: linkError } = await db.from('room_categories').update({ room_type_id: roomTypeId }).eq('id', cat.id).eq('hotel_id', hid);
    if (linkError) throw new Error(linkError.message);
  }
  revalidatePath('/dashboard/rates');
  revalidatePath('/dashboard/rates/calendar');
}
export async function createAgeBand(formData: FormData) { const supabase = await createClient(); const hid = await requireRatesManage(); const v = z.object({ name:z.string().min(1), min_age:z.coerce.number().int().min(0), max_age:z.coerce.number().int().min(0), guest_type:z.enum(['infant','child','teen','adult']), counts_as_occupant:z.coerce.boolean().default(false), counts_as_adult:z.coerce.boolean().default(false)}).parse(Object.fromEntries(formData)); const { data } = await (supabase.from('age_bands' as never) as any).select('id,min_age,max_age').eq('hotel_id', hid); if ((data ?? []).some((b:any)=> v.min_age <= b.max_age && v.max_age >= b.min_age)) throw new Error('Age bands cannot overlap.'); const { error } = await (supabase.from('age_bands' as never) as any).insert({ ...v, hotel_id: hid }); if (error) throw new Error(error.message); revalidatePath('/dashboard/rates/age-policy'); }
export async function createChildPricingRule(formData: FormData) { const supabase = await createClient(); const hid = await requireRatesManage(); const v = z.object({ rate_plan_id:uuid, room_type_id:z.string().optional(), age_band_id:uuid, pricing_type:z.string(), value_cents:z.coerce.number().int().default(0), percentage:z.coerce.number().default(0), free_child_limit:z.coerce.number().int().default(0)}).parse(Object.fromEntries(formData)); const { error } = await (supabase.from('child_pricing_rules' as never) as any).insert({ ...v, room_type_id: v.room_type_id || null, hotel_id: hid }); if (error) throw new Error(error.message); revalidatePath('/dashboard/rates/child-pricing'); }
export async function upsertRateCalendarRange(formData: FormData) { const supabase = await createClient(); const hid = await requireRatesManage(); const v = z.object({ room_type_id:uuid, rate_plan_id:uuid, start:z.string(), end:z.string(), base_price:z.coerce.number().min(0), currency:z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional().or(z.literal("")), min_stay:z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(), max_stay:z.union([z.literal(""), z.coerce.number().int().min(0)]).optional(), closed_to_arrival:z.coerce.boolean().default(false), closed_to_departure:z.coerce.boolean().default(false), stop_sell:z.coerce.boolean().default(false)}).parse(Object.fromEntries(formData)); if (v.end < v.start) throw new Error('End date must not be before start date.'); const minStay = v.min_stay === "" || v.min_stay === undefined ? null : v.min_stay || null; const maxStay = v.max_stay === "" || v.max_stay === undefined ? null : v.max_stay || null; const rows=[]; for(let d=new Date(v.start+'T00:00Z'), end=new Date(v.end+'T00:00Z'); d<=end; d=new Date(d.getTime()+86400000)) rows.push({ hotel_id:hid, room_type_id:v.room_type_id, rate_plan_id:v.rate_plan_id, date:d.toISOString().slice(0,10), base_price_cents:Math.round(v.base_price*100), ...(v.currency ? { currency: v.currency } : {}), min_stay:minStay, max_stay:maxStay, closed_to_arrival:v.closed_to_arrival, closed_to_departure:v.closed_to_departure, stop_sell:v.stop_sell, priority:10 }); if (rows.length > 750) throw new Error('Date range too large — enter at most ~2 years at a time.'); const { error } = await (supabase.from('rate_calendar' as never) as any).upsert(rows, { onConflict:'hotel_id,room_type_id,rate_plan_id,date,priority' }); if (error) throw new Error(error.message); revalidatePath('/dashboard/rates/calendar'); }
