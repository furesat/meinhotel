// Pure logic for the Quick Posting workflow (/pos).
//
// Quick Posting posts a single hotel charge straight onto an in-house guest
// folio — no tables, no open checks, no cash/card settlement. Everything here is
// side-effect free so it can be unit tested; the server action
// (`server/actions/quick-posting.ts`) owns auth, hotel scoping and the folio
// RPC call, and re-derives every one of these values server-side. The values
// this module computes on the client are DISPLAY-ONLY previews.

/**
 * Manual (free-amount) posting is a management action, gated to the canonical
 * `owner`/`manager` roles. Regular staff, front office and accounting may post
 * PRODUCTS (real, priced catalog items) but never an arbitrary manual amount.
 * Enforced again server-side — never by UI hiding alone. The canonical
 * hotel_members roles are owner/manager/front_office/housekeeping/accounting/
 * staff; there is deliberately NO `admin`/`general_manager` alias here.
 */
export const MANUAL_POSTING_ROLES = ["owner", "manager"] as const;

export function canPostManualAmount(role: string | null | undefined): boolean {
  return typeof role === "string" && (MANUAL_POSTING_ROLES as readonly string[]).includes(role);
}

// ── Numeric bounds (overflow protection for PG integer-cent fields) ──────────
// folio_entries.amount_cents / unit_price_gross_cents are PostgreSQL `integer`
// (int4, max 2,147,483,647). We bound inputs well below that so a resolved line
// total can never overflow: MAX_AMOUNT_CENTS (1e9 = 10,000,000.00) leaves >2x
// headroom, and MAX_QUANTITY (100,000) keeps quantity * unit price finite and
// in range for any realistic product price.
export const MAX_QUANTITY = 100_000;
export const MAX_AMOUNT_CENTS = 1_000_000_000;

export function isQuantityInRange(quantity: number): boolean {
  return Number.isFinite(quantity) && quantity > 0 && quantity <= MAX_QUANTITY;
}

export function isAmountCentsInRange(amountCents: number): boolean {
  return Number.isInteger(amountCents) && amountCents > 0 && amountCents <= MAX_AMOUNT_CENTS;
}

// ── Typed error codes (mapped to TR/DE/EN dictionaries on the client) ────────
// Zod schemas and the server action never return language-specific strings;
// they return one of these stable codes, resolved to a localized message via
// `getQuickPostingStrings(language).errors[code]`.
export type QuickPostingErrorCode =
  | "reservation_invalid"
  | "reservation_not_in_house"
  | "folio_locked"
  | "product_invalid"
  | "revenue_code_invalid"
  | "revenue_code_unavailable"
  | "quantity_invalid"
  | "amount_invalid"
  | "description_required"
  | "idempotency_key_invalid"
  | "idempotency_conflict"
  | "permission_denied"
  | "failed";

const ERROR_CODES = new Set<string>([
  "reservation_invalid",
  "reservation_not_in_house",
  "folio_locked",
  "product_invalid",
  "revenue_code_invalid",
  "revenue_code_unavailable",
  "quantity_invalid",
  "amount_invalid",
  "description_required",
  "idempotency_key_invalid",
  "idempotency_conflict",
  "permission_denied",
  "failed",
]);

/** Narrow an arbitrary string (e.g. a Zod issue message) to a known code. */
export function asQuickPostingErrorCode(value: string | undefined | null): QuickPostingErrorCode {
  return value && ERROR_CODES.has(value) ? (value as QuickPostingErrorCode) : "failed";
}

/**
 * Map a raw folio-RPC error to a typed code WITHOUT echoing the raw text. Only
 * known Postgres/AppError markers are matched; anything else is the generic
 * `failed`. The pre-RPC server checks already surface the specific validation
 * codes, so the markers left to see here are mostly lock/permission/idempotency.
 */
export function mapRpcErrorToQuickPostingCode(raw: string): QuickPostingErrorCode {
  if (/folio_idempotency_conflict/i.test(raw)) return "idempotency_conflict";
  if (/folio_idempotency_key_required/i.test(raw)) return "idempotency_key_invalid";
  if (/folio_locked/i.test(raw)) return "folio_locked";
  if (/financial_transaction_forbidden|role_not_allowed|permission_denied|42501/i.test(raw)) return "permission_denied";
  return "failed";
}

// ── Reservation eligibility ────────────────────────────────────────────────

export type PostingReservationStatus = {
  status?: string | null;
  folio_locked?: boolean | null;
};

/**
 * Default Quick Posting list: ONLY in-house guests. Confirmed future
 * reservations are intentionally excluded — you post to a folio of a guest who
 * has checked in.
 */
export function isReservationEligible(reservation: PostingReservationStatus): boolean {
  return reservation.status === "checked_in";
}

/** A locked folio is never postable, even if the guest is in-house. The RPC is
 *  still the source of truth (it re-reads the lock FOR UPDATE); this mirrors it
 *  so the UI can disable the option and explain why. */
export function isReservationPostable(reservation: PostingReservationStatus): boolean {
  return isReservationEligible(reservation) && !reservation.folio_locked;
}

/** Keep only in-house reservations for the default selector. */
export function filterEligibleReservations<T extends PostingReservationStatus>(rows: T[]): T[] {
  return rows.filter(isReservationEligible);
}

export type ReservationSearchFields = {
  roomNumber?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  companyName?: string | null;
};

