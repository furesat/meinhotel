// Kaution (security deposit) for Ferienwohnungen: what is due, what is held,
// and how a held deposit is settled after departure. Pure.

export const DEPOSIT_METHODS = ["cash", "bank_transfer", "card", "other"] as const;
export type DepositMethod = (typeof DEPOSIT_METHODS)[number];

export type DepositRow = {
  received_cents: number;
  refunded_cents: number;
  withheld_cents: number;
  settled_at: string | null;
};

export type DepositState =
  | { kind: "none" }
  | { kind: "due"; amountCents: number }
  | { kind: "held"; heldCents: number }
  | { kind: "settled"; refundedCents: number; withheldCents: number };

/** Deposit situation of one stay from the Objekt's required amount and the recorded row. */
export function depositState(requiredCents: number | null | undefined, row: DepositRow | null | undefined): DepositState {
  if (row) {
    if (row.settled_at) return { kind: "settled", refundedCents: row.refunded_cents, withheldCents: row.withheld_cents };
    return { kind: "held", heldCents: row.received_cents };
  }
  return requiredCents && requiredCents > 0 ? { kind: "due", amountCents: requiredCents } : { kind: "none" };
}

export type SettlementInput = { receivedCents: number; refundCents: number; withheldCents: number; reason: string };
export type SettlementCheck = { ok: true } | { ok: false; error: "negative" | "exceeds" | "reason" | "incomplete" };

/**
 * A settlement must account for the whole deposit (refund + withheld =
 * received) and a withheld part needs a reason (damage, cleaning, keys …).
 */
export function checkSettlement(input: SettlementInput): SettlementCheck {
  if (input.refundCents < 0 || input.withheldCents < 0) return { ok: false, error: "negative" };
  if (input.refundCents + input.withheldCents > input.receivedCents) return { ok: false, error: "exceeds" };
  if (input.refundCents + input.withheldCents < input.receivedCents) return { ok: false, error: "incomplete" };
  if (input.withheldCents > 0 && !input.reason.trim()) return { ok: false, error: "reason" };
  return { ok: true };
}

/** Held deposits whose stay ended more than `graceDays` ago — the guest is waiting for the money. */
export function overdueRefund(checkOut: string, today: string, graceDays = 7): boolean {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${checkOut}T00:00:00Z`)) / 86_400_000);
  return days > graceDays;
}

/** Bank-transfer reference the guest should use (short, unambiguous). */
export function depositReference(reservationId: string): string {
  return `KAUTION-${reservationId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}
