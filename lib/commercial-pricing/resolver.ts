// The single canonical commercial candidate resolver. Deterministic, pure, and
// server-owned — the selection algorithm lives HERE, never spread across React
// components or ad-hoc server actions.
//
// Selection ladder (task Phase 6.1):
//   1. Explicitly selected valid contract
//   2. Agency default valid contract
//   3. Agency-linked valid contracts (ranked; equal rank+priority => conflict)
//   4. Agency-linked price codes without a specific contract
//   5. Generic/public rate plans (only when permitted)
//   6. No-price result

import { listStayNights } from "@/lib/rate-engine/date-utils";
import type {
  AgencyContractScope,
  CommercialContract,
  CommercialRatePlan,
  CommercialResolverData,
  CommercialResolverInput,
  ResolvedCandidate,
} from "@/lib/commercial-pricing/types";

const ACTIVE_STATUSES = new Set(["approved", "active"]);

function withinRange(date: string, start?: string | null, end?: string | null): boolean {
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

function stayNights(input: CommercialResolverInput): string[] {
  return listStayNights(input.checkIn, input.checkOut);
}

/**
 * Contract-level applicability: status, agency, sales validity (request date),
 * stay validity (every night), market, nationality, rate type. Room type and
 * board are DEFAULTS that feed specificity, not hard gates — the room-type gate
 * is enforced at the period level in night calculation.
 */
export function contractApplies(contract: CommercialContract, input: CommercialResolverInput): boolean {
  if (!ACTIVE_STATUSES.has(contract.status)) return false;
  if (!input.agencyId || contract.agencyId !== input.agencyId) return false;
  if (!withinRange(input.requestDate, contract.salesStart, contract.salesEnd)) return false;
  const nights = stayNights(input);
  if (nights.length === 0) return false;
  for (const date of nights) {
    if (!withinRange(date, contract.stayStart, contract.stayEnd)) return false;
  }
  if (contract.marketId && input.marketId && contract.marketId !== input.marketId) return false;
  if (contract.marketId && !input.marketId) return false;
  if (contract.nationality && input.nationality && contract.nationality !== input.nationality) return false;
  if (contract.nationality && !input.nationality) return false;
  if (contract.rateTypeId && input.rateTypeId && contract.rateTypeId !== input.rateTypeId) return false;
  if (contract.rateTypeId && !input.rateTypeId) return false;
  return true;
}

function scopeRequestValue(scopeType: AgencyContractScope["scopeType"], input: CommercialResolverInput): string | null {
  switch (scopeType) {
    case "agency": return input.agencyId ?? null;
    case "market": return input.marketId ?? null;
    case "nationality": return input.nationality ?? null;
    case "room_type": return input.roomTypeId ?? null;
    case "board": return input.boardTypeId ?? null;
    case "rate_type": return input.rateTypeId ?? null;
    case "source": return input.source ?? null;
    default: return null;
  }
}

function scopeMatches(scope: AgencyContractScope, value: string): boolean {
  const ref = scope.scopeType === "nationality" ? scope.refText : scope.refId;
  return ref != null && ref === value;
}

/**
 * Evaluate a contract's normalized include/exclude scopes (review item 10).
 * FAIL-CLOSED: if a scope dimension has include rows but the request omits that
 * dimension, the contract does not apply. Includes require a match; excludes
 * reject a match. Contracts with no scope rows are unaffected.
 */
export function contractScopeAllows(
  scopes: AgencyContractScope[],
  contract: CommercialContract,
  input: CommercialResolverInput,
): boolean {
  const own = scopes.filter((s) => s.contractId === contract.id);
  if (own.length === 0) return true;
  const byType = new Map<string, AgencyContractScope[]>();
  for (const s of own) byType.set(s.scopeType, [...(byType.get(s.scopeType) ?? []), s]);
  for (const [scopeType, group] of byType) {
    const value = scopeRequestValue(scopeType as AgencyContractScope["scopeType"], input);
    const includes = group.filter((s) => s.include);
    const excludes = group.filter((s) => !s.include);
    if (includes.length > 0) {
      if (value == null) return false; // required dimension missing → fail closed
      if (!includes.some((s) => scopeMatches(s, value))) return false;
    }
    if (excludes.length > 0 && value != null && excludes.some((s) => scopeMatches(s, value))) return false;
  }
  return true;
}

const exact = (a: string | null | undefined, b: string | null | undefined) => (a != null && b != null && a === b ? 1 : 0);

/**
 * Ranking key, most-significant dimension first (task 6.1):
 * room type → board → rate type → market → nationality → channel/source →
 * priority → active-over-approved. Compared lexicographically, descending.
 * (Exact agency is guaranteed by applicability, so it is not part of the key.)
 */
export function contractRankKey(contract: CommercialContract, input: CommercialResolverInput): number[] {
  return [
    exact(contract.defaultRoomTypeId, input.roomTypeId),
    exact(contract.defaultBoardTypeId, input.boardTypeId),
    exact(contract.rateTypeId, input.rateTypeId),
    exact(contract.marketId, input.marketId),
    exact(contract.nationality, input.nationality),
    0, // channel/source — not modeled on contracts yet; reserved slot
    contract.priority,
    contract.status === "active" ? 2 : 1,
  ];
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function agencyLinkActive(
  data: CommercialResolverData,
  ratePlanId: string,
  agencyId: string,
  onDate: string,
): { isDefault: boolean; priority: number } | null {
  const link = data.ratePlanAgencies.find(
    (l) =>
      l.ratePlanId === ratePlanId &&
      l.agencyId === agencyId &&
      l.active &&
      withinRange(onDate, l.validFrom, l.validTo),
  );
  return link ? { isDefault: link.isDefault, priority: link.priority } : null;
}

function planHasAnyAgencyLink(data: CommercialResolverData, ratePlanId: string): boolean {
  return (
    data.ratePlanAgencies.some((l) => l.ratePlanId === ratePlanId && l.active) ||
    data.ratePlans.some((p) => p.id === ratePlanId && p.agencyId)
  );
}

function resolveAgencyLinkedPlan(input: CommercialResolverInput, data: CommercialResolverData): CommercialRatePlan | null {
  if (!input.agencyId) return null;
  const candidates = data.ratePlans
    .filter((p) => p.active)
    .map((p) => ({ plan: p, link: agencyLinkActive(data, p.id, input.agencyId as string, input.requestDate) }))
    .filter((x) => x.link !== null) as { plan: CommercialRatePlan; link: { isDefault: boolean; priority: number } }[];
  if (input.explicitRatePlanId) {
    const explicitHit = candidates.find((x) => x.plan.id === input.explicitRatePlanId);
    if (explicitHit) return explicitHit.plan;
  }
  return (
    candidates.sort(
      (a, b) =>
        Number(b.link.isDefault) - Number(a.link.isDefault) ||
        b.link.priority - a.link.priority ||
        a.plan.code.localeCompare(b.plan.code),
    )[0]?.plan ?? null
  );
}

function resolvePublicPlan(input: CommercialResolverInput, data: CommercialResolverData): CommercialRatePlan | null {
  const publicPlans = data.ratePlans.filter(
    (p) => p.active && p.b2cVisible && !planHasAnyAgencyLink(data, p.id),
  );
  if (input.explicitRatePlanId) {
    const explicitHit = publicPlans.find((p) => p.id === input.explicitRatePlanId);
    if (explicitHit) return explicitHit;
  }
  // A plan without daily rates for the stay cannot price it, so a plan that has
  // them goes first. Without loaded rates the order stays by code.
  const nights = listStayNights(input.checkIn, input.checkOut);
  const priced = (plan: CommercialRatePlan) => {
    const dates = new Set((data.rateEngineByPlanId?.[plan.id]?.rateCalendar ?? []).map((row) => row.date));
    return nights.every((night) => dates.has(night));
  };
  return [...publicPlans].sort((a, b) => Number(priced(b)) - Number(priced(a)) || a.code.localeCompare(b.code))[0] ?? null;
}

/** Validate an explicitly chosen price code: it must exist, be active, and be
 *  usable in this context (an agency-private plan needs an active link to the
 *  request's agency; a public plan is usable as an explicit choice). */
function resolveExplicitRatePlan(input: CommercialResolverInput, data: CommercialResolverData): CommercialRatePlan | null {
  const plan = data.ratePlans.find((p) => p.id === input.explicitRatePlanId);
  if (!plan || !plan.active) return null;
  if (planHasAnyAgencyLink(data, plan.id)) {
    if (!input.agencyId) return null;
    return agencyLinkActive(data, plan.id, input.agencyId, input.requestDate) ? plan : null;
  }
  return plan; // public plan — an explicit choice is allowed
}

export function resolveCommercialCandidate(
  input: CommercialResolverInput,
  data: CommercialResolverData,
): ResolvedCandidate {
  const scopes = data.contractScopes ?? [];
  const applicable = data.contracts.filter((c) => contractApplies(c, input) && contractScopeAllows(scopes, c, input));

  // Tier 1 — explicit contract. An explicit selection is authoritative: if it is
  // invalid/inactive/out-of-date/incompatible we STOP, never silently fall
  // through to a different contract or a public plan (review item 9).
  if (input.explicitContractId) {
    const hit = applicable.find((c) => c.id === input.explicitContractId);
    if (hit) return { kind: "contract", tier: 1, reason: "explicit_contract", contract: hit };
    return { kind: "invalid_selection", selection: "contract", reason: "explicit_contract_not_applicable" };
  }

  // Explicit price code (without an explicit contract) is likewise authoritative.
  if (input.explicitRatePlanId) {
    const plan = resolveExplicitRatePlan(input, data);
    if (plan) return { kind: "rate_plan", tier: 1, reason: "explicit_rate_plan", ratePlan: plan };
    return { kind: "invalid_selection", selection: "rate_plan", reason: "explicit_rate_plan_not_applicable" };
  }

  // Tier 2 — agency default valid contract.
  const defaultContractId = data.agencyDefaults?.defaultContractId ?? null;
  if (defaultContractId) {
    const hit = applicable.find((c) => c.id === defaultContractId);
    if (hit) return { kind: "contract", tier: 2, reason: "agency_default_contract", contract: hit };
  }

  // Tier 3 — rank agency-linked contracts; equal rank+priority => conflict.
  if (applicable.length > 0) {
    const keyed = applicable
      .map((contract) => ({ contract, key: contractRankKey(contract, input) }))
      .sort((a, b) => -compareKeys(a.key, b.key) || a.contract.contractCode.localeCompare(b.contract.contractCode));
    const top = keyed[0];
    const ties = keyed.filter((k) => compareKeys(k.key, top.key) === 0);
    if (ties.length > 1) return { kind: "conflict", contracts: ties.map((t) => t.contract) };
    return { kind: "contract", tier: 3, reason: "agency_linked_contract", contract: top.contract };
  }

  // Tier 4 — agency-linked price code without a specific contract.
  const linkedPlan = resolveAgencyLinkedPlan(input, data);
  if (linkedPlan) return { kind: "rate_plan", tier: 4, reason: "agency_linked_rate_plan", ratePlan: linkedPlan };

  // Tier 5 — generic/public plan, only when permitted.
  const publicAllowed = !input.agencyId || input.allowPublicFallback === true || data.agencyDefaults?.allowPublicFallback === true;
  if (publicAllowed) {
    const publicPlan = resolvePublicPlan(input, data);
    if (publicPlan) return { kind: "rate_plan", tier: 5, reason: "generic_public_plan", ratePlan: publicPlan };
  }

  return { kind: "no_price" };
}
