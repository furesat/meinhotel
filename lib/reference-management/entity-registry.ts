// The closed, typed registry of hotel-scoped master entities.
//
// This is the single source of truth that keeps the browser from ever naming a
// table or a mutation. The client sends a `ReferenceEntityKey`; the server looks
// it up HERE to get the physical table, the editor fields, the localized label
// key and the management policy. The dispatch in server/actions/reference-actions
// is exhaustive over `ReferenceEntityKey`, so a new entity cannot be wired
// halfway.
//
// Pure and server-safe: no React, no Supabase, no next/*. The `table` field is
// never serialized to the browser (the field components read only labels,
// list mode, editor fields and the permission-derived action flags).

import type { HotelMemberRole, HotelPermission } from "@/lib/auth/permissions";
import { hasPermission } from "@/lib/auth/permissions";
import type {
  ReferenceEntityDescriptor,
  ReferenceEntityKey,
} from "@/lib/reference-management/types";

/**
 * Who may create/edit a given entity. Kept as data (not an inline role array)
 * so it is testable and mirrors the existing precedents:
 *   - agencies → the canonical `agency.manage` permission;
 *   - definitions → owner/manager only (same gate as POS `requireTableManager`).
 * `member` = any authenticated hotel member (reserved for future open entities).
 */
export type ManagePolicy =
  | { kind: "permission"; permission: HotelPermission }
  | { kind: "role"; roles: readonly HotelMemberRole[] }
  | { kind: "member" };

const OWNER_MANAGER: ManagePolicy = { kind: "role", roles: ["owner", "manager"] };
const AGENCY_MANAGE: ManagePolicy = { kind: "permission", permission: "agency.manage" };

/** Resolve a management policy against the current role. Fail-closed: an
 *  unresolved ("") role never passes a role/permission gate. */
export function canManage(policy: ManagePolicy, role: string): boolean {
  switch (policy.kind) {
    case "member":
      return Boolean(role);
    case "role":
      return (policy.roles as readonly string[]).includes(role);
    case "permission":
      return hasPermission(role, policy.permission);
  }
}

/** Per-entity management policies (create + edit share the same policy today). */
export const MANAGE_POLICIES: Record<ReferenceEntityKey, ManagePolicy> = {
  board_type: OWNER_MANAGER,
  rate_type: OWNER_MANAGER,
  payment_method: OWNER_MANAGER,
  market: OWNER_MANAGER,
  segment_group: OWNER_MANAGER,
  segment: OWNER_MANAGER,
  source_code: OWNER_MANAGER,
  channel: OWNER_MANAGER,
  department_group: OWNER_MANAGER,
  department: OWNER_MANAGER,
  revenue_code: OWNER_MANAGER,
  tax_rate: OWNER_MANAGER,
  reason: OWNER_MANAGER,
  cancellation_rule: OWNER_MANAGER,
  agency: AGENCY_MANAGE,
};

const active = { name: "is_active", labelKey: "active", type: "checkbox", defaultValue: true } as const;

