// Pure option-list helpers for contextual reference pickers.
//
// These encode the acceptance rules that are easy to get wrong and therefore
// deserve unit tests instead of living inline in a component:
//   - a newly created record is appended AND becomes the selected option;
//   - an edited record keeps its id and refreshes its label/subtitle in place;
//   - active options sort first, but a currently-selected INACTIVE option is
//     never hidden or dropped;
//   - search/local results merge without duplicates and without id/label drift.
//
// No React, no Supabase — safe to import from tests and from the server.

import type { ReferenceOption } from "@/lib/reference-management/types";

/** Insert or replace an option by id, preserving list order (edited rows keep
 *  their position; brand-new rows are appended). Returns a new array. */
export function upsertOption(
  options: readonly ReferenceOption[],
  next: ReferenceOption,
): ReferenceOption[] {
  const index = options.findIndex((option) => option.id === next.id);
  if (index === -1) return [...options, next];
  const copy = options.slice();
  copy[index] = next;
  return copy;
}

/** Remove exact duplicate ids, keeping the FIRST occurrence (search results are
 *  merged local-first so the freshest row already won upstream). */
export function dedupeById(options: readonly ReferenceOption[]): ReferenceOption[] {
  const seen = new Set<string>();
  const out: ReferenceOption[] = [];
  for (const option of options) {
    if (seen.has(option.id)) continue;
    seen.add(option.id);
    out.push(option);
  }
  return out;
}

/**
 * Order for display: active options first (stable within each group), inactive
 * after. The currently-selected id is always retained even when inactive so a
 * saved relation is never silently cleared — it simply carries an "inactive"
 * badge in the UI.
 */
export function sortForDisplay(options: readonly ReferenceOption[]): ReferenceOption[] {
  const withIndex = options.map((option, index) => ({ option, index }));
  withIndex.sort((a, b) => {
    const aActive = a.option.active !== false;
    const bActive = b.option.active !== false;
    if (aActive !== bActive) return aActive ? -1 : 1;
    return a.index - b.index; // stable within group
  });
  return withIndex.map((entry) => entry.option);
}

/**
 * The options a NEW selection may choose from: active options plus the currently
 * selected one (even if inactive). Inactive, non-selected options are hidden
 * from new selection by default (Phase 12).
 */
export function selectableOptions(
  options: readonly ReferenceOption[],
  selectedId?: string | null,
): ReferenceOption[] {
  return sortForDisplay(
    options.filter((option) => option.active !== false || option.id === selectedId),
  );
}

/** The option currently bound to a selected id, or null. */
export function findOption(
  options: readonly ReferenceOption[],
  selectedId?: string | null,
): ReferenceOption | null {
  if (!selectedId) return null;
  return options.find((option) => option.id === selectedId) ?? null;
}

/** True when a selected id resolves to an inactive option (drives the badge). */
export function isSelectedInactive(
  options: readonly ReferenceOption[],
  selectedId?: string | null,
): boolean {
  const option = findOption(options, selectedId);
  return Boolean(option && option.active === false);
}

/** Case-insensitive local filter over label + code + subtitle. */
export function filterOptions(
  options: readonly ReferenceOption[],
  query: string,
  limit = 20,
): ReferenceOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return options.slice(0, limit);
  const out: ReferenceOption[] = [];
  for (const option of options) {
    const haystack = `${option.label} ${option.code ?? ""} ${option.subtitle ?? ""}`.toLowerCase();
    if (haystack.includes(needle)) out.push(option);
    if (out.length >= limit) break;
  }
  return out;
}

/** Compose the visible label from code + name (code first, deduped). */
export function composeLabel(code: string | null | undefined, name: string): string {
  const trimmedCode = (code ?? "").trim();
  const trimmedName = (name ?? "").trim();
  if (trimmedCode && trimmedName && trimmedCode !== trimmedName) return `${trimmedCode} · ${trimmedName}`;
  return trimmedName || trimmedCode;
}

/**
 * Monotonic stale-response guard. A component keeps one guard; each request
 * takes `next()`, and a resolved response is only applied when `isCurrent()`
 * still holds — dropping out-of-order search/refresh responses that would
 * otherwise let a slow older query overwrite a newer one.
 */
export function createStaleGuard() {
  let current = 0;
  return {
    next() {
      current += 1;
      return current;
    },
    isCurrent(id: number) {
      return id === current;
    },
  };
}
