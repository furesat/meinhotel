// Contextual reference-management: shared type surface.
//
// This module is pure and server-safe (no React, no Supabase, no next/*). It is
// imported by the client field components, the entity registry, the structured
// server actions and the unit tests, so the SAME option/result shapes flow end
// to end and the visible label can never drift from the bound id.
//
// Design rule enforced here: the browser never chooses a database table or a
// server action name. It sends an approved `ReferenceEntityKey` (a member of a
// closed union) plus a small map of field values. The server maps the key
// through the typed registry to a table + zod schema + permission. There is no
// generic "update any table supplied by the client" path — see entity-registry.

import type { HotelPermission } from "@/lib/auth/permissions";

/** The closed set of hotel-scoped master entities eligible for contextual
 *  create/edit. Adding a value here is the ONLY way to expose a new entity to
 *  the reference system; the server dispatch is exhaustive over this union. */
export type ReferenceEntityKey =
  | "board_type"
  | "rate_type"
  | "payment_method"
  | "market"
  | "segment_group"
  | "segment"
  | "source_code"
  | "channel"
  | "department_group"
  | "department"
  | "revenue_code"
  | "tax_rate"
  | "reason"
  | "cancellation_rule"
  | "agency";

/** The values a client may submit for an entity (string inputs + booleans). The
 *  server accepts only the columns in the entity's closed editable set. */
export type ReferenceValues = Record<string, string | boolean | null | undefined>;

/** A selectable option as rendered by a picker. `id` + `label` are replaced
 *  atomically so the committed value is always consistent. */
export type ReferenceOption = {
  id: string;
  label: string;
  code?: string | null;
  subtitle?: string | null;
  active?: boolean;
};

/** The structured result every contextual create/update returns. It never
 *  carries raw Postgres / PostgREST text — only safe, mapped codes. */
export type ReferenceMutationResult =
  | { ok: true; option: ReferenceOption }
  | {
      ok: false;
      code: ReferenceErrorCode;
      message: string;
      fieldErrors?: Record<string, string>;
      duplicateCandidates?: Array<{ id: string; label: string; subtitle?: string | null }>;
    };

/** Safe, closed error vocabulary. The UI maps these to localized messages; the
 *  raw driver message is logged server-side only. */
export type ReferenceErrorCode =
  | "validation"
  | "duplicate"
  | "not_found"
  | "cross_hotel"
  | "permission"
  | "conflict"
  | "network"
  | "unknown";

/** How a field renders in the reusable SimpleDefinitionEditor. */
export type EditorFieldType =
  | "text"
  | "code"
  | "textarea"
  | "number"
  | "money"
  | "percent"
  | "checkbox"
  | "select"
  | "reference";

/** One entity-specific field. This drives the editor UI ONLY — the server
 *  validates through the entity's canonical zod schema, never through this
 *  descriptor, so there is exactly one validation path per entity. */
export type EditorFieldDescriptor = {
  /** The form/column name (matches what the settings action already reads). */
  name: string;
  /** Key into the localized `fields` string table. */
  labelKey: string;
  type: EditorFieldType;
  required?: boolean;
  /** For `select`: the fixed enum choices (value + localized label key). */
  choices?: Array<{ value: string; labelKey: string }>;
  /** For `reference`: which other entity supplies the option list at runtime. */
  referenceKey?: ReferenceEntityKey;
  placeholder?: string;
  defaultValue?: string | boolean;
  /** Full-width in the two-column editor grid. */
  wide?: boolean;
};

/** Which editor surface an entity uses (Phase 5 classification). */
export type ReferenceEditorType = "simple" | "medium" | "sheet";

/** The typed descriptor for one entity. Everything the client needs to render
 *  the field and everything the server needs to route the mutation. */
export type ReferenceEntityDescriptor = {
  key: ReferenceEntityKey;
  /** Physical table — SERVER-ONLY. Never serialized to the browser. */
  table: string;
  /** Key into the localized `entities` string table (field + editor titles). */
  labelKey: string;
  /** Small accessible select vs. searchable combobox. */
  listMode: "small" | "search";
  editorType: ReferenceEditorType;
  supportsCreate: boolean;
  supportsEdit: boolean;
  supportsDeactivate: boolean;
  /** Permission required to create; `null` = any authenticated hotel member. */
  createPermission: HotelPermission | null;
  editPermission: HotelPermission | null;
  /** Builds the full-card route for complex entities (agencies, etc.). */
  fullCardRoute?: (id: string) => string;
  /** Entity-specific editor fields (also the columns the handler may write). */
  fields: EditorFieldDescriptor[];
};

/** Localized permission-aware action flags computed for a rendered field. */
export type ReferenceActionAvailability = {
  canCreate: boolean;
  canEdit: boolean;
  canDeactivate: boolean;
  canOpenFullCard: boolean;
};
