/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createClient as createCookieClient } from "@/lib/supabase/server";
import { buildPosFolioEntries, type PosChargeProduct } from "@/lib/pos/charge";
import { hotelToday } from "@/lib/front-office/metrics";

const schema = z.object({
  reservationId: z.string().uuid(),
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().positive().default(1) })).min(1),
  externalRef: z.string().trim().max(120).optional(),
  source: z.enum(["pos", "front_desk", "channel", "import"]).default("pos"),
  postingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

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
    const productIds = [...new Set(body.items.map((i) => i.productId))];
    const { data: productRows, error: productsError } = await supabase
      .from("products")
      .select("id, code, name, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id, revenue_codes(department_id, tax_rates(rate_percent))")
      .eq("hotel_id", hotelId)
      .in("id", productIds);
    if (productsError) return NextResponse.json({ error: productsError.message }, { status: 400 });

    const products: PosChargeProduct[] = ((productRows ?? []) as any[]).map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      unit_price_gross_cents: p.unit_price_gross_cents,
      price_gross_cents: p.price_gross_cents,
      department_id: p.department_id ?? p.revenue_codes?.department_id ?? null,
      revenue_code_id: p.revenue_code_id,
      tax_rate_percent: Number(p.revenue_codes?.tax_rates?.rate_percent ?? 0),
    }));

    const postingDate = body.postingDate ?? hotelToday(timezone);
    const { entries, totalCents, missingProductIds } = buildPosFolioEntries({
      reservationId: body.reservationId,
      hotelId,
      products,
      items: body.items,
      postingDate,
      source: body.source,
      externalRef: body.externalRef ?? null,
    });
    if (missingProductIds.length > 0) return NextResponse.json({ error: "Unknown or inaccessible product(s)", missingProductIds }, { status: 422 });
    if (entries.length === 0) return NextResponse.json({ error: "Nothing to charge (all lines are zero)" }, { status: 422 });

    // Idempotency: a POS terminal that retries after a network timeout must not
    // double-charge the guest. When an externalRef is supplied, treat it as the
    // idempotency key — if charges for this (hotel, source, ref) already exist,
    // return the prior result instead of inserting a second set of entries.
    if (body.externalRef) {
      const { data: existing, error: existingError } = await supabase
        .from("folio_entries")
        .select("amount_cents")
        .eq("hotel_id", hotelId)
        .eq("source", body.source)
        .eq("external_ref", body.externalRef);
      if (existingError) return NextResponse.json({ error: existingError.message }, { status: 400 });
      if ((existing ?? []).length > 0) {
        const priorTotal = (existing as { amount_cents: number }[]).reduce((sum, e) => sum + e.amount_cents, 0);
        return NextResponse.json({ posted: existing.length, totalCents: priorTotal, currency, postingDate, reservationId: body.reservationId, idempotent: true });
      }
    }

    const { error: insertError } = await supabase.from("folio_entries").insert(entries);
    if (insertError) return NextResponse.json({ error: insertError.message }, { status: 400 });

    return NextResponse.json({ posted: entries.length, totalCents, currency, postingDate, reservationId: body.reservationId });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Invalid request", issues: error.issues }, { status: 400 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "POS charge failed" }, { status: 400 });
  }
}