/**
 * Search a reservation option by room number, guest first name, guest last name
 * or company name (case-insensitive, Turkish-aware). An empty query matches all.
 */
export function matchesReservationQuery(reservation: ReservationSearchFields, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("tr");
  if (!q) return true;
  return [reservation.roomNumber, reservation.firstName, reservation.lastName, reservation.companyName].some(
    (value) => (value ?? "").toString().toLocaleLowerCase("tr").includes(q),
  );
}

// ── Revenue-code eligibility (server-authoritative) ─────────────────────────

export type RevenueCodeEligibility = {
  is_active?: boolean | null;
  posts_to_folio?: boolean | null;
};

/**
 * A revenue code may back a posting only when it is active AND allowed to post
 * to a folio. The UI filters on the same rule, but the server re-checks this on
 * the reloaded row — a tampered request cannot select an inactive/non-postable
 * (but same-hotel) code.
 */
export function isRevenueCodePostable(revenueCode: RevenueCodeEligibility): boolean {
  return revenueCode.is_active === true && revenueCode.posts_to_folio === true;
}

// ── Product posting resolution (server-authoritative) ───────────────────────

export type QuickPostingProduct = {
  id: string;
  code?: string | null;
  name?: string | null;
  unit_price_gross_cents?: number | null;
  price_gross_cents?: number | null;
  department_id?: string | null;
  revenue_code_id?: string | null;
  // The nested revenue code carries the fallback department and the tax rate.
  revenue_codes?: {
    department_id?: string | null;
    tax_rates?: { rate_percent?: number | null } | null;
  } | null;
};

export type ResolvedProductPosting = {
  unitPriceGrossCents: number;
  quantity: number;
  amountCents: number;
  taxRatePercent: number;
  departmentId: string | null;
  revenueCodeId: string | null;
  description: string;
};

const productPrice = (product: QuickPostingProduct): number =>
  Number(product.price_gross_cents ?? product.unit_price_gross_cents ?? 0);

/**
 * Resolve price, tax, department, revenue code and description STRICTLY from the
 * (hotel-scoped) product row — the client only supplies a product id and a
 * quantity, never a price/tax/department/revenue code. Mirrors the derivation
 * inside `create_product_folio_charge` so the preview matches the folio entry.
 */
export function resolveProductPosting(product: QuickPostingProduct, quantity: number): ResolvedProductPosting {
  const unitPriceGrossCents = productPrice(product);
  const revenueCode = product.revenue_codes ?? null;
  const description = [product.code, product.name].filter(Boolean).join(" · ") || (product.name ?? "");
  return {
    unitPriceGrossCents,
    quantity,
    amountCents: Math.round(unitPriceGrossCents * quantity),
    taxRatePercent: Number(revenueCode?.tax_rates?.rate_percent ?? 0),
    departmentId: product.department_id ?? revenueCode?.department_id ?? null,
    revenueCodeId: product.revenue_code_id ?? null,
    description,
  };
}

// ── Manual posting resolution (server-authoritative) ────────────────────────

export type QuickPostingRevenueCode = {
  id: string;
  code?: string | null;
  name?: string | null;
  department_id?: string | null;
  tax_rates?: { rate_percent?: number | null } | null;
};

export type ResolvedManualPosting = {
  departmentId: string | null;
  revenueCodeId: string;
  taxRatePercent: number;
  amountCents: number;
};

/**
 * Resolve the department and tax metadata for a manual posting from the chosen
 * revenue code (server-authoritative). The user supplies the amount and a
 * description; the accounting routing is never client-supplied.
 */
export function resolveManualPosting(revenueCode: QuickPostingRevenueCode, amountCents: number): ResolvedManualPosting {
  return {
    departmentId: revenueCode.department_id ?? null,
    revenueCodeId: revenueCode.id,
    taxRatePercent: Number(revenueCode.tax_rates?.rate_percent ?? 0),
    amountCents,
  };
}

// ── Read-only accounting preview (display only) ─────────────────────────────

export type AccountingPreview = {
  departmentLabel: string | null;
  revenueCodeLabel: string | null;
  taxRatePercent: number;
  grossCents: number;
};

/** Split a gross amount into the tax portion for a given rate (display only). */
export function taxPortionCents(grossCents: number, taxRatePercent: number): number {
  if (!taxRatePercent || taxRatePercent <= 0) return 0;
  return grossCents - Math.round(grossCents / (1 + taxRatePercent / 100));
}

// ── RPC result parsing ──────────────────────────────────────────────────────

export type FolioRpcResult = {
  folioEntryId: string;
  created: boolean;
  idempotentReplay: boolean;
  amountCents: number | null;
};

/**
 * Normalize the jsonb returned by `create_folio_charge` /
 * `create_product_folio_charge` into a typed result. Idempotency is keyed by the
 * DB registry `financial_txn_idempotency (hotel_id, operation_type,
 * idempotency_key)`: an exact-payload retry returns the ORIGINAL result with
 * `idempotent_replay: true`; a changed payload under the same key raises
 * `folio_idempotency_conflict` (never reaching here).
 */
export function parseFolioRpcResult(raw: unknown): FolioRpcResult | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const folioEntryId = typeof data.folio_entry_id === "string" ? data.folio_entry_id : null;
  if (!folioEntryId) return null;
  const amount = data.amount_cents;
  return {
    folioEntryId,
    created: data.created === true,
    idempotentReplay: data.idempotent_replay === true,
    amountCents: typeof amount === "number" ? amount : null,
  };
}
