// Contract child-price matrix: age-band + ordinal classification and per-child
// charge. This is where the resolver can EXPLAIN which child was classified
// into which age band, which ordinal rule applied, and why a child was free or
// charged — never a single generic "child amount".

import type { AgeBand } from "@/lib/rate-engine/types";
import { CommercialPricingError } from "@/lib/commercial-pricing/errors";
import type {
  ClassifiedCommercialChild,
  ContractChildRule,
} from "@/lib/commercial-pricing/types";

/**
 * Classify children into (age band, ordinal). Ordinal is 1-based order of the
 * child among all children; when `sortByAge` is on, the oldest child is #1
 * (matches "child order determined by age"). Throws only if an age matches no
 * band — the caller decides how to surface that.
 */
export function classifyContractChildren(
  ageBands: AgeBand[],
  ages: number[],
  opts: { sortByAge?: boolean } = {},
): ClassifiedCommercialChild[] {
  const bands = ageBands.filter((b) => b.active !== false).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const ordered = opts.sortByAge ? [...ages].sort((a, b) => b - a) : [...ages];
  return ordered.map((age, index) => {
    const ageBand = bands.find((b) => age >= b.min_age && age <= b.max_age);
    // Typed, translatable error — never leaks the raw age or an internal message.
    if (!ageBand) throw new CommercialPricingError("child_band_missing");
    return { age, ordinal: index + 1, ageBand };
  });
}

export type ChildRuleContext = {
  /** The selected contract's id — a rule from another contract never applies. */
  contractId: string;
  adults: number;
  ratePlanId?: string | null;
  roomTypeId?: string | null;
  boardTypeId?: string | null;
};

/** Deterministic resolution result. `none` means the caller must NOT silently
 *  charge zero — only an explicit `free` rule produces a free child. `conflict`
 *  means two equally-specific, equal-priority rules matched (never an id tiebreak). */
export type ChildRuleResolution =
  | { status: "ok"; rule: ContractChildRule }
  | { status: "conflict"; rules: ContractChildRule[] }
  | { status: "none" };

// Hard scope: a rule that names a dimension only matches when the context has
// exactly that value. Configured scope must NEVER behave as a wildcard just
// because the request omitted the dimension.
function ratePlanScopeOk(rule: ContractChildRule, ctx: ChildRuleContext): boolean {
  return rule.ratePlanId == null || rule.ratePlanId === (ctx.ratePlanId ?? null);
}
function roomScopeOk(rule: ContractChildRule, ctx: ChildRuleContext): boolean {
  return rule.roomTypeId == null || rule.roomTypeId === (ctx.roomTypeId ?? null);
}
function boardScopeOk(rule: ContractChildRule, ctx: ChildRuleContext): boolean {
  return rule.boardTypeId == null || rule.boardTypeId === (ctx.boardTypeId ?? null);
}

function ordinalMatches(rule: ContractChildRule, ordinal: number): boolean {
  if (rule.childOrdinalFrom != null && ordinal < rule.childOrdinalFrom) return false;
  if (rule.childOrdinalTo != null && ordinal > rule.childOrdinalTo) return false;
  return true;
}

/**
 * Resolve the winning child rule for a classified child. Age band must match;
 * the rule must belong to the SAME contract; single-adult context, ordinal and
 * hard scope must be satisfied. The most specific rule wins, then priority; two
 * survivors that tie on both are a `conflict` (never resolved by id).
 */
export function resolveChildRule(
  rules: ContractChildRule[],
  child: ClassifiedCommercialChild,
  ctx: ChildRuleContext,
): ChildRuleResolution {
  const eligible = rules.filter((rule) => {
    if (!rule.active) return false;
    if (rule.contractId !== ctx.contractId) return false;
    if (rule.ageBandId !== child.ageBand.id) return false;
    if (rule.singleAdultContext && ctx.adults !== 1) return false;
    if (!ordinalMatches(rule, child.ordinal)) return false;
    if (!ratePlanScopeOk(rule, ctx) || !roomScopeOk(rule, ctx) || !boardScopeOk(rule, ctx)) return false;
    return true;
  });
  if (eligible.length === 0) return { status: "none" };
  const specificity = (rule: ContractChildRule) =>
    (rule.childOrdinalFrom != null || rule.childOrdinalTo != null ? 4 : 0) +
    (rule.singleAdultContext ? 2 : 0) +
    (rule.ratePlanId ? 1 : 0) +
    (rule.roomTypeId ? 1 : 0) +
    (rule.boardTypeId ? 1 : 0);
  const ranked = [...eligible].sort((a, b) => specificity(b) - specificity(a) || b.priority - a.priority);
  const top = ranked[0];
  const tied = ranked.filter((r) => specificity(r) === specificity(top) && r.priority === top.priority);
  if (tied.length > 1) return { status: "conflict", rules: tied };
  return { status: "ok", rule: top };
}

const pct = (cents: number, percent: number) => Math.round((cents * percent) / 100);

/**
 * Compute the nightly (or per-stay, caller-scaled) charge for one child under a
 * resolved rule. `baseCents` = the occupancy base for the night;
 * `adultUnitCents` = the marginal adult reference (extra-adult price) used by
 * percent_of_adult. Returns 0 for a free/meal-only-with-no-value child.
 */
export function childChargeCents(
  rule: ContractChildRule | null,
  refs: { baseCents: number; adultUnitCents: number },
): number {
  if (!rule) return 0;
  switch (rule.pricingKind) {
    case "free":
      return 0;
    case "fixed":
    case "meal_only":
      return Math.max(0, rule.valueCents);
    case "percent_of_base":
      return Math.max(0, pct(refs.baseCents, rule.percentage));
    case "percent_of_adult":
      return Math.max(0, pct(refs.adultUnitCents, rule.percentage));
    default:
      return 0;
  }
}
