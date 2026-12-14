import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateQuote } from '../lib/rate-engine/calculateQuote';
import { listStayNights } from '../lib/rate-engine/date-utils';
import type { CalculateQuoteConfig } from '../lib/rate-engine/types';
const ageBands = [ {id:'inf',name:'Infant',min_age:0,max_age:2,guest_type:'infant' as const,counts_as_occupant:false,counts_as_adult:false}, {id:'child',name:'Child',min_age:3,max_age:12,guest_type:'child' as const,counts_as_occupant:true,counts_as_adult:false}, {id:'adult',name:'Adult',min_age:13,max_age:99,guest_type:'adult' as const,counts_as_occupant:true,counts_as_adult:true} ];
const base: CalculateQuoteConfig = { input:{hotelId:'h',roomTypeId:'rt',ratePlanId:'rp',checkIn:'2026-08-10',checkOut:'2026-08-13',adults:2,children:[],bookingDate:'2026-07-01'}, roomType:{id:'rt',hotel_id:'h',name:'Deluxe',standard_occupancy:2,max_adults:3,max_children:2,max_total:4,max_infants:1,allows_extra_bed:true,extra_bed_price_cents:4500}, ratePlan:{id:'rp',hotel_id:'h',name:'BAR',code:'BAR',meal_plan:'BB',pricing_model:'PER_ROOM',is_refundable:true}, ageBands, rateCalendar:['2026-08-10','2026-08-11','2026-08-12'].map((date,i)=>({id:'r'+i,date,base_price_cents:16000,currency:'EUR',min_stay:1,max_stay:null,closed_to_arrival:false,closed_to_departure:false,stop_sell:false,priority:10})), childPricingRules:[{id:'free',rate_plan_id:'rp',room_type_id:null,age_band_id:'inf',pricing_type:'FREE',value_cents:0,percentage:0,free_child_limit:0,applies_per:'NIGHT',active:true},{id:'childfix',rate_plan_id:'rp',room_type_id:null,age_band_id:'child',pricing_type:'FIXED',value_cents:2500,percentage:0,free_child_limit:0,applies_per:'NIGHT',active:true}], promotionRules:[], taxRules:[] };
const quote = (over: Partial<CalculateQuoteConfig> = {}) => calculateQuote({ ...base, ...over, input:{...base.input, ...(over.input??{})} });
test('2 adults, no children',()=> assert.equal(quote().totalCents,48000));
test('2 adults + infant free',()=> assert.equal(quote({input:{...base.input,children:[{age:1}]}}).totalCents,48000));
test('2 adults + child fixed price',()=> assert.equal(quote({input:{...base.input,children:[{age:8}]}}).totalCents,55500));
test('3 adults with extra adult',()=> assert.equal(quote({input:{...base.input,adults:3}}).totalCents,61500));
test('stay crossing different nightly prices',()=> assert.equal(quote({ rateCalendar: base.rateCalendar.map((r,i)=>({...r,base_price_cents:i===1?18000:16000})) }).totalCents,50000));
test('stop sell date blocks quote',()=> assert.equal(quote({ rateCalendar: base.rateCalendar.map((r,i)=> i===1?{...r,stop_sell:true}:r) }).available,false));
test('min stay blocks quote',()=> assert.equal(quote({ input:{...base.input,checkOut:'2026-08-11'}, rateCalendar:[{...base.rateCalendar[0],min_stay:2}] }).available,false));
test('early bird promotion applies',()=> assert.equal(quote({promotionRules:[{id:'p',name:'Early',code:null,promotion_type:'PERCENTAGE',value:10,min_nights:null,max_nights:null,booking_window_min_days:30,booking_window_max_days:null,stay_date_from:null,stay_date_to:null,stackable:false,priority:10,active:true}]}).totalCents,43200));
test('non-stackable promotions select best discount',()=> assert.equal(quote({promotionRules:[{id:'p1',name:'P1',code:null,promotion_type:'PERCENTAGE',value:10,min_nights:null,max_nights:null,booking_window_min_days:null,booking_window_max_days:null,stay_date_from:null,stay_date_to:null,stackable:false,priority:1,active:true},{id:'p2',name:'P2',code:null,promotion_type:'FIXED',value:7000,min_nights:null,max_nights:null,booking_window_min_days:null,booking_window_max_days:null,stay_date_from:null,stay_date_to:null,stackable:false,priority:1,active:true}]}).totalCents,41000));
test('city tax excludes children under configured age',()=> assert.equal(quote({input:{...base.input,children:[{age:8}]}, taxRules:[{id:'t',name:'City',tax_type:'FIXED_PER_PERSON_PER_NIGHT',value:200,applies_to:'TOTAL',min_age:15,max_age:null,included_in_price:false,active:true}]}).taxCents,1200));
test('check-out date is not charged',()=> assert.deepEqual(listStayNights('2026-08-10','2026-08-13'),['2026-08-10','2026-08-11','2026-08-12']));
test('board supplement charges adults and occupant children, infants free',()=>{ const q = quote({ ratePlan:{...base.ratePlan, adult_meal_cents:1500, child_meal_cents:800}, input:{...base.input, children:[{age:8},{age:1}]} }); // 3 nights: base 16000 + child fixed 2500 + meals 2*1500+1*800 = 22300/night
  assert.equal(q.totalCents, 66900); assert.equal(q.nights[0].mealCents, 3800); });
