/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import type { HotelPermission } from "@/lib/auth/permissions";
import { requireHotelPermission } from "@/lib/auth/require-permission";
import { createClient } from "@/lib/supabase/server";

const uuid = z.string().uuid();
const optionalUuid = z.union([uuid, z.literal("")]).optional().transform((v) => v || null);
const optionalDate = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]).optional().transform((v) => v || null);
const optionalMoney = z.union([z.literal(""), z.coerce.number().min(0).max(1_000_000_000)]).optional();
const optionalPercent = z.union([z.literal(""), z.coerce.number().min(0).max(100)]).optional();

function cents(value: string | number | undefined): number | null {
  if (value === "" || value === undefined) return null;
  return Math.round(Number(value) * 100);
}

async function adminContext(permission: HotelPermission) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) throw new Error("No hotel selected.");
  await requireHotelPermission(hotel.id, permission);
  return { user, hotel, supabase: (await createClient()) as any };
}

async function assertHotelRow(db: any, table: string, hotelId: string, id: string | null, label: string) {
  if (!id) return;
  const { data, error } = await db.from(table).select("id").eq("hotel_id", hotelId).eq("id", id).maybeSingle();
  if (error || !data) throw new Error(`${label} does not belong to the current hotel.`);
}

function refreshCommercial() {
  revalidatePath("/dashboard/rates");
  revalidatePath("/dashboard/rates/commercial");
  revalidatePath("/dashboard/rates/rate-plans");
  revalidatePath("/settings");
}

export async function saveCommercialPriceCodeAction(formData: FormData) {
  const { hotel, supabase } = await adminContext("rates.manage");
  const parsed = z.object({
    id: optionalUuid,
    code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(160),
    commercial_name: z.string().trim().max(160).optional().default(""),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    price_source: z.enum(["hotel_daily", "contract_daily", "derived"]),
    commission_type: z.enum(["percent", "fixed", "none"]),
    commission_value: z.coerce.number().min(0).max(1_000_000),
    markup_percent: z.coerce.number().min(0).max(1000),
    notes: z.string().trim().max(4000).optional().default(""),
    default_agency_id: optionalUuid,
  }).parse(Object.fromEntries(formData));

  const agencyIds = Array.from(new Set(formData.getAll("agency_ids").map(String).filter(Boolean)));
  for (const agencyId of agencyIds) {
    uuid.parse(agencyId);
    await assertHotelRow(supabase, "agencies", hotel.id, agencyId, "Agency");
  }
  if (parsed.default_agency_id && !agencyIds.includes(parsed.default_agency_id)) {
    throw new Error("The default agency must also be linked to the price code.");
  }

  const links = agencyIds.map((agencyId) => ({
    agency_id: agencyId,
    is_default: agencyId === parsed.default_agency_id,
    priority: 100,
    valid_from: null,
    valid_to: null,
    active: true,
  }));

  const { error } = await supabase.rpc("save_commercial_price_code_admin", {
    p_hotel_id: hotel.id,
    p_rate_plan_id: parsed.id,
    p_code: parsed.code,
    p_name: parsed.name,
    p_commercial_name: parsed.commercial_name || null,
    p_currency: parsed.currency,
    p_price_source: parsed.price_source,
    p_b2c_visible: formData.has("b2c_visible"),
    p_b2b_visible: formData.has("b2b_visible"),
    p_commission_type: parsed.commission_type,
    p_commission_value: parsed.commission_value,
    p_commission_included: formData.has("commission_included"),
    p_tax_included: formData.has("tax_included"),
    p_markup_percent: parsed.markup_percent,
    p_notes: parsed.notes || null,
    p_agency_links: links,
  });
  if (error) throw new Error(error.message);
  refreshCommercial();
}

export async function saveAgencyCommercialProfileAction(formData: FormData) {
  const { hotel, supabase } = await adminContext("agency.manage");
  const parsed = z.object({
    agency_id: uuid,
    default_rate_plan_id: optionalUuid,
    default_contract_id: optionalUuid,
    default_currency: z.union([z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/), z.literal("")]).optional().transform((v) => v || null),
    default_payer: z.enum(["guest", "agency", "company"]),
    credit_limit: optionalMoney,
    commission_percent: optionalPercent,
    notes: z.string().trim().max(4000).optional().default(""),
  }).parse(Object.fromEntries(formData));

  await assertHotelRow(supabase, "agencies", hotel.id, parsed.agency_id, "Agency");
  await assertHotelRow(supabase, "rate_plans", hotel.id, parsed.default_rate_plan_id, "Price code");
  if (parsed.default_contract_id) {
    const { data: contract, error: contractError } = await supabase
      .from("agency_contracts")
      .select("id,agency_id")
      .eq("hotel_id", hotel.id)
      .eq("id", parsed.default_contract_id)
      .maybeSingle();
    if (contractError || !contract || contract.agency_id !== parsed.agency_id) {
      throw new Error("Default contract must belong to this agency.");
    }
  }

  const { error } = await supabase.from("agency_commercial_profiles").upsert({
    hotel_id: hotel.id,
    agency_id: parsed.agency_id,
    default_rate_plan_id: parsed.default_rate_plan_id,
    default_contract_id: parsed.default_contract_id,
    default_currency: parsed.default_currency,
    default_payer: parsed.default_payer,
    credit_limit_cents: cents(parsed.credit_limit as any),
    commission_percent: parsed.commission_percent === "" || parsed.commission_percent === undefined ? null : Number(parsed.commission_percent),
    commission_included: formData.has("commission_included"),
    open_account_active: formData.has("open_account_active"),
    active: true,
    notes: parsed.notes || null,
  }, { onConflict: "agency_id" });
  if (error) throw new Error(error.message);
  refreshCommercial();
}

