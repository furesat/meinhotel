// Pure PATCH-merge logic for contextual UPDATE — the data-loss fix, extracted so
// it is unit-testable without a database.
//
// The rule: an update writes ONLY the columns the editor actually submitted;
// every omitted column keeps its stored value and is NEVER overwritten with a
// create default. This is what stops a compact editor (which renders only a few
// of an entity's columns) from erasing the fields it does not show.

import type { ReferenceValues } from "@/lib/reference-management/types";

/** Keep only known editable columns that are actually present in `values`. */
export function pickSubmittedColumns(
  editableColumns: readonly string[],
  values: ReferenceValues,
): ReferenceValues {
  const allow = new Set(editableColumns);
  const out: ReferenceValues = {};
  for (const [column, value] of Object.entries(values)) {
    if (allow.has(column)) out[column] = value;
  }
  return out;
}

export type UpdatePlan = {
  /** The complete object (submitted overlaid on existing) for schema validation. */
  merged: Record<string, unknown>;
  /** ONLY the columns to actually write (the submitted, editable ones). */
  writeColumns: string[];
};

/**
 * Build a PATCH plan: submitted columns overlay the existing row for validation,
 * but only the submitted columns are marked for writing. `id`/`hotel_id` are
 * never taken from the submitted values (the caller injects the server-derived
 * hotel_id and record id separately).
 */
export function planUpdate(
  editableColumns: readonly string[],
  existingRow: Record<string, unknown>,
  values: ReferenceValues,
): UpdatePlan {
  const submitted = pickSubmittedColumns(editableColumns, values);
  const writeColumns = Object.keys(submitted).filter((column) => column !== "id" && column !== "hotel_id");
  const merged: Record<string, unknown> = {};
  for (const column of editableColumns) {
    merged[column] = column in submitted ? submitted[column] : existingRow[column];
  }
  return { merged, writeColumns };
}
