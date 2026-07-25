/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Structured, closed-registry mutations for the contextual reference system.
//
// Contract (see lib/reference-management/types.ts):
//   - the browser sends an approved `ReferenceEntityKey` + a small values map;
//   - the server maps the key HERE to a table + canonical zod schema + policy —
//     there is no generic "update any table supplied by the client" path;
//   - every mutation independently re-checks: authenticated user, current hotel
//     membership, management policy, and (for edits) hotel-scoped ownership;
//   - the result is a structured `ReferenceMutationResult` that never carries
//     raw Postgres/PostgREST text (the driver message is logged server-side).
//
// Validation reuses the SAME schemas the Settings forms use, so there is one
// authoritative validation + mutation path per entity.

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  MANAGE_POLICIES,
  REFERENCE_ENTITIES,
  canManage,
  isReferenceEntityKey,
} from "@/lib/reference-management/entity-registry";
import { classifyDriverError, failResult, okResult } from "@/lib/reference-management/result";
import { composeLabel } from "@/lib/reference-management/options";
import type {
  ReferenceEntityKey,
  ReferenceMutationResult,
  ReferenceOption,
} from "@/lib/reference-management/types";
import {
  agencySchema,
  boardTypeSchema,
  cancellationRuleSchema,
  channelSchema,
  departmentGroupSchema,
  departmentSchema,
  marketSchema,
  rateTypeSchema,
  reasonSchema,
  revenueCodeSchema,
  segmentGroupSchema,
  segmentSchema,
  sourceCodeSchema,
  taxRateSchema,
  updateAgencySchema,
  updateBoardTypeSchema,
  updateCancellationRuleSchema,
  updateChannelSchema,
  updateDepartmentGroupSchema,
  updateDepartmentSchema,
  updateMarketSchema,
  updateRateTypeSchema,
  updateReasonSchema,
  updateRevenueCodeSchema,
  updateSegmentGroupSchema,
  updateSegmentSchema,
  updateSourceCodeSchema,
  updateTaxRateSchema,
} from "@/lib/validations/settings";
import {
  paymentMethodSchema,
  updatePaymentMethodSchema,
} from "@/lib/validations/master-data";

/** Values the client may submit for an entity (string inputs + booleans). */
export type ReferenceValues = Record<string, string | boolean | null | undefined>;

type Row = Record<string, any>;

/**
 * Per-entity config. `defaults` lists EVERY column the canonical schema reads,
 * defaulted to a safe empty value, so a compact contextual editor never has to
 * send every field — the handler fills the rest exactly as the Settings form
 * would (empty string → 0 for money/number, false for checkboxes).
 */
type EntityConfig = {
  insertSchema: ZodType<any>;
  updateSchema: ZodType<any>;
  defaults: ReferenceValues;
  /** Columns to read back so the option label/subtitle are always fresh. */
  select: string;
  toOption: (row: Row) => ReferenceOption;
};

const S = ""; // empty string default (schemas coerce "" → 0 / null as needed)

function boardSubtitle(row: Row): string | null {
  return (row.description as string) || null;
}

