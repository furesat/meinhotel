/* eslint-disable @typescript-eslint/no-explicit-any */
// The ONE authoritative mutation service for hotel-scoped master definitions.
//
// Server-only (never imported by client code) and NOT a "use server" module — it
// is a plain internal service that BOTH entry points call, so there is exactly
// one create/update/duplicate/tenancy path per entity:
//   - the contextual structured actions (server/actions/reference-actions.ts)
//   - the Settings FormData/redirect adapters (server/actions/settings.ts,
//     master-data.ts) via `runDefinitionMutation`.
//
// It owns: actor + hotel resolution, management-policy permission, PATCH-safe
// create/update semantics, same-hotel validation of every nested reference,
// schema validation (the canonical zod schemas), duplicate/error mapping,
// the database mutation, a safe structured result, and cache invalidation.
//
// It imports ONLY lib/* + supabase/auth + next/cache — never an action file —
// so there is no circular server-action import.

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  MANAGE_POLICIES,
  REFERENCE_ENTITIES,
  REFERENCE_RELATIONSHIPS,
  canManage,
  isReferenceEntityKey,
} from "@/lib/reference-management/entity-registry";
import { classifyDriverError, failResult, okResult } from "@/lib/reference-management/result";
import { composeLabel } from "@/lib/reference-management/options";
import { pickSubmittedColumns, planUpdate } from "@/lib/reference-management/patch";
import type {
  ReferenceEntityKey,
  ReferenceMutationResult,
  ReferenceOption,
  ReferenceValues,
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
import { paymentMethodSchema, updatePaymentMethodSchema } from "@/lib/validations/master-data";

export type { ReferenceValues };
type Row = Record<string, any>;
type Hotel = { id: string; currency?: string | null };

/** Static defaults for CREATE only. Never applied on update. */
type EntityConfig = {
  insertSchema: ZodType<any>;
  updateSchema: ZodType<any>;
  /** Every editable column, with its CREATE default. Also the closed set of
   *  columns a client may write (anything else in `values` is ignored). */
  createDefaults: ReferenceValues;
  /** Columns that carry a value on create/update (dynamic per hotel). */
  dynamicCreateDefault?: (hotel: Hotel) => ReferenceValues;
  /** Columns selected to build a fresh option (label/subtitle/active). */
  optionSelect: string;
  toOption: (row: Row) => ReferenceOption;
  /** Columns searched by the server search action (ilike). */
  searchColumns: string[];
};

const S = ""; // schemas coerce "" → 0 / null as appropriate

const CONFIG: Record<ReferenceEntityKey, EntityConfig> = {
  board_type: {
    insertSchema: boardTypeSchema,
    updateSchema: updateBoardTypeSchema,
    createDefaults: { code: S, name: S, description: S, adult_extra_price_cents: S, child_extra_price_cents: S, unit_extra_price_cents: S, is_active: true },
    optionSelect: "id, code, name, description, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.description as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  rate_type: {
    insertSchema: rateTypeSchema,
    updateSchema: updateRateTypeSchema,
    createDefaults: { code: S, name: S, description: S, currency: S, is_active: true, is_default: false },
    dynamicCreateDefault: (hotel) => ({ currency: (hotel.currency || "EUR").toUpperCase() }),
    optionSelect: "id, code, name, currency, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.currency as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  payment_method: {
    insertSchema: paymentMethodSchema,
    updateSchema: updatePaymentMethodSchema,
    createDefaults: { code: S, name: S, kind: "cash", is_active: true, sort_order: S },
    optionSelect: "id, code, name, kind, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.kind as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  market: {
    insertSchema: marketSchema,
    updateSchema: updateMarketSchema,
    createDefaults: { code: S, name: S, description: S, is_active: true },
    optionSelect: "id, code, name, description, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.description as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  segment_group: {
    insertSchema: segmentGroupSchema,
    updateSchema: updateSegmentGroupSchema,
    createDefaults: { name: S, is_active: true },
    optionSelect: "id, name, is_active",
    toOption: (row) => ({ id: row.id, label: row.name, subtitle: null, active: row.is_active !== false }),
    searchColumns: ["name"],
  },
  segment: {
    insertSchema: segmentSchema,
    updateSchema: updateSegmentSchema,
    createDefaults: { code: S, name: S, segment_group_id: S, is_active: true },
    optionSelect: "id, code, name, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  source_code: {
    insertSchema: sourceCodeSchema,
    updateSchema: updateSourceCodeSchema,
    createDefaults: { code: S, name: S, category: "other", is_active: true },
    optionSelect: "id, code, name, category, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.category as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  channel: {
    insertSchema: channelSchema,
    updateSchema: updateChannelSchema,
    createDefaults: { name: S, channel_type: S, agency_id: S, is_active: true },
    optionSelect: "id, name, channel_type, is_active",
    toOption: (row) => ({ id: row.id, label: row.name, subtitle: (row.channel_type as string) || null, active: row.is_active !== false }),
    searchColumns: ["name"],
  },
  department_group: {
    insertSchema: departmentGroupSchema,
    updateSchema: updateDepartmentGroupSchema,
    createDefaults: { name: S, is_active: true },
    optionSelect: "id, name, is_active",
    toOption: (row) => ({ id: row.id, label: row.name, active: row.is_active !== false }),
    searchColumns: ["name"],
  },
  department: {
    insertSchema: departmentSchema,
    updateSchema: updateDepartmentSchema,
    createDefaults: { code: S, name: S, type: "revenue", default_revenue_code_id: S, department_group_id: S, invoice_name: S, account_code: S, extra_code: S, department_group2: S, food_warehouse: S, beverage_warehouse: S, pos_display_order: S, bkm_id: S, mobile_pos_active: false, digital_pos_active: false, printer_service: false, cloud_printer: false, document_number_required: false, spa_active: false, golf_active: false, is_active: true },
    optionSelect: "id, code, name, type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.type as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  revenue_code: {
    insertSchema: revenueCodeSchema,
    updateSchema: updateRevenueCodeSchema,
    createDefaults: { code: S, name: S, department_id: S, kind: "extra", tax_rate_id: S, default_price_cents: S, extra_code: S, tax2_percent: S, tax3_percent: S, accommodation_tax: false, discount_allowed: false, cash_register_type: S, revenue_main_group: S, invoice_revenue_group: S, tax_exemption_code: S, is_active: true, posts_to_folio: true },
    optionSelect: "id, code, name, kind, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.kind as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  tax_rate: {
    insertSchema: taxRateSchema,
    updateSchema: updateTaxRateSchema,
    createDefaults: { name: S, rate_percent: S, kind: "other", is_active: true },
    optionSelect: "id, name, rate_percent, kind, is_active",
    toOption: (row) => ({ id: row.id, label: `${row.name} (${row.rate_percent}%)`, subtitle: (row.kind as string) || null, active: row.is_active !== false }),
    searchColumns: ["name"],
  },
  reason: {
    insertSchema: reasonSchema,
    updateSchema: updateReasonSchema,
    createDefaults: { code: S, name: S, reason_type: "other", is_active: true },
    optionSelect: "id, code, name, reason_type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.reason_type as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  cancellation_rule: {
    insertSchema: cancellationRuleSchema,
    updateSchema: updateCancellationRuleSchema,
    createDefaults: { code: S, name: S, days_before_arrival: S, penalty_type: "none", penalty_value: S, option_days: S, description: S, is_active: true },
    optionSelect: "id, code, name, penalty_type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.penalty_type as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
  agency: {
    insertSchema: agencySchema,
    updateSchema: updateAgencySchema,
    createDefaults: { code: S, name: S, type: "agency", contact_person: S, email: S, phone: S, address: S, tax_id: S, commission_percent: S, default_rate_type_id: S, default_payment_terms: S, is_active: true, notes: S },
    optionSelect: "id, code, name, type, is_active",
    toOption: (row) => ({ id: row.id, label: composeLabel(row.code, row.name), code: row.code, subtitle: (row.type as string) || null, active: row.is_active !== false }),
    searchColumns: ["code", "name"],
  },
};

/** The editable/known columns for an entity (the closed write allow-list). */
export function editableColumns(key: ReferenceEntityKey): string[] {
  return Object.keys(CONFIG[key].createDefaults);
}

type Actor = { userId: string; hotel: Hotel; role: string };

async function resolveActor(): Promise<Actor | null> {
  await requireUser();
  const membership = await getCurrentMembership();
  if (!membership) return null;
  return { userId: "", hotel: membership.hotel as Hotel, role: membership.role };
}

/** Only known editable columns, and only those actually present in `values`. */
function pickSubmitted(key: ReferenceEntityKey, values: ReferenceValues): ReferenceValues {
  return pickSubmittedColumns(editableColumns(key), values);
}

/**
 * Validate every submitted (or inserted) nested reference against the closed
 * relationship map: the id must exist AND belong to the current hotel. Cross-
 * hotel or missing ids fail with a safe structured result.
 */
async function validateReferences(
  supabase: any,
  key: ReferenceEntityKey,
  data: Record<string, unknown>,
  hotelId: string,
): Promise<ReferenceMutationResult | null> {
  const relationships = REFERENCE_RELATIONSHIPS[key];
  if (!relationships) return null;
  for (const [column, targetKey] of Object.entries(relationships)) {
    const raw = data[column];
    if (raw === null || raw === undefined || raw === "") continue; // optional refs may be empty
    const targetTable = REFERENCE_ENTITIES[targetKey].table; // closed — never client-supplied
    const { data: found } = await supabase
      .from(targetTable as never)
      .select("id, hotel_id")
      .eq("id", raw)
      .maybeSingle();
    if (!found) return failResult("validation", `Invalid reference for ${column}.`, { fieldErrors: { [column]: "not_found" } });
    if ((found as Row).hotel_id !== hotelId) {
      return failResult("cross_hotel", `Reference belongs to another hotel: ${column}.`, { fieldErrors: { [column]: "cross_hotel" } });
    }
  }
  return null;
}

function firstFieldErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !(field in fieldErrors)) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
}

