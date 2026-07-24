// Contract child-price matrix: age-band + ordinal classification and per-child
// charge. This is where the resolver can EXPLAIN which child was classified
// into which age band, which ordinal rule applied, and why a child was free or
// charged — never a single generic "child amount".

import type { AgeBand } from "@/lib/rate-engine/types";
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
    if (!ageBand) throw new Error(`No age band matches child age ${age}.`);
    return { age, ordinal: index + 1, ageBand };
  });
}

type ChildRuleContext = {
  adults: number;
  ratePlanId?: string | null;
  roomTypeId?: string | null;
  boardTypeId?: string | null;
};

function ruleScopeMatches(rule: ContractChildRule, ctx: ChildRuleContext): boolean {
  if (rule.ratePlanId && ctx.ratePlanId && rule.ratePlanId !== ctx.ratePlanId) return false;
  if (rule.roomTypeId && ctx.roomTypeId && rule.roomTypeId !== ctx.roomTypeId) return false;
  if (rule.boardTypeId && ctx.boardTypeId && rule.boardTypeId !== ctx.boardTypeId) return false;
  return true;
}

function ordinalMatches(rule: ContractChildRule, ordinal: number): boolean {
  if (rule.childOrdinalFrom != null && ordinal < rule.childOrdinalFrom) return false;
  if (rule.childOrdinalTo != null && ordinal > rule.childOrdinalTo) return false;
  return true;
}

/**
 * Pick the single winning child rule for a classified child. Selection is
 * deterministic: age band must match; then scope + ordinal + single-adult
 * context must be satisfied; then most-specific (ordinal-bounded, then
 * scope-specific) wins, then highest priority, then a stable id tiebreak.
 */
export function resolveChildRule(
  rules: ContractChildRule[],
  child: ClassifiedCommercialChild,
  ctx: ChildRuleContext,
): ContractChildRule | null {
  const eligible = rules.filter((rule) => {
    if (!rule.active) return false;
    if (rule.ageBandId !== child.ageBand.id) return false;
    if (rule.singleAdultContext && ctx.adults !== 1) return false;
    if (!ordinalMatches(rule, child.ordinal)) return false;
    if (!ruleScopeMatches(rule, ctx)) return false;
    return true;
  });
  if (eligible.length === 0) return null;
  const specificity = (rule: ContractChildRule) =>
    (rule.childOrdinalFrom != null || rule.childOrdinalTo != null ? 4 : 0) +
    (rule.singleAdultContext ? 2 : 0) +
    (rule.ratePlanId ? 1 : 0) +
    (rule.roomTypeId ? 1 : 0) +
    (rule.boardTypeId ? 1 : 0);
  return [...eligible].sort(
    (a, b) => specificity(b) - specificity(a) || b.priority - a.priority || a.id.localeCompare(b.id),
  )[0];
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
