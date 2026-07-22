/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createClient as createCookieClient } from "@/lib/supabase/server";
import { hotelToday } from "@/lib/front-office/metrics";
import { appErrorMessage, toSafeErrorMessage } from "@/lib/app-errors";

const schema = z.object({
  reservationId: z.string().uuid(),
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().positive().default(1) })).min(1),
  // A stable POS transaction identity may also arrive via the `Idempotency-Key`
  // header; it is validated + reconciled with this field in resolveIdempotencyKey.
  externalRef: z.string().trim().max(200).optional(),
  source: z.enum(["pos", "front_desk", "channel", "import"]).default("pos"),
  postingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

// Mirrors the database validator (pms_valid_idem_token): 8–200 chars from a
// restricted alphabet. The key is the POS terminal's IMMUTABLE reference, reused
// verbatim on a retry — never derived from the mutable payload.
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:_.\-]+$/;

/**
 * Resolve the mandatory idempotency key from the JSON `externalRef` and/or the
 * HTTP `Idempotency-Key` header. There is NO random fallback: a caller that omits
 * a stable key is rejected so a lost-response retry can always de-duplicate.
 *   - both supplied and different → pos_idempotency_key_mismatch
 *   - none supplied / malformed / wrong length → pos_idempotency_key_required
 */
function resolveIdempotencyKey(
  bodyRef: string | undefined,
  header: string | null,
): { key: string } | { error: "pos_idempotency_key_required" | "pos_idempotency_key_mismatch" } {
  const fromBody = (bodyRef ?? "").trim();
  const fromHeader = (header ?? "").trim();
  if (fromBody && fromHeader && fromBody !== fromHeader) return { error: "pos_idempotency_key_mismatch" };
  const key = fromBody || fromHeader;
  if (key.length < 8 || key.length > 200 || !IDEMPOTENCY_KEY_RE.test(key)) return { error: "pos_idempotency_key_required" };
  return { key };
}

/**
 * External POS sales → guest folio.
 *
 * Auth: send `Authorization: Bearer <supabase_access_token>` (a POS terminal
 * signs in via Supabase Auth and forwards its access token) or rely on the app
 * session cookie. Row Level Security applies as the authenticated staff user,
 * so no service-role key is needed and the seam stays multi-tenant safe.
 */
async function resolveClient(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) throw new Error("Supabase env missing");
    return createSupabaseJsClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return await createCookieClient();
}

export async function POST(request: Request) {
  try {
    const body = schema.parse(await request.json());
    const supabase: any = await resolveClient(request);

    const { data: auth } = await supabase.auth.getUser();
    if (!auth?.user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

    // RLS scopes this to reservations the caller may access.
    const { data: reservation, error: reservationError } = await supabase
      .from("reservations")
      .select("id, hotel_id, status, folio_locked, hotels(currency, timezone)")
      .eq("id", body.reservationId)
      .maybeSingle();
    if (reservationError) return NextResponse.json({ error: reservationError.message }, { status: 400 });
    if (!reservation) return NextResponse.json({ error: "Reservation not found or access denied" }, { status: 404 });
    if ((reservation as any).folio_locked) return NextResponse.json({ error: "Guest folio is locked" }, { status: 409 });
    if (["cancelled", "no_show"].includes((reservation as any).status)) {
      return NextResponse.json({ error: "Cannot charge a cancelled or no-show reservation" }, { status: 409 });
    }

    const hotelId = (reservation as any).hotel_id as string;
    const currency = (reservation as any).hotels?.currency ?? "EUR";
    const timezone = (reservation as any).hotels?.timezone ?? "UTC";
    const postingDate = body.postingDate ?? hotelToday(timezone);

    // Idempotency identity: the POS terminal's immutable external transaction ref
    // (a retry after an uncertain network result MUST reuse it), supplied via the
    // JSON `externalRef` OR the `Idempotency-Key` header. There is NO random
    // fallback — a caller without a stable key is rejected so a duplicate sale can
    // always be de-duplicated.
    const idem = resolveIdempotencyKey(body.externalRef, request.headers.get("idempotency-key"));
    if ("error" in idem) {
      return NextResponse.json({ error: appErrorMessage(idem.error) }, { status: 400 });
    }
    const idempotencyKey = idem.key;

    // Post through the scoped, atomic, idempotent RPC. Price/tax/revenue routing
    // are derived from the products SERVER-SIDE (never browser-supplied), the
    // role/hotel/folio-lock are re-checked, and direct folio inserts are denied.
    const { data: result, error } = await (supabase as any).rpc("post_pos_product_charges", {
      p_hotel_id: hotelId,
      p_reservation_id: body.reservationId,
      p_items: body.items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
      p_source: body.source,
      p_external_ref: idempotencyKey,
      p_posting_date: postingDate,
    });
    if (error) {
      const msg = error.message ?? "";
      const status = /unknown_product|nothing_to_charge|items|pos_item_invalid|pos_quantity_invalid/.test(msg)
        ? 422
        : /folio_locked|reservation_status|folio_idempotency_conflict/.test(msg)
          ? 409
          : /financial_transaction_forbidden/.test(msg)
            ? 403
            : 400;
      return NextResponse.json({ error: toSafeErrorMessage(new Error(msg)) }, { status });
    }
    const posted = Number((result as { posted?: number } | null)?.posted ?? 0);
    const totalCents = Number((result as { total_cents?: number } | null)?.total_cents ?? 0);
    const idempotent = Boolean((result as { idempotent_replay?: boolean } | null)?.idempotent_replay);
    return NextResponse.json({ posted, totalCents, currency, postingDate, reservationId: body.reservationId, ...(idempotent ? { idempotent: true } : {}) });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Invalid request", issues: error.issues }, { status: 400 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "POS charge failed" }, { status: 400 });
  }
}
