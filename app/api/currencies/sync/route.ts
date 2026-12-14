/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createClient as createCookieClient } from "@/lib/supabase/server";
import { syncHotelCurrencyRates } from "@/lib/currencies/sync";

/**
 * Daily exchange-rate sync endpoint (cron-friendly). Auth: `Authorization:
 * Bearer <supabase_access_token>` or app session cookie — RLS applies as the
 * authenticated staff user. Syncs the caller's hotel's currencies.
 */
async function resolveClient(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("Supabase env missing");
    return createSupabaseJsClient(url, key, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
  }
  return await createCookieClient();
}

export async function POST(request: Request) {
  try {
    const supabase: any = await resolveClient(request);
    const { data: auth } = await supabase.auth.getUser();
    if (!auth?.user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

    // The caller's hotel(s) via membership (RLS-scoped).
    const { data: memberships, error: membershipError } = await supabase.from("hotel_members").select("hotel_id").eq("user_id", auth.user.id).in("role", ["owner", "manager"]);
    if (membershipError) return NextResponse.json({ error: "Membership unavailable" }, { status: 503 });
    const hotelIds = [...new Set((memberships ?? []).map((m: any) => m.hotel_id))];
    if (hotelIds.length === 0) return NextResponse.json({ error: "Hotel management permission required" }, { status: 403 });

    let totalUpdated = 0;
    for (const hotelId of hotelIds) {
      totalUpdated += await syncHotelCurrencyRates(supabase, hotelId as string);
    }
    return NextResponse.json({ hotels: hotelIds.length, updated: totalUpdated });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Sync failed" }, { status: 400 });
  }
}
