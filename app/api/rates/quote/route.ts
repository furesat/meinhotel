/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { z } from "zod";
import { calculateQuote } from "@/lib/rate-engine/calculateQuote";
import { hasPermission } from "@/lib/auth/permissions";
import { hasCompleteRows } from "@/lib/finance/complete-read";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({ hotelId:z.string().uuid(), roomTypeId:z.string().uuid(), ratePlanId:z.string().uuid(), checkIn:z.string(), checkOut:z.string(), adults:z.number().int().min(1), children:z.array(z.object({ age:z.number().int().min(0) })).default([]), channel:z.string().default('DIRECT'), promoCode:z.string().nullable().optional() });
export async function POST(request: Request) {
  try {
    const input = schema.parse(await request.json());
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    const { data: membership, error: membershipError } = await supabase.from('hotel_members').select('role').eq('hotel_id', input.hotelId).eq('user_id', user.id).maybeSingle();
    if (membershipError || !membership || !hasPermission(membership.role, 'rates.read')) return NextResponse.json({ error: 'Hotel access denied' }, { status: 403 });
    const db:any = supabase;
    const [{data: roomType, error: roomErr},{data: ratePlan, error: planErr},...pricingInputs] = await Promise.all([
      db.from('room_types').select('*').eq('hotel_id', input.hotelId).eq('id', input.roomTypeId).single(),
      db.from('rate_plans').select('*').eq('hotel_id', input.hotelId).eq('id', input.ratePlanId).single(),
      db.from('age_bands').select('*', { count: 'exact' }).eq('hotel_id', input.hotelId).order('sort_order'),
      db.from('rate_calendar').select('*', { count: 'exact' }).eq('hotel_id', input.hotelId).eq('room_type_id', input.roomTypeId).eq('rate_plan_id', input.ratePlanId).gte('date', input.checkIn).lt('date', input.checkOut).order('priority', { ascending:false }),
      db.from('child_pricing_rules').select('*', { count: 'exact' }).eq('hotel_id', input.hotelId).eq('rate_plan_id', input.ratePlanId).eq('active', true),
      db.from('occupancy_pricing_rules').select('*', { count: 'exact' }).eq('hotel_id', input.hotelId).eq('room_type_id', input.roomTypeId).eq('rate_plan_id', input.ratePlanId).eq('active', true),
      db.from('promotion_rules').select('*', { count: 'exact' }).eq('hotel_id', input.hotelId).eq('active', true),
      db.from('tax_rules').select('*', { count: 'exact' }).eq('hotel_id', input.hotelId).eq('active', true),
    ]);
    if (roomErr || planErr || !roomType || !ratePlan) return NextResponse.json({ error: roomErr?.message ?? planErr?.message ?? 'Rate setup not found' }, { status: 404 });
    if (!pricingInputs.every(hasCompleteRows)) return NextResponse.json({ error: 'Pricing data unavailable' }, { status: 503 });
    const [ageBands, rateCalendar, childPricingRules, occupancyPricingRules, promotionRules, taxRules] = pricingInputs.map((r) => r.data);
    const result = calculateQuote({ input, roomType, ratePlan, ageBands, rateCalendar, childPricingRules, occupancyPricingRules, promotionRules, taxRules });
    const { data: quote, error: quoteError } = await db.from('booking_quotes').insert({ hotel_id: input.hotelId, room_type_id: input.roomTypeId, rate_plan_id: input.ratePlanId, check_in: input.checkIn, check_out: input.checkOut, adults: input.adults, children: input.children, channel: input.channel, currency: result.currency, subtotal_cents: result.subtotalCents, discount_cents: result.discountCents, tax_cents: result.taxCents, total_cents: result.totalCents, breakdown: result }).select('id').single();
    if (quoteError) return NextResponse.json({ error: quoteError.message, result }, { status: 500 });
    const nightRows = result.nights.map((night) => ({ quote_id: quote.id, date: night.date, base_price_cents: night.baseCents, adult_extra_cents: night.adultExtraCents, child_cents: night.childCents, meal_cents: night.mealCents, discount_cents: night.discountCents, tax_cents: night.taxCents, total_cents: night.totalCents, applied_rules: night.appliedRules }));
    const { error: nightsError } = await db.from('booking_quote_nights').insert(nightRows);
    if (nightsError) return NextResponse.json({ error: nightsError.message, result }, { status: 500 });
    return NextResponse.json({ quoteId: quote.id, ...result });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Quote failed' }, { status: 400 }); }
}