test('board supplement of zero changes nothing',()=> assert.equal(quote({ ratePlan:{...base.ratePlan, adult_meal_cents:0, child_meal_cents:0} }).totalCents, 48000));

const promotion = (id: string, value: number, kind: "FIXED" | "PERCENTAGE" = "FIXED") => ({
  id, name: id, code: null, promotion_type: kind, value, min_nights: null, max_nights: null,
  booking_window_min_days: null, booking_window_max_days: null, stay_date_from: null, stay_date_to: null,
  stackable: true, priority: 1, active: true,
});
test("stacked discounts cannot exceed the subtotal and applied rules reconcile", () => {
  const q = quote({ promotionRules: [promotion("a", 80, "PERCENTAGE"), promotion("b", 80, "PERCENTAGE")] });
  assert.equal(q.discountCents, -48000);
  assert.equal(q.totalCents, 0);
  assert.ok(q.nights.every(night => night.totalCents >= 0));
  assert.equal(q.appliedRules.filter(rule => rule.type === "PROMOTION").reduce((sum, rule) => sum + (rule.amountCents ?? 0), 0), q.discountCents);
});
test("one-cent and uneven discounts reconcile every nightly total", () => {
  for (const discount of [1, 2, 10001, 47999]) {
    const q = quote({ promotionRules: [promotion("fixed", discount)] });
    assert.equal(q.nights.reduce((sum, night) => sum + night.discountCents, 0), q.discountCents);
    assert.equal(q.nights.reduce((sum, night) => sum + night.totalCents, 0), q.totalCents);
    for (const night of q.nights) assert.equal(night.totalCents, night.baseCents + night.adultExtraCents + night.childCents + night.mealCents + night.discountCents + night.taxCents);
  }
});
test("mixed selected currencies cannot be sold; unused lower-priority currency does not matter", () => {
  const mixed = quote({ rateCalendar: base.rateCalendar.map((r, i) => i === 1 ? { ...r, currency: "USD" } : r) });
  assert.equal(mixed.available, false);
  assert.ok(mixed.restrictions.some(r => r.code === "MIXED_CURRENCY"));
  const valid = quote({ rateCalendar: [{ ...base.rateCalendar[0], currency: "USD", priority: 0 }, ...base.rateCalendar] });
  assert.equal(valid.available, true);
  assert.equal(valid.currency, "EUR");
});