const CONFIG: Record<ReferenceEntityKey, EntityConfig> = {
  board_type: {
    insertSchema: boardTypeSchema,
    updateSchema: updateBoardTypeSchema,
    defaults: { code: S, name: S, description: S, adult_extra_price_cents: S, child_extra_price_cents: S, unit_extra_price_cents: S, is_active: true },
    select: "id, code, name, description, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: boardSubtitle(row), active: row.is_active !== false }),
  },
  rate_type: {
    insertSchema: rateTypeSchema,
    updateSchema: updateRateTypeSchema,
    defaults: { code: S, name: S, description: S, currency: "EUR", is_active: true, is_default: false },
    select: "id, code, name, currency, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.currency as string) || null, active: row.is_active !== false }),
  },
  payment_method: {
    insertSchema: paymentMethodSchema,
    updateSchema: updatePaymentMethodSchema,
    defaults: { code: S, name: S, kind: "cash", is_active: true, sort_order: S },
    select: "id, code, name, kind, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.kind as string) || null, active: row.is_active !== false }),
  },
  market: {
    insertSchema: marketSchema,
    updateSchema: updateMarketSchema,
    defaults: { code: S, name: S, description: S, is_active: true },
    select: "id, code, name, description, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: boardSubtitle(row), active: row.is_active !== false }),
  },
  segment_group: {
    insertSchema: segmentGroupSchema,
    updateSchema: updateSegmentGroupSchema,
    defaults: { name: S, is_active: true },
    select: "id, name, is_active",
    toOption: (row) => ({ id: row.id, label: row.name, subtitle: null, active: row.is_active !== false }),
  },
  segment: {
    insertSchema: segmentSchema,
    updateSchema: updateSegmentSchema,
    defaults: { code: S, name: S, segment_group_id: S, is_active: true },
    select: "id, code, name, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, active: row.is_active !== false }),
  },
  source_code: {
    insertSchema: sourceCodeSchema,
    updateSchema: updateSourceCodeSchema,
    defaults: { code: S, name: S, category: "other", is_active: true },
    select: "id, code, name, category, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.category as string) || null, active: row.is_active !== false }),
  },
  channel: {
    insertSchema: channelSchema,
    updateSchema: updateChannelSchema,
    defaults: { name: S, channel_type: S, agency_id: S, is_active: true },
    select: "id, name, channel_type, is_active",
    toOption: (row) => ({ id: row.id, label: row.name, subtitle: (row.channel_type as string) || null, active: row.is_active !== false }),
  },
  department_group: {
    insertSchema: departmentGroupSchema,
    updateSchema: updateDepartmentGroupSchema,
    defaults: { name: S, is_active: true },
    select: "id, name, is_active",
    toOption: (row) => ({ id: row.id, label: row.name, active: row.is_active !== false }),
  },
  department: {
    insertSchema: departmentSchema,
    updateSchema: updateDepartmentSchema,
    defaults: { code: S, name: S, type: "revenue", default_revenue_code_id: S, department_group_id: S, invoice_name: S, account_code: S, extra_code: S, department_group2: S, food_warehouse: S, beverage_warehouse: S, pos_display_order: S, bkm_id: S, mobile_pos_active: false, digital_pos_active: false, printer_service: false, cloud_printer: false, document_number_required: false, spa_active: false, golf_active: false, is_active: true },
    select: "id, code, name, type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.type as string) || null, active: row.is_active !== false }),
  },
  revenue_code: {
    insertSchema: revenueCodeSchema,
    updateSchema: updateRevenueCodeSchema,
    defaults: { code: S, name: S, department_id: S, kind: "extra", tax_rate_id: S, default_price_cents: S, extra_code: S, tax2_percent: S, tax3_percent: S, accommodation_tax: false, discount_allowed: false, cash_register_type: S, revenue_main_group: S, invoice_revenue_group: S, tax_exemption_code: S, is_active: true, posts_to_folio: true },
    select: "id, code, name, kind, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.kind as string) || null, active: row.is_active !== false }),
  },
  tax_rate: {
    insertSchema: taxRateSchema,
    updateSchema: updateTaxRateSchema,
    defaults: { name: S, rate_percent: S, kind: "other", is_active: true },
    select: "id, name, rate_percent, kind, is_active",
    toOption: (row) => ({ id: row.id, label: `${row.name} (${row.rate_percent}%)`, subtitle: (row.kind as string) || null, active: row.is_active !== false }),
  },
  reason: {
    insertSchema: reasonSchema,
    updateSchema: updateReasonSchema,
    defaults: { code: S, name: S, reason_type: "other", is_active: true },
    select: "id, code, name, reason_type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.reason_type as string) || null, active: row.is_active !== false }),
  },
  cancellation_rule: {
    insertSchema: cancellationRuleSchema,
    updateSchema: updateCancellationRuleSchema,
    defaults: { code: S, name: S, days_before_arrival: S, penalty_type: "none", penalty_value: S, option_days: S, description: S, is_active: true },
    select: "id, code, name, penalty_type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.penalty_type as string) || null, active: row.is_active !== false }),
  },
  agency: {
    insertSchema: agencySchema,
    updateSchema: updateAgencySchema,
    defaults: { code: S, name: S, type: "agency", contact_person: S, email: S, phone: S, address: S, tax_id: S, commission_percent: S, default_rate_type_id: S, default_payment_terms: S, is_active: true, notes: S },
    select: "id, code, name, type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.type as string) || null, active: row.is_active !== false }),
  },
};

