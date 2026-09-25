// Cashier report & cash-drawer closing ("kasa kapanışı").
//
// A front-desk shift ends with the cashier counting the drawer. The system
// knows what SHOULD be there: the opening float plus every cash payment the
// cashier took minus every cash refund they paid out that day. The difference
// between that and the counted amount is the over/short the manager reviews.
//
// Everything is per currency — a EUR and a TRY payment are never added up —
// and per hotel-local day, so a payment at 23:59 in Istanbul is not filed on
// the next day because the database stores UTC.

export const PAYMENT_METHODS = ["cash", "card", "bank_transfer", "online"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type CashierPayment = {
  id: string;
  type: "charge" | "refund" | string;
  method: string;
  amount_cents: number;
  currency: string;
  paid_at: string;
  created_by: string | null;
};

export type MethodTotals = { chargesCents: number; refundsCents: number; netCents: number; count: number };

export type CurrencyTotals = {
  currency: string;
  byMethod: Record<string, MethodTotals>;
  netCents: number;
  /** Net cash only — what should have entered the drawer. */
  cashNetCents: number;
};

export type CashierSummary = {
  cashierId: string | null;
  currencies: CurrencyTotals[];
  count: number;
};

/** Offset (ms) of `timeZone` from UTC at the given instant. */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - instant;
}

/** The UTC instant of local midnight at the start of `date` in `timeZone`. */
export function zonedMidnightUtc(date: string, timeZone: string): Date {
  const guess = Date.parse(`${date}T00:00:00Z`);
  try {
    let result = guess - zoneOffsetMs(guess, timeZone);
    // Second pass settles DST transitions that fall near midnight.
    result = guess - zoneOffsetMs(result, timeZone);
    return new Date(result);
  } catch {
    return new Date(guess);
  }
}

/** Half-open UTC window [start, end) covering the hotel-local day `date`. */
export function hotelDayWindow(date: string, timeZone: string): { start: string; end: string } {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    start: zonedMidnightUtc(date, timeZone).toISOString(),
    end: zonedMidnightUtc(next.toISOString().slice(0, 10), timeZone).toISOString(),
  };
}

function emptyTotals(): MethodTotals {
  return { chargesCents: 0, refundsCents: 0, netCents: 0, count: 0 };
}

function currencyTotals(payments: CashierPayment[], currency: string): CurrencyTotals {
  const byMethod: Record<string, MethodTotals> = {};
  for (const method of PAYMENT_METHODS) byMethod[method] = emptyTotals();
  for (const p of payments) {
    const totals = (byMethod[p.method] ??= emptyTotals());
    const amount = Math.round(Number(p.amount_cents) || 0);
    if (p.type === "refund") totals.refundsCents += amount;
    else totals.chargesCents += amount;
    totals.netCents = totals.chargesCents - totals.refundsCents;
    totals.count += 1;
  }
  const netCents = Object.values(byMethod).reduce((sum, t) => sum + t.netCents, 0);
  return { currency, byMethod, netCents, cashNetCents: byMethod.cash.netCents };
}

/** Totals per cashier → per currency → per method. Unknown cashier = null (legacy rows). */
export function summarizeByCashier(payments: CashierPayment[]): CashierSummary[] {
  const byCashier = new Map<string | null, CashierPayment[]>();
  for (const p of payments) {
    const key = p.created_by ?? null;
    byCashier.set(key, [...(byCashier.get(key) ?? []), p]);
  }
  return [...byCashier.entries()]
    .map(([cashierId, rows]) => {
      const currencies = [...new Set(rows.map((r) => r.currency))].sort();
      return {
        cashierId,
        count: rows.length,
        currencies: currencies.map((c) => currencyTotals(rows.filter((r) => r.currency === c), c)),
      };
    })
    .sort((a, b) => (a.cashierId === null ? 1 : b.cashierId === null ? -1 : b.count - a.count));
}

/** Whole-day totals across all cashiers, per currency. */
export function summarizeDay(payments: CashierPayment[]): CurrencyTotals[] {
  const currencies = [...new Set(payments.map((p) => p.currency))].sort();
  return currencies.map((c) => currencyTotals(payments.filter((p) => p.currency === c), c));
}

export type ClosingInput = { openingFloatCents: number; expectedCashNetCents: number; countedCashCents: number };

/** Expected drawer and over (+) / short (−) against the counted amount. */
export function closingDifference(input: ClosingInput): { expectedDrawerCents: number; differenceCents: number } {
  const expectedDrawerCents = Math.round(input.openingFloatCents) + Math.round(input.expectedCashNetCents);
  return { expectedDrawerCents, differenceCents: Math.round(input.countedCashCents) - expectedDrawerCents };
}

/** Parse a money field typed by a cashier ("1.234,50", "1234.5", "12") into cents. */
export function parseMoneyInput(value: string): number | null {
  const raw = value.trim().replace(/\s/g, "");
  if (!raw) return null;
  // The last "," or "." with 1–2 trailing digits is the decimal separator.
  const match = /^(-?[\d.,]*?)(?:[.,](\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  const whole = match[1].replace(/[.,]/g, "");
  if (whole && !/^-?\d+$/.test(whole)) return null;
  const cents = (match[2] ?? "").padEnd(2, "0");
  const n = Number(`${whole || "0"}.${cents || "00"}`);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