export async function saveAgencyContractAction(formData: FormData) {
  const { hotel, supabase } = await adminContext("contract.manage");
  const parsed = z.object({
    id: optionalUuid,
    agency_id: uuid,
    contract_code: z.string().trim().min(1).max(60),
    contract_name: z.string().trim().min(1).max(180),
    contract_rate_plan_id: optionalUuid,
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    stay_start: optionalDate,
    stay_end: optionalDate,
    sales_start: optionalDate,
    sales_end: optionalDate,
    priority: z.coerce.number().int().min(-10000).max(10000).default(100),
    commission_type: z.enum(["percent", "fixed", "none"]),
    commission_value: z.coerce.number().min(0).max(1_000_000).default(0),
    notes: z.string().trim().max(4000).optional().default(""),
  }).parse(Object.fromEntries(formData));

  if (parsed.stay_start && parsed.stay_end && parsed.stay_end < parsed.stay_start) throw new Error("Stay end must not be before stay start.");
  if (parsed.sales_start && parsed.sales_end && parsed.sales_end < parsed.sales_start) throw new Error("Sales end must not be before sales start.");
  await assertHotelRow(supabase, "agencies", hotel.id, parsed.agency_id, "Agency");
  await assertHotelRow(supabase, "rate_plans", hotel.id, parsed.contract_rate_plan_id, "Price code");

  const values = {
    hotel_id: hotel.id,
    agency_id: parsed.agency_id,
    contract_code: parsed.contract_code.toUpperCase(),
    contract_name: parsed.contract_name,
    contract_rate_plan_id: parsed.contract_rate_plan_id,
    currency: parsed.currency,
    stay_start: parsed.stay_start,
    stay_end: parsed.stay_end,
    sales_start: parsed.sales_start,
    sales_end: parsed.sales_end,
    priority: parsed.priority,
    commission_type: parsed.commission_type,
    commission_value: parsed.commission_value,
    commission_included: formData.has("commission_included"),
    tax_included: formData.has("tax_included"),
    notes: parsed.notes || null,
  };

  if (parsed.id) {
    const { error } = await supabase.from("agency_contracts").update(values).eq("hotel_id", hotel.id).eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("agency_contracts").insert({ ...values, status: "draft" });
    if (error) throw new Error(error.message);
  }
  refreshCommercial();
}

export async function transitionAgencyContractAction(formData: FormData) {
  const { hotel, supabase } = await adminContext("contract.approve");
  const parsed = z.object({
    id: uuid,
    target: z.enum(["approved", "active", "inactive", "archived"]),
    reason: z.string().trim().max(500).optional().default(""),
  }).parse(Object.fromEntries(formData));

  if (parsed.target === "approved") {
    const { error } = await supabase.rpc("approve_agency_contract", {
      p_hotel_id: hotel.id,
      p_contract_id: parsed.id,
      p_reason: parsed.reason || "commercial workspace approval",
    });
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("agency_contracts").update({ status: parsed.target }).eq("hotel_id", hotel.id).eq("id", parsed.id);
    if (error) throw new Error(error.message);
  }
  refreshCommercial();
}

export async function saveContractRatePeriodAction(formData: FormData) {
  const { hotel, supabase } = await adminContext("contract.manage");
  const parsed = z.object({
    id: optionalUuid,
    contract_id: uuid,
    rate_plan_id: optionalUuid,
    stay_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    stay_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    priority: z.coerce.number().int().min(-10000).max(10000).default(100),
    base_occupancy: z.union([z.literal(""), z.coerce.number().int().min(1).max(20)]).optional(),
    single: optionalMoney,
    double: optionalMoney,
    triple: optionalMoney,
    quad: optionalMoney,
    extra_bed: optionalMoney,
    extra_adult: optionalMoney,
    approval_status: z.enum(["draft", "approved", "active", "archived"]),
    notes: z.string().trim().max(4000).optional().default(""),
  }).parse(Object.fromEntries(formData));
  if (parsed.stay_end < parsed.stay_start) throw new Error("Period end must not be before start.");

  const { data: contract, error: contractError } = await supabase
    .from("agency_contracts")
    .select("id,contract_rate_plan_id,currency")
    .eq("hotel_id", hotel.id)
    .eq("id", parsed.contract_id)
    .maybeSingle();
  if (contractError || !contract) throw new Error("Contract does not belong to the current hotel.");
  const ratePlanId = parsed.rate_plan_id || contract.contract_rate_plan_id;
  if (!ratePlanId) throw new Error("A contract period requires a price code.");
  await assertHotelRow(supabase, "rate_plans", hotel.id, ratePlanId, "Price code");

  const values = {
    hotel_id: hotel.id,
    contract_id: parsed.contract_id,
    rate_plan_id: ratePlanId,
    stay_start: parsed.stay_start,
    stay_end: parsed.stay_end,
    currency: parsed.currency || contract.currency,
    priority: parsed.priority,
    base_occupancy: parsed.base_occupancy === "" || parsed.base_occupancy === undefined ? null : Number(parsed.base_occupancy),
    single_cents: cents(parsed.single as any),
    double_cents: cents(parsed.double as any),
    triple_cents: cents(parsed.triple as any),
    quad_cents: cents(parsed.quad as any),
    extra_bed_cents: cents(parsed.extra_bed as any),
    extra_adult_cents: cents(parsed.extra_adult as any),
    approval_status: parsed.approval_status,
    notes: parsed.notes || null,
  };

  if (parsed.id) {
    const { error } = await supabase.from("contract_rate_periods").update(values).eq("hotel_id", hotel.id).eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("contract_rate_periods").insert(values);
    if (error) throw new Error(error.message);
  }
  refreshCommercial();
}