/** Merge the entity defaults with the client-supplied values, injecting the
 *  server-derived hotel_id. Only known columns are carried through. */
function mergeInput(key: ReferenceEntityKey, values: ReferenceValues, hotelId: string, id?: string): Record<string, unknown> {
  const defaults = CONFIG[key].defaults;
  const merged: Record<string, unknown> = { hotel_id: hotelId };
  for (const column of Object.keys(defaults)) {
    merged[column] = column in values ? values[column] : defaults[column];
  }
  if (id) merged.id = id;
  return merged;
}

function firstFieldErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in fieldErrors)) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
}

async function resolveContext(key: ReferenceEntityKey): Promise<
  | { ok: true; hotelId: string; role: string }
  | { ok: false; result: ReferenceMutationResult }
> {
  await requireUser();
  const membership = await getCurrentMembership();
  if (!membership) return { ok: false, result: failResult("permission", "No hotel membership.") };
  if (!canManage(MANAGE_POLICIES[key], membership.role)) {
    return { ok: false, result: failResult("permission", "Not authorized.") };
  }
  return { ok: true, hotelId: membership.hotel.id, role: membership.role };
}

function revalidateReferenceSurfaces() {
  // Mark server-rendered lists stale WITHOUT touching the mounted client form
  // (the caller updates its local option cache; it never router.refresh()es).
  ["/settings", "/reservations", "/reception", "/dashboard", "/payments", "/pos"].forEach((path) =>
    revalidatePath(path),
  );
}

export type ReferenceRecordResult =
  | { ok: true; values: Record<string, string | boolean | null> }
  | { ok: false; code: "not_found" | "cross_hotel" | "permission" };

/**
 * Load the freshest editable field values for one record (edit prefill). Reads
 * under RLS (hotel-scoped) and re-validates ownership before returning. Requires
 * membership only — reading a definition is open to any member; the WRITE is
 * where the management policy is enforced.
 */
export async function getReferenceEntity(
  entityKey: string,
  id: string,
): Promise<ReferenceRecordResult> {
  try {
    if (!isReferenceEntityKey(entityKey)) return { ok: false, code: "not_found" };
    if (typeof id !== "string" || !id) return { ok: false, code: "not_found" };
    await requireUser();
    const membership = await getCurrentMembership();
    if (!membership) return { ok: false, code: "permission" };

    const columns = ["id", "hotel_id", ...Object.keys(CONFIG[entityKey].defaults)];
    const supabase = await createClient();
    const { data } = await (supabase.from(REFERENCE_ENTITIES[entityKey].table as never) as any)
      .select(columns.join(", "))
      .eq("id", id)
      .maybeSingle();
    if (!data) return { ok: false, code: "not_found" };
    const row = data as Row;
    if (row.hotel_id !== membership.hotel.id) return { ok: false, code: "cross_hotel" };

    const values: Record<string, string | boolean | null> = {};
    for (const column of Object.keys(CONFIG[entityKey].defaults)) {
      const value = row[column];
      if (typeof value === "boolean") values[column] = value;
      else if (value === null || value === undefined) values[column] = "";
      else values[column] = String(value);
    }
    return { ok: true, values };
  } catch (error) {
    console.error("pms:reference-get-crashed", error);
    return { ok: false, code: "not_found" };
  }
}