function revalidateReferenceSurfaces() {
  ["/settings", "/reservations", "/reception", "/dashboard", "/payments", "/pos"].forEach((path) =>
    revalidatePath(path),
  );
}

// ── Public service API ──────────────────────────────────────────────────────

export type MutationOutcome = ReferenceMutationResult;

/**
 * CREATE. Uses the entity's static + dynamic create defaults for any column the
 * caller omits, injects the server-derived hotel_id, validates nested references
 * as same-hotel, then validates the COMPLETE insert object with the canonical
 * schema.
 */
export async function serviceCreate(
  entityKey: string,
  values: ReferenceValues,
): Promise<MutationOutcome> {
  try {
    if (!isReferenceEntityKey(entityKey)) return failResult("validation", "Unknown entity.");
    if (!REFERENCE_ENTITIES[entityKey].supportsCreate) return failResult("permission", "Create not supported.");
    const actor = await resolveActor();
    if (!actor) return failResult("permission", "No hotel membership.");
    if (!canManage(MANAGE_POLICIES[entityKey], actor.role)) return failResult("permission", "Not authorized.");

    const config = CONFIG[entityKey];
    const submitted = pickSubmitted(entityKey, values);
    const dynamic = config.dynamicCreateDefault?.(actor.hotel) ?? {};
    const input: Record<string, unknown> = { hotel_id: actor.hotel.id };
    for (const column of editableColumns(entityKey)) {
      input[column] = column in submitted ? submitted[column] : column in dynamic ? dynamic[column] : config.createDefaults[column];
    }

    const supabase = await createClient();
    const refError = await validateReferences(supabase, entityKey, input, actor.hotel.id);
    if (refError) return refError;

    const parsed = config.insertSchema.safeParse(input);
    if (!parsed.success) {
      return failResult("validation", parsed.error.issues[0]?.message ?? "Invalid data.", {
        fieldErrors: firstFieldErrors(parsed.error.issues),
      });
    }

    const { data, error } = await (supabase.from(REFERENCE_ENTITIES[entityKey].table as never) as any)
      .insert(parsed.data)
      .select(config.optionSelect)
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

/**
 * UPDATE (PATCH-safe). Loads the freshest row for the current hotel, overlays
 * ONLY the columns the caller explicitly submitted (present in `values`), never
 * overwrites an omitted column with a default, never accepts hotel_id/id from
 * the client, validates submitted references as same-hotel, validates the merged
 * complete object, and writes ONLY the submitted columns.
 */
export async function serviceUpdate(
  entityKey: string,
  id: string,
  values: ReferenceValues,
): Promise<MutationOutcome> {
  try {
    if (!isReferenceEntityKey(entityKey)) return failResult("validation", "Unknown entity.");
    if (!REFERENCE_ENTITIES[entityKey].supportsEdit) return failResult("permission", "Edit not supported.");
    if (typeof id !== "string" || !id) return failResult("validation", "Missing record id.");
    const actor = await resolveActor();
    if (!actor) return failResult("permission", "No hotel membership.");
    if (!canManage(MANAGE_POLICIES[entityKey], actor.role)) return failResult("permission", "Not authorized.");

    const config = CONFIG[entityKey];
    const table = REFERENCE_ENTITIES[entityKey].table;
    const supabase = await createClient();

    // Load the freshest full editable row (RLS-scoped) for the PATCH merge.
    const editCols = ["id", "hotel_id", ...editableColumns(entityKey)];
    const { data: existing } = await (supabase.from(table as never) as any)
      .select(editCols.join(", "))
      .eq("id", id)
      .maybeSingle();
    if (!existing) return failResult("not_found", "Record no longer exists.");
    if ((existing as Row).hotel_id !== actor.hotel.id) return failResult("cross_hotel", "Record belongs to another hotel.");

    // PATCH: submitted columns overlay the existing row; omitted columns keep
    // their stored value — never a create default. `writeColumns` is the closed
    // set actually persisted.
    const { merged: mergedFields, writeColumns: submittedColumns } = planUpdate(
      editableColumns(entityKey),
      existing as Row,
      values,
    );
    const merged: Record<string, unknown> = { ...mergedFields, id, hotel_id: actor.hotel.id };

    const refError = await validateReferences(supabase, entityKey, merged, actor.hotel.id);
    if (refError) return refError;

    const parsed = config.updateSchema.safeParse(merged);
    if (!parsed.success) {
      return failResult("validation", parsed.error.issues[0]?.message ?? "Invalid data.", {
        fieldErrors: firstFieldErrors(parsed.error.issues),
      });
    }
    const parsedData = parsed.data as Record<string, unknown>;

    // Write ONLY the submitted editable columns (transformed by the schema).
    const updateData: Record<string, unknown> = {};
    for (const column of submittedColumns) {
      if (column === "id" || column === "hotel_id") continue;
      if (column in parsedData) updateData[column] = parsedData[column];
    }
    if (Object.keys(updateData).length === 0) {
      // Nothing to change — return the fresh option so the label still refreshes.
      const fresh = await loadOptionRow(supabase, entityKey, id);
      return fresh ? okResult(fresh) : failResult("not_found", "Record no longer exists.");
    }

    const { data, error } = await (supabase.from(table as never) as any)
      .update(updateData)
      .eq("id", id)
      .eq("hotel_id", actor.hotel.id)
      .select(config.optionSelect)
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

export type ReferenceRecordResult =
  | { ok: true; values: Record<string, string | boolean | null> }
  | { ok: false; code: "not_found" | "cross_hotel" | "permission" };

/** Freshest editable field values for edit prefill (membership only). */
export async function serviceGet(entityKey: string, id: string): Promise<ReferenceRecordResult> {
  try {
    if (!isReferenceEntityKey(entityKey) || typeof id !== "string" || !id) return { ok: false, code: "not_found" };
    const actor = await resolveActor();
    if (!actor) return { ok: false, code: "permission" };
    const columns = ["id", "hotel_id", ...editableColumns(entityKey)];
    const supabase = await createClient();
    const { data } = await (supabase.from(REFERENCE_ENTITIES[entityKey].table as never) as any)
      .select(columns.join(", "))
      .eq("id", id)
      .maybeSingle();
    if (!data) return { ok: false, code: "not_found" };
    const row = data as Row;
    if (row.hotel_id !== actor.hotel.id) return { ok: false, code: "cross_hotel" };
    const values: Record<string, string | boolean | null> = {};
    for (const column of editableColumns(entityKey)) {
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

async function loadOptionRow(supabase: any, entityKey: ReferenceEntityKey, id: string): Promise<ReferenceOption | null> {
  const config = CONFIG[entityKey];
  const { data } = await supabase
    .from(REFERENCE_ENTITIES[entityKey].table as never)
    .select(`hotel_id, ${config.optionSelect}`)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  return config.toOption(data as Row);
}

export type LoadOptionResult =
  | { ok: true; option: ReferenceOption }
  | { ok: false; code: "not_found" | "cross_hotel" | "permission" };

/** Load a single option by id (selected-outside-preload / refresh). Same-hotel. */
export async function serviceLoadOption(entityKey: string, id: string): Promise<LoadOptionResult> {
  try {
    if (!isReferenceEntityKey(entityKey) || typeof id !== "string" || !id) return { ok: false, code: "not_found" };
    const actor = await resolveActor();
    if (!actor) return { ok: false, code: "permission" };
    const config = CONFIG[entityKey];
    const supabase = await createClient();
    const { data } = await (supabase.from(REFERENCE_ENTITIES[entityKey].table as never) as any)
      .select(`hotel_id, ${config.optionSelect}`)
      .eq("id", id)
      .maybeSingle();
    if (!data) return { ok: false, code: "not_found" };
    if ((data as Row).hotel_id !== actor.hotel.id) return { ok: false, code: "cross_hotel" };
    return { ok: true, option: config.toOption(data as Row) };
  } catch (error) {
    console.error("pms:reference-load-option-crashed", error);
    return { ok: false, code: "not_found" };
  }
}

export type SearchResult =
  | { ok: true; options: ReferenceOption[] }
  | { ok: false; code: "permission" | "error" };

function likePattern(token: string): string {
  return `%${token.replace(/[%_\\]/g, (c) => `\\${c}`).replace(/[(),."]/g, " ").trim()}%`;
}

/** Hotel-scoped, capped, active-first server search for large lists. */
export async function serviceSearch(entityKey: string, query: string, limit = 20): Promise<SearchResult> {
  try {
    if (!isReferenceEntityKey(entityKey)) return { ok: false, code: "error" };
    const actor = await resolveActor();
    if (!actor) return { ok: false, code: "permission" };
    const config = CONFIG[entityKey];
    const supabase = await createClient();
    let request = (supabase.from(REFERENCE_ENTITIES[entityKey].table as never) as any)
      .select(config.optionSelect)
      .eq("hotel_id", actor.hotel.id);
    const trimmed = (query ?? "").trim();
    if (trimmed) {
      const like = likePattern(trimmed);
      request = request.or(config.searchColumns.map((column) => `${column}.ilike.${like}`).join(","));
    }
    const { data, error } = await request.order("is_active", { ascending: false }).limit(Math.min(limit, 30));
    if (error) {
      console.error("pms:reference-search-failed", { entity: entityKey, code: error.code });
      return { ok: false, code: "error" };
    }
    return { ok: true, options: (data ?? []).map((row: Row) => config.toOption(row)) };
  } catch (error) {
    console.error("pms:reference-search-crashed", error);
    return { ok: false, code: "error" };
  }
}

/**
 * Settings FormData adapter. Lets the redirect-based Settings actions run the
 * SAME create/update path. Returns the structured result; the caller maps it to
 * its redirect. Registry entities only — non-registry Settings entities keep
 * their own actions.
 */
export async function runDefinitionMutation(
  entityKey: ReferenceEntityKey,
  mode: "create" | "update",
  values: ReferenceValues,
  id?: string,
): Promise<MutationOutcome> {
  return mode === "create" ? serviceCreate(entityKey, values) : serviceUpdate(entityKey, id ?? "", values);
}
