/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Quick Posting server action (/pos). Posts ONE hotel charge to an in-house
// guest folio through the existing secure financial RPCs — never a direct
// folio_entries insert. Two modes:
//   • product — price/tax/department/revenue code resolved from the product;
//     posts via create_product_folio_charge.
//   • manual  — a management-only free amount against a revenue code; department
//     and tax resolved from the revenue code; posts via create_folio_charge.
//
// Every request re-derives auth, hotel scope, reservation status/lock and the
// posting metadata SERVER-SIDE (including revenue-code active/posts_to_folio
// eligibility). The RPCs re-check role, hotel scope, folio lock and registry
// idempotency independently. Results carry a TYPED error code (never a raw DB
// message or a single-language string); the client maps it to TR/DE/EN.

import { revalidatePath } from "next/cache";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hasPermission } from "@/lib/auth/permissions";
import {
  asQuickPostingErrorCode,
  canPostManualAmount,
  isAmountCentsInRange,
  isRevenueCodePostable,
  isReservationEligible,
  mapRpcErrorToQuickPostingCode,
  parseFolioRpcResult,
  resolveManualPosting,
  resolveProductPosting,
  type QuickPostingErrorCode,
  type QuickPostingProduct,
  type QuickPostingRevenueCode,
} from "@/lib/pos/quick-posting";
import { quickPostManualSchema, quickPostProductSchema } from "@/lib/validations/quick-posting";

export type QuickPostingResult =
  | {
      ok: true;
      folioEntryId: string;
      amountCents: number;
      description: string;
      idempotentReplay: boolean;
    }
  | { ok: false; code: QuickPostingErrorCode };

function fail(code: QuickPostingErrorCode): QuickPostingResult {
  return { ok: false, code };
}

function revalidateFolioViews() {
  ["/pos", "/reservations", "/reception", "/payments", "/invoices"].forEach((path) => revalidatePath(path));
}

type Context = { hotelId: string; role: string; supabase: any };

async function context(): Promise<Context | null> {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return null;
  const supabase = await createClient();
  return { hotelId: membership.hotel.id, role: membership.role, supabase };
}

/**
 * Re-read the reservation server-side and enforce eligibility: same hotel,
 * checked-in (in-house), folio not locked. The RPC re-checks the lock FOR UPDATE
 * too; this gives a precise, typed code before we ever call it.
 */
async function assertPostableReservation(ctx: Context, reservationId: string): Promise<QuickPostingErrorCode | null> {
  const { data, error } = await ctx.supabase
    .from("reservations")
    .select("id, status, folio_locked")
    .eq("id", reservationId)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (error) return mapRpcErrorToQuickPostingCode(error.message ?? "");
  if (!data) return "reservation_invalid";
  if (!isReservationEligible(data)) return "reservation_not_in_house";
  if (data.folio_locked) return "folio_locked";
  return null;
}

export async function quickPostProduct(input: {
  reservation_id: string;
  product_id: string;
  quantity: number | string;
  idempotency_key: string;
}): Promise<QuickPostingResult> {
  const parsed = quickPostProductSchema.safeParse(input);
  if (!parsed.success) return fail(asQuickPostingErrorCode(parsed.error.issues[0]?.message));

  const ctx = await context();
  if (!ctx) return fail("permission_denied");
  // Product posting is available to every folio-charge role (owner/manager/
  // front_office/accounting). Staff/housekeeping cannot post.
  if (!hasPermission(ctx.role, "folio.add_charge")) return fail("permission_denied");

  const reservationError = await assertPostableReservation(ctx, parsed.data.reservation_id);
  if (reservationError) return fail(reservationError);

  // Reload the product server-side — the client never supplies price/tax/routing.
  // The linked revenue code is joined WITH its eligibility flags.
  const { data: product, error: productError } = await ctx.supabase
    .from("products")
    .select(
      "id, code, name, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, is_active, revenue_codes(id, is_active, posts_to_folio, department_id, tax_rates(rate_percent))",
    )
    .eq("id", parsed.data.product_id)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (productError) return fail(mapRpcErrorToQuickPostingCode(productError.message ?? ""));
  if (!product || product.is_active === false) return fail("product_invalid");

  // When the product routes to a revenue code, that code must itself be active
  // and allowed to post to a folio — enforced server-side, not via UI filtering.
  if (product.revenue_code_id) {
    const rc = product.revenue_codes as { is_active?: boolean | null; posts_to_folio?: boolean | null } | null;
    if (!rc || !isRevenueCodePostable(rc)) return fail("revenue_code_unavailable");
  }

  const resolved = resolveProductPosting(product as QuickPostingProduct, parsed.data.quantity);
  // Overflow guard: the resolved line total must stay inside the int4 cent field.
  if (!isAmountCentsInRange(resolved.amountCents)) return fail("amount_invalid");

  // Price/tax/routing are derived INSIDE create_product_folio_charge from the
  // product; we pass only the product id + quantity. Idempotency is keyed on the
  // stable operation key in the financial_txn_idempotency registry — external_ref
  // is NOT a dedup identity, so it is passed null. A lost-response retry with the
  // same key + same payload replays the original entry; a changed payload under
  // the same key raises folio_idempotency_conflict.
  const { data, error } = await ctx.supabase.rpc("create_product_folio_charge", {
    p_hotel_id: ctx.hotelId,
    p_reservation_id: parsed.data.reservation_id,
    p_product_id: parsed.data.product_id,
    p_quantity: parsed.data.quantity,
    p_posting_date: null,
    p_target_window: null,
    p_target_guest_id: null,
    p_external_ref: null,
    p_idempotency_key: parsed.data.idempotency_key,
  });
  if (error) return fail(mapRpcErrorToQuickPostingCode(error.message ?? ""));

  const result = parseFolioRpcResult(data);
  if (!result) return fail("failed");
  revalidateFolioViews();
  return {
    ok: true,
    folioEntryId: result.folioEntryId,
    amountCents: result.amountCents ?? resolved.amountCents,
    description: resolved.description,
    idempotentReplay: result.idempotentReplay,
  };
}