/** Create a hotel-scoped master record and return it as a selectable option. */
export async function createReferenceEntity(
  entityKey: string,
  values: ReferenceValues,
): Promise<ReferenceMutationResult> {
  try {
    if (!isReferenceEntityKey(entityKey)) return failResult("validation", "Unknown entity.");
    if (!REFERENCE_ENTITIES[entityKey].supportsCreate) return failResult("permission", "Create not supported.");
    const context = await resolveContext(entityKey);
    if (!context.ok) return context.result;

    const config = CONFIG[entityKey];
    const parsed = config.insertSchema.safeParse(mergeInput(entityKey, values, context.hotelId));
    if (!parsed.success) {
      return failResult("validation", parsed.error.issues[0]?.message ?? "Invalid data.", {
        fieldErrors: firstFieldErrors(parsed.error.issues),
      });
    }

    const supabase = await createClient();
    const { data, error } = await (supabase.from(REFERENCE_ENTITIES[entityKey].table as never) as any)
      .insert(parsed.data)
      .select(config.select)
      .single();
    if (error || !data) {
      console.error("pms:reference-create-failed", { entity: entityKey, code: error?.code });
      const classified = classifyDriverError(error);
      return failResult(classified === "unknown" ? "unknown" : classified, "Could not create record.");
    }
    revalidateReferenceSurfaces();
    return okResult(config.toOption(data as Row));
  } catch (error) {
    console.error("pms:reference-create-crashed", error);
    return failResult("unknown", "Could not create record.");
  }
}

/** Update a hotel-scoped master record after re-checking ownership. */
export async function updateReferenceEntity(
  entityKey: string,
  id: string,
  values: ReferenceValues,
): Promise<ReferenceMutationResult> {
  try {
    if (!isReferenceEntityKey(entityKey)) return failResult("validation", "Unknown entity.");
    if (!REFERENCE_ENTITIES[entityKey].supportsEdit) return failResult("permission", "Edit not supported.");
    if (typeof id !== "string" || !id) return failResult("validation", "Missing record id.");
    const context = await resolveContext(entityKey);
    if (!context.ok) return context.result;

    const config = CONFIG[entityKey];
    const table = REFERENCE_ENTITIES[entityKey].table;
    const supabase = await createClient();

    // Ownership revalidation: read the row under RLS (which scopes to the
    // caller's hotels). Missing → gone; present but different hotel → the row
    // belongs to another of the user's hotels → cross_hotel.
    const { data: existing } = await (supabase.from(table as never) as any)
      .select("id, hotel_id")
      .eq("id", id)
      .maybeSingle();
    if (!existing) return failResult("not_found", "Record no longer exists.");
    if ((existing as Row).hotel_id !== context.hotelId) return failResult("cross_hotel", "Record belongs to another hotel.");

    const parsed = config.updateSchema.safeParse(mergeInput(entityKey, values, context.hotelId, id));
    if (!parsed.success) {
      return failResult("validation", parsed.error.issues[0]?.message ?? "Invalid data.", {
        fieldErrors: firstFieldErrors(parsed.error.issues),
      });
    }
    const parsedData = parsed.data as Record<string, unknown>;
    const updateData: Record<string, unknown> = {};
    for (const column of Object.keys(parsedData)) {
      if (column !== "id" && column !== "hotel_id") updateData[column] = parsedData[column];
    }

    const { data, error } = await (supabase.from(table as never) as any)
      .update(updateData)
      .eq("id", id)
      .eq("hotel_id", context.hotelId)
      .select(config.select)
      .single();
    if (error || !data) {
      console.error("pms:reference-update-failed", { entity: entityKey, code: error?.code });
      const classified = classifyDriverError(error);
      return failResult(classified === "unknown" ? "conflict" : classified, "Could not update record.");
    }
    revalidateReferenceSurfaces();
    return okResult(config.toOption(data as Row));
  } catch (error) {
    console.error("pms:reference-update-crashed", error);
    return failResult("unknown", "Could not update record.");
  }
}
