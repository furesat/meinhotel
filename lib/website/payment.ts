// Payment architecture for direct bookings.
//
// There is NO payment provider in this PMS yet, so the booking engine does not
// pretend to process money: it models the payment MODE of a booking and what is
// due when. "Pay at hotel" is the only mode a hotel can use without an
// integration; the other modes exist so a PSP (card guarantee, deposit, full
// prepayment) can be plugged in later without touching the booking flow — they
// stay disabled until a hotel enables them AND a provider is wired up.

export const PAYMENT_MODES = ["pay_at_hotel", "card_guarantee", "deposit", "prepaid"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** Modes that can be completed today, without a payment provider. */
export const PAYMENT_MODES_WITHOUT_PROVIDER: PaymentMode[] = ["pay_at_hotel"];

export type PaymentStatus = "due_at_hotel" | "pending" | "authorized" | "partially_paid" | "paid" | "failed";

export function isPaymentMode(value: unknown): value is PaymentMode {
  return typeof value === "string" && (PAYMENT_MODES as readonly string[]).includes(value);
}

/**
 * The modes a tenant may actually offer: what it configured, intersected with
 * what this deployment can honor. Always non-empty — pay at hotel is the floor.
 */
export function availablePaymentModes(
  configured: readonly string[] | null | undefined,
  { providerConfigured = false }: { providerConfigured?: boolean } = {},
): PaymentMode[] {
  const requested = (configured ?? []).filter(isPaymentMode);
  const allowed = requested.filter(
    (mode) => providerConfigured || PAYMENT_MODES_WITHOUT_PROVIDER.includes(mode),
  );
  return allowed.length ? [...new Set(allowed)] : ["pay_at_hotel"];
}

/**
 * Resolve the mode a request may use. A mode the tenant has not enabled is
 * refused rather than silently downgraded, so a guest never believes they paid.
 */
export function resolvePaymentMode(
  requested: unknown,
  available: PaymentMode[],
): { ok: true; mode: PaymentMode } | { ok: false; reason: "unsupported" } {
  if (requested == null || requested === "") return { ok: true, mode: available[0] };
  if (!isPaymentMode(requested) || !available.includes(requested)) return { ok: false, reason: "unsupported" };
  return { ok: true, mode: requested };
}

export type PaymentSplit = { dueNowCents: number; dueAtHotelCents: number; status: PaymentStatus };

/** What the guest owes now vs. at the hotel for a given mode. */
export function paymentSplit(
  totalCents: number,
  mode: PaymentMode,
  { depositPercent = 0 }: { depositPercent?: number } = {},
): PaymentSplit {
  const total = Math.max(0, Math.round(totalCents));
  switch (mode) {
    case "prepaid":
      return { dueNowCents: total, dueAtHotelCents: 0, status: "pending" };
    case "deposit": {
      const percent = Math.min(Math.max(depositPercent, 0), 100);
      const dueNow = Math.round((total * percent) / 100);
      return { dueNowCents: dueNow, dueAtHotelCents: total - dueNow, status: "pending" };
    }
    case "card_guarantee":
      return { dueNowCents: 0, dueAtHotelCents: total, status: "pending" };
    case "pay_at_hotel":
    default:
      return { dueNowCents: 0, dueAtHotelCents: total, status: "due_at_hotel" };
  }
}