export async function quickPostManual(input: {
  reservation_id: string;
  revenue_code_id: string;
  amount: string;
  description: string;
  idempotency_key: string;
}): Promise<QuickPostingResult> {
  const parsed = quickPostManualSchema.safeParse(input);
  if (!parsed.success) return fail(asQuickPostingErrorCode(parsed.error.issues[0]?.message));

  const ctx = await context();
  if (!ctx) return fail("permission_denied");
  // Manual free-amount posting is management-only (owner/manager). Normal staff,
  // front office and accounting may only post real products — enforced here, not
  // merely in the UI.
  if (!canPostManualAmount(ctx.role)) return fail("permission_denied");

  const reservationError = await assertPostableReservation(ctx, parsed.data.reservation_id);
  if (reservationError) return fail(reservationError);

  // Reload the revenue code server-side WITH its eligibility flags and resolve
  // department + tax from it — never trust client accounting metadata.
  const { data: revenueCode, error: revenueError } = await ctx.supabase
    .from("revenue_codes")
    .select("id, code, name, department_id, is_active, posts_to_folio, tax_rates(rate_percent)")
    .eq("id", parsed.data.revenue_code_id)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (revenueError) return fail(mapRpcErrorToQuickPostingCode(revenueError.message ?? ""));
  if (!revenueCode) return fail("revenue_code_invalid");
  if (!isRevenueCodePostable(revenueCode)) return fail("revenue_code_unavailable");

  const resolved = resolveManualPosting(revenueCode as QuickPostingRevenueCode, parsed.data.amount_cents);

  // Post a single-line charge (quantity 1, unit price = amount) through the
  // scoped manual-charge RPC. Department/tax come from the revenue code, never
  // from the client. The idempotency key is forwarded unchanged (registry-keyed).
  const { data, error } = await ctx.supabase.rpc("create_folio_charge", {
    p_hotel_id: ctx.hotelId,
    p_reservation_id: parsed.data.reservation_id,
    p_description: parsed.data.description,
    p_quantity: 1,
    p_unit_price_gross_cents: resolved.amountCents,
    p_tax_rate_percent: resolved.taxRatePercent,
    p_department_id: resolved.departmentId,
    p_revenue_code_id: resolved.revenueCodeId,
    p_product_id: null,
    p_posting_date: null,
    p_target_window: null,
    p_target_guest_id: null,
    p_notes: null,
    p_idempotency_key: parsed.data.idempotency_key,
  });
  if (error) return fail(mapRpcErrorToQuickPostingCode(error.message ?? ""));

  const result = parseFolioRpcResult(data);
  if (!result) return fail("failed");
  revalidateFolioViews();
  return {
    ok: true,
    folioEntryId: result.folioEntryId,
    amountCents: parsed.data.amount_cents,
    description: parsed.data.description,
    idempotentReplay: result.idempotentReplay,
  };
}
