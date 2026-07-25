"use server";

// Thin "use server" adapters over the authoritative mutation service
// (server/reference-management/service.ts). These are the ONLY reference
// entry points the browser may call; every one delegates to the same service
// that the Settings adapters use, so there is one create/update/tenancy path.

import {
  serviceCreate,
  serviceGet,
  serviceLoadOption,
  serviceSearch,
  serviceUpdate,
  type LoadOptionResult,
  type ReferenceRecordResult,
  type ReferenceValues,
  type SearchResult,
} from "@/server/reference-management/service";
import type { ReferenceMutationResult } from "@/lib/reference-management/types";

export type { ReferenceValues, ReferenceRecordResult, LoadOptionResult, SearchResult };

/** Create a hotel-scoped master record; returns it as a selectable option. */
export async function createReferenceEntity(
  entityKey: string,
  values: ReferenceValues,
): Promise<ReferenceMutationResult> {
  return serviceCreate(entityKey, values);
}

/** PATCH-safe update of a hotel-scoped master record after ownership re-check. */
export async function updateReferenceEntity(
  entityKey: string,
  id: string,
  values: ReferenceValues,
): Promise<ReferenceMutationResult> {
  return serviceUpdate(entityKey, id, values);
}

/** Load the freshest editable field values for edit prefill. */
export async function getReferenceEntity(entityKey: string, id: string): Promise<ReferenceRecordResult> {
  return serviceGet(entityKey, id);
}

/** Load a single option by id (selected-outside-preload / Refresh). */
export async function loadReferenceOption(entityKey: string, id: string): Promise<LoadOptionResult> {
  return serviceLoadOption(entityKey, id);
}

/** Hotel-scoped, capped, active-first server search for large lists. */
export async function searchReferenceEntity(
  entityKey: string,
  query: string,
  limit?: number,
): Promise<SearchResult> {
  return serviceSearch(entityKey, query, limit);
}