export const REFERENCE_ENTITIES: Record<ReferenceEntityKey, ReferenceEntityDescriptor> = {
  board_type: {
    key: "board_type",
    table: "board_types",
    labelKey: "board_type",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      { name: "description", labelKey: "description", type: "textarea", wide: true },
      active,
    ],
  },
  rate_type: {
    key: "rate_type",
    table: "rate_types",
    labelKey: "rate_type",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      { name: "currency", labelKey: "currency", type: "text", required: true, placeholder: "EUR" },
      { name: "description", labelKey: "description", type: "textarea", wide: true },
      { name: "is_default", labelKey: "isDefault", type: "checkbox" },
      active,
    ],
  },
  payment_method: {
    key: "payment_method",
    table: "payment_methods",
    labelKey: "payment_method",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: false,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      {
        name: "kind",
        labelKey: "kind",
        type: "select",
        required: true,
        choices: [
          { value: "cash", labelKey: "paymentKind_cash" },
          { value: "card", labelKey: "paymentKind_card" },
          { value: "bank_transfer", labelKey: "paymentKind_bank_transfer" },
          { value: "online", labelKey: "paymentKind_online" },
        ],
      },
      { name: "sort_order", labelKey: "sortOrder", type: "number" },
      active,
    ],
  },
  market: {
    key: "market",
    table: "markets",
    labelKey: "market",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      { name: "description", labelKey: "description", type: "textarea", wide: true },
      active,
    ],
  },
  segment_group: {
    key: "segment_group",
    table: "segment_groups",
    labelKey: "segment_group",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "name", labelKey: "name", type: "text", required: true, wide: true },
      active,
    ],
  },
  segment: {
    key: "segment",
    table: "segments",
    labelKey: "segment",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      // Preserving the segment→group relation is an explicit acceptance rule.
      { name: "segment_group_id", labelKey: "segmentGroup", type: "reference", referenceKey: "segment_group", wide: true },
      active,
    ],
  },
  source_code: {
    key: "source_code",
    table: "source_codes",
    labelKey: "source_code",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      // Preserving the source category is an explicit acceptance rule.
      {
        name: "category",
        labelKey: "category",
        type: "select",
        required: true,
        choices: [
          { value: "direct", labelKey: "sourceCat_direct" },
          { value: "agency", labelKey: "sourceCat_agency" },
          { value: "ota", labelKey: "sourceCat_ota" },
          { value: "walk_in", labelKey: "sourceCat_walk_in" },
          { value: "corporate", labelKey: "sourceCat_corporate" },
          { value: "other", labelKey: "sourceCat_other" },
        ],
      },
      active,
    ],
  },
  channel: {
    key: "channel",
    table: "channels",
    labelKey: "channel",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "name", labelKey: "name", type: "text", required: true },
      { name: "channel_type", labelKey: "channelType", type: "text", required: true },
      { name: "agency_id", labelKey: "agency", type: "reference", referenceKey: "agency", wide: true },
      active,
    ],
  },
  department_group: {
    key: "department_group",
    table: "department_groups",
    labelKey: "department_group",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "name", labelKey: "name", type: "text", required: true, wide: true },
      active,
    ],
  },
  department: {
    key: "department",
    table: "departments",
    labelKey: "department",
    listMode: "small",
    editorType: "medium",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      {
        name: "type",
        labelKey: "type",
        type: "select",
        required: true,
        choices: [
          { value: "revenue", labelKey: "deptType_revenue" },
          { value: "payment", labelKey: "deptType_payment" },
          { value: "operational", labelKey: "deptType_operational" },
        ],
      },
      { name: "department_group_id", labelKey: "departmentGroup", type: "reference", referenceKey: "department_group" },
      active,
    ],
  },
  revenue_code: {
    key: "revenue_code",
    table: "revenue_codes",
    labelKey: "revenue_code",
    listMode: "small",
    editorType: "medium",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      {
        name: "kind",
        labelKey: "kind",
        type: "select",
        required: true,
        choices: [
          { value: "accommodation", labelKey: "revKind_accommodation" },
          { value: "food", labelKey: "revKind_food" },
          { value: "beverage", labelKey: "revKind_beverage" },
          { value: "extra", labelKey: "revKind_extra" },
          { value: "city_tax", labelKey: "revKind_city_tax" },
          { value: "payment", labelKey: "revKind_payment" },
          { value: "refund", labelKey: "revKind_refund" },
        ],
      },
      { name: "department_id", labelKey: "department", type: "reference", referenceKey: "department" },
      { name: "tax_rate_id", labelKey: "taxRate", type: "reference", referenceKey: "tax_rate" },
      active,
    ],
  },
  tax_rate: {
    key: "tax_rate",
    table: "tax_rates",
    labelKey: "tax_rate",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: false,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "name", labelKey: "name", type: "text", required: true },
      { name: "rate_percent", labelKey: "ratePercent", type: "percent", required: true },
      {
        name: "kind",
        labelKey: "kind",
        type: "select",
        required: true,
        choices: [
          { value: "accommodation", labelKey: "taxKind_accommodation" },
          { value: "food", labelKey: "taxKind_food" },
          { value: "other", labelKey: "taxKind_other" },
          { value: "city_tax", labelKey: "taxKind_city_tax" },
        ],
      },
      active,
    ],
  },
  reason: {
    key: "reason",
    table: "reasons",
    labelKey: "reason",
    listMode: "small",
    editorType: "simple",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      {
        name: "reason_type",
        labelKey: "reasonType",
        type: "select",
        required: true,
        choices: [
          { value: "cancellation", labelKey: "reasonType_cancellation" },
          { value: "room_change", labelKey: "reasonType_room_change" },
          { value: "upgrade", labelKey: "reasonType_upgrade" },
          { value: "downgrade", labelKey: "reasonType_downgrade" },
          { value: "late_checkout", labelKey: "reasonType_late_checkout" },
          { value: "early_checkout", labelKey: "reasonType_early_checkout" },
          { value: "no_show", labelKey: "reasonType_no_show" },
          { value: "queue", labelKey: "reasonType_queue" },
          { value: "discount", labelKey: "reasonType_discount" },
          { value: "other", labelKey: "reasonType_other" },
        ],
      },
      active,
    ],
  },
  cancellation_rule: {
    key: "cancellation_rule",
    table: "cancellation_rules",
    labelKey: "cancellation_rule",
    listMode: "small",
    editorType: "medium",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: null,
    editPermission: null,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      { name: "days_before_arrival", labelKey: "daysBeforeArrival", type: "number" },
      {
        name: "penalty_type",
        labelKey: "penaltyType",
        type: "select",
        required: true,
        choices: [
          { value: "none", labelKey: "penalty_none" },
          { value: "first_night", labelKey: "penalty_first_night" },
          { value: "percentage", labelKey: "penalty_percentage" },
          { value: "full", labelKey: "penalty_full" },
          { value: "fixed", labelKey: "penalty_fixed" },
        ],
      },
      { name: "penalty_value", labelKey: "penaltyValue", type: "number" },
      { name: "description", labelKey: "description", type: "textarea", wide: true },
      active,
    ],
  },
  agency: {
    key: "agency",
    table: "agencies",
    labelKey: "agency",
    listMode: "search",
    editorType: "sheet",
    supportsCreate: true,
    supportsEdit: true,
    supportsDeactivate: true,
    createPermission: "agency.manage",
    editPermission: "agency.manage",
    // Opens the agencies section of Settings (a param the page honours). The
    // #agency-<id> anchor lets the list scroll to the row when present; the base
    // section route works regardless, so no ignored query param is emitted.
    fullCardRoute: (id) => `/settings?section=agencies#agency-${id}`,
    fields: [
      { name: "code", labelKey: "code", type: "code", required: true },
      { name: "name", labelKey: "name", type: "text", required: true },
      {
        name: "type",
        labelKey: "type",
        type: "select",
        required: true,
        choices: [
          { value: "agency", labelKey: "agencyType_agency" },
          { value: "company", labelKey: "agencyType_company" },
          { value: "tour_operator", labelKey: "agencyType_tour_operator" },
          { value: "ota", labelKey: "agencyType_ota" },
        ],
      },
      { name: "contact_person", labelKey: "contactPerson", type: "text" },
      { name: "email", labelKey: "email", type: "text" },
      { name: "phone", labelKey: "phone", type: "text" },
      { name: "commission_percent", labelKey: "commissionPercent", type: "percent" },
      { name: "notes", labelKey: "notes", type: "textarea", wide: true },
      active,
    ],
  },
};

