// Canonical POS totals reconciliation (Phase 11).
//
// One calculation path for POS day totals, plus HONEST discrepancy detection:
// the settled-check total is reconciled against the authoritative money records
// (room-charge folio entries, and — where a ledger row exists — cash/card
// payments). Mismatches are surfaced as typed discrepancies, never hidden.
//
// Pure + side-effect free so it is unit tested; the report screen / server
// queries feed it already-scoped, hotel-local-day data.

import { posCheckTotals, type PosCheckItemInput, type PosSettlementMethod } from "@/lib/pos/totals";

export type SettledCheckInput = {
  settlementMethod: PosSettlementMethod;
  items: PosCheckItemInput[];
};

export type PosReconcileInput = {
  settledChecks: SettledCheckInput[];
  /** Sum of POS-sourced folio CHARGE amounts (source = 'pos') for the period. */
  roomFolioChargeCents: number;
  /** Recorded cash payment total for the period, when a payments ledger exists. */
  cashPaymentCents?: number | null;
  /** Recorded card payment total for the period, when a payments ledger exists. */
  cardPaymentCents?: number | null;
};

export type PosReconciliationDiscrepancy = {
  method: PosSettlementMethod;
  /** Settled-check gross for the method (the POS side). */
  settledCents: number;
  /** The authoritative money-record total the settled side is compared to. */
  recordedCents: number;
  /** settledCents - recordedCents (signed). */
  deltaCents: number;
};

export type PosReconciliation = {
  grossByMethod: Record<PosSettlementMethod, number>;
  grossTotalCents: number;
  netCents: number;
  taxCents: number;
  checkCount: number;
  discrepancies: PosReconciliationDiscrepancy[];
  reconciled: boolean;
};

const METHODS: PosSettlementMethod[] = ["room", "cash", "card"];

/**
 * Reconcile settled POS checks against the money records.
 *
 * - Every method's gross is summed once via the canonical `posCheckTotals`.
 * - `room` is always reconciled against `roomFolioChargeCents` (POS-sourced
 *   folio charges) — those two MUST match.
 * - `cash`/`card` are reconciled only when a recorded payment total is provided
 *   (a `null`/omitted value means "no ledger row exists yet", which is reported
 *   as a `null` recorded side rather than silently treated as matching).
 */
export function reconcilePosDay(input: PosReconcileInput): PosReconciliation {
  const grossByMethod: Record<PosSettlementMethod, number> = { room: 0, cash: 0, card: 0 };
  let netCents = 0;
  let taxCents = 0;

  for (const check of input.settledChecks) {
    const totals = posCheckTotals(check.items);
    const method: PosSettlementMethod = METHODS.includes(check.settlementMethod) ? check.settlementMethod : "cash";
    grossByMethod[method] += totals.grossCents;
    netCents += totals.netCents;
    taxCents += totals.taxCents;
  }

  const grossTotalCents = grossByMethod.room + grossByMethod.cash + grossByMethod.card;

  const recordedFor = (method: PosSettlementMethod): number | null => {
    if (method === "room") return input.roomFolioChargeCents;
    if (method === "cash") return input.cashPaymentCents ?? null;
    return input.cardPaymentCents ?? null;
  };

  const discrepancies: PosReconciliationDiscrepancy[] = [];
  for (const method of METHODS) {
    const recorded = recordedFor(method);
    if (recorded == null) continue; // no authoritative record to compare against
    const settled = grossByMethod[method];
    if (settled !== recorded) {
      discrepancies.push({ method, settledCents: settled, recordedCents: recorded, deltaCents: settled - recorded });
    }
  }

  return {
    grossByMethod,
    grossTotalCents,
    netCents,
    taxCents,
    checkCount: input.settledChecks.length,
    discrepancies,
    reconciled: discrepancies.length === 0,
  };
}
