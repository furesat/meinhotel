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
// posting metadata SERVER-SIDE. The RPCs re-check role, hotel scope, folio lock
// and idempotency independently; this action is a typed, revalidating wrapper.

import { revalidatePath } from "next/cache";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { appErrorMessage, toSafeErrorMessage } from "@/lib/app-errors";
import { hasPermission } from "@/lib/auth/permissions";
import {
  canPostManualAmount,
  isReservationEligible,
  parseFolioRpcResult,
  resolveManualPosting,
  resolveProductPosting,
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
  | { ok: false; error: string };

function fail(error: string): QuickPostingResult {
  return { ok: false, error };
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
 * too; this gives a precise, localized message before we ever call it.
 */
async function assertPostableReservation(ctx: Context, reservationId: string): Promise<QuickPostingResult | null> {
  const { data, error } = await ctx.supabase
    .from("reservations")
    .select("id, status, folio_locked")
    .eq("id", reservationId)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (error) return fail(toSafeErrorMessage(new Error(error.message ?? "")));
  if (!data) return fail(appErrorMessage("folio_source_invalid"));
  if (!isReservationEligible(data)) return fail(appErrorMessage("quick_post_reservation_not_in_house"));
  if (data.folio_locked) return fail(appErrorMessage("folio_locked"));
  return null;
}

export async function quickPostProduct(input: {
  reservation_id: string;
  product_id: string;
  quantity: number | string;
  note?: string | null;
  idempotency_key: string;
}): Promise<QuickPostingResult> {
  const parsed = quickPostProductSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? appErrorMessage("folio_source_invalid"));

  const ctx = await context();
  if (!ctx) return fail(appErrorMessage("permission_denied"));
  // Product posting is available to every folio-charge role (owner/manager/
  // front_office/accounting). Staff/housekeeping cannot post at all.
  if (!hasPermission(ctx.role, "folio.add_charge")) return fail(appErrorMessage("financial_transaction_forbidden"));

  const reservationError = await assertPostableReservation(ctx, parsed.data.reservation_id);
  if (reservationError) return reservationError;

  // Reload the product server-side — the client never supplies price/tax/routing.
  const { data: product, error: productError } = await ctx.supabase
    .from("products")
    .select(
      "id, code, name, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, is_active, revenue_codes(department_id, tax_rates(rate_percent))",
    )
    .eq("id", parsed.data.product_id)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (productError) return fail(toSafeErrorMessage(new Error(productError.message ?? "")));
  if (!product || product.is_active === false) return fail(appErrorMessage("folio_source_invalid"));

  const resolved = resolveProductPosting(product as QuickPostingProduct, parsed.data.quantity);

  // Price/tax/routing are derived INSIDE create_product_folio_charge from the
  // product; we pass only the product id + quantity. The idempotency key is used
  // BOTH as the external_ref (the RPC dedupes product charges on external_ref)
  // and as the idempotency key, so a lost-response retry replays the same entry.
  const { data, error } = await ctx.supabase.rpc("create_product_folio_charge", {
    p_hotel_id: ctx.hotelId,
    p_reservation_id: parsed.data.reservation_id,
    p_product_id: parsed.data.product_id,
    p_quantity: parsed.data.quantity,
    p_posting_date: null,
    p_target_window: null,
    p_target_guest_id: null,
    p_external_ref: parsed.data.idempotency_key,
    p_idempotency_key: parsed.data.idempotency_key,
  });
  if (error) return fail(toSafeErrorMessage(new Error(error.message ?? "")));

  const result = parseFolioRpcResult(data);
  if (!result) return fail(appErrorMessage("folio_source_invalid"));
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
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? appErrorMessage("folio_source_invalid"));

  const ctx = await context();
  if (!ctx) return fail(appErrorMessage("permission_denied"));
  // Manual free-amount posting is management-only. Normal staff/front office may
  // only post real products — enforced here, not merely in the UI.
  if (!canPostManualAmount(ctx.role)) return fail(appErrorMessage("role_not_allowed"));

  const reservationError = await assertPostableReservation(ctx, parsed.data.reservation_id);
  if (reservationError) return reservationError;

  // Reload the revenue code server-side to resolve department + tax metadata.
  const { data: revenueCode, error: revenueError } = await ctx.supabase
    .from("revenue_codes")
    .select("id, code, name, department_id, tax_rates(rate_percent)")
    .eq("id", parsed.data.revenue_code_id)
    .eq("hotel_id", ctx.hotelId)
    .maybeSingle();
  if (revenueError) return fail(toSafeErrorMessage(new Error(revenueError.message ?? "")));
  if (!revenueCode) return fail(appErrorMessage("folio_source_invalid"));

  const resolved = resolveManualPosting(revenueCode as QuickPostingRevenueCode, parsed.data.amount_cents);

  // Post a single-line charge (quantity 1, unit price = amount) through the
  // scoped manual-charge RPC. Department/tax come from the revenue code, never
  // from the client. The idempotency key is forwarded unchanged.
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
  if (error) return fail(toSafeErrorMessage(new Error(error.message ?? "")));

  const result = parseFolioRpcResult(data);
  if (!result) return fail(appErrorMessage("folio_source_invalid"));
  revalidateFolioViews();
  return {
    ok: true,
    folioEntryId: result.folioEntryId,
    amountCents: parsed.data.amount_cents,
    description: parsed.data.description,
    idempotentReplay: result.idempotentReplay,
  };
}