/**
 * Closed relationship map: for every column that references ANOTHER managed
 * entity, the target entity key. The server uses this to validate — against the
 * closed registry table, never a client-supplied name — that a submitted
 * reference id exists AND belongs to the current hotel. Independent of which
 * editor renders the column, so a client cannot smuggle a cross-hotel id
 * through an FK the compact editor never shows.
 */
export const REFERENCE_RELATIONSHIPS: Partial<
  Record<ReferenceEntityKey, Record<string, ReferenceEntityKey>>
> = {
  segment: { segment_group_id: "segment_group" },
  channel: { agency_id: "agency" },
  department: { department_group_id: "department_group", default_revenue_code_id: "revenue_code" },
  revenue_code: { department_id: "department", tax_rate_id: "tax_rate" },
  agency: { default_rate_type_id: "rate_type" },
};

/** All entity keys, handy for exhaustiveness tests. */
export const REFERENCE_ENTITY_KEYS = Object.keys(REFERENCE_ENTITIES) as ReferenceEntityKey[];

/** Narrow an arbitrary browser-supplied string to a known entity key. */
export function isReferenceEntityKey(value: unknown): value is ReferenceEntityKey {
  return typeof value === "string" && value in REFERENCE_ENTITIES;
}

/** Lookup with a clear throw for programming errors (never user-facing). */
export function referenceEntity(key: ReferenceEntityKey): ReferenceEntityDescriptor {
  const descriptor = REFERENCE_ENTITIES[key];
  if (!descriptor) throw new Error(`Unknown reference entity: ${key}`);
  return descriptor;
}

/** The full-card route for an entity, or null when it has no full card. */
export function fullCardRouteFor(key: ReferenceEntityKey, id: string): string | null {
  return REFERENCE_ENTITIES[key].fullCardRoute?.(id) ?? null;
}
