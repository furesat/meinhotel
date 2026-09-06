import test from 'node:test';
import assert from 'node:assert/strict';
import { searchDesk, deskMatches, readDeskBalance, canCompleteDeskCheckout } from '../lib/front-office/desk';
import type { FrontOfficeReservation } from '../lib/front-office/metrics';
import { deskStrings } from '../lib/front-office/desk-i18n';
const today = '2026-09-05';
const row = (over: Partial<FrontOfficeReservation> = {}): FrontOfficeReservation => ({ id:'abc-123', room_id:'room-a', primary_guest_id:'g', status:'checked_in', check_in:'2026-09-01', check_out:today, adults:1,children:0,notes:null, rooms:{id:'room-a',number:'201',housekeeping_status:'clean'},guests:{id:'g',first_name:'Furkan',last_name:'Yonat',phone:'+43 1234',email:null},...over });
test('due-out and overdue in-house guests stay actionable; departed guests do not', () => {
  assert.equal(deskMatches(row(),'departures',today),true);
  assert.equal(deskMatches(row({check_out:'2026-09-03'}),'departures',today),true);
  assert.equal(deskMatches(row({status:'checked_out'}),'departures',today),false);
  assert.equal(deskMatches(row({status:'confirmed'}),'departures',today),false);
  assert.equal(deskMatches(row(),'in_house',today),true);
});
test('arrivals today excludes future, cancelled and already checked-in stays', () => {
  for (const r of [row(),row({status:'cancelled',check_in:today}),row({status:'confirmed',check_in:'2026-09-06'})]) assert.equal(deskMatches(r,'arrivals',today),false);
  assert.equal(deskMatches(row({status:'confirmed',check_in:today}),'arrivals',today),true);
});
test('name, room, phone and ID search crosses stale daily tabs and uses all tokens', () => {
  for (const q of ['201','furkan yonat','+43','abc-123']) assert.equal(searchDesk([row()],q,'arrivals',today).length,1);
  assert.equal(searchDesk([row()],'201 missing','all',today).length,0);
});
test('accompanying guests and Turkish/diacritic names are searchable', () => {
  const r = row({reservation_guests:[{guest_id:'other',guests:{id:'other',first_name:'Gülben',last_name:'IŞIK',email:null,phone:null}}]});
  assert.equal(searchDesk([r],'gulben isik','arrivals',today).length,1);
});
test('same-room matches prioritize the current guest over future and departed stays', () => {
  const current = row();
  const future = row({id:'future',status:'confirmed',check_in:'2026-09-07'});
  const departed = row({id:'departed',status:'checked_out'});
  assert.deepEqual(searchDesk([future,departed,current],'201','all',today).map(r=>r.id),[current.id,'future','departed']);
});
test('missing, malformed and inconsistent authoritative balances never become zero', () => {
  for (const bad of [null,{}, {charges_cents:100}, {charges_cents:100,paid_cents:0,open_cents:0}, {charges_cents:1.2,paid_cents:0,open_cents:1.2}, {charges_cents:'100',paid_cents:0,open_cents:100}]) assert.equal(readDeskBalance(bad),null);
  assert.deepEqual(readDeskBalance({charges_cents:100,paid_cents:120,open_cents:-20}),{charges_cents:100,paid_cents:120,open_cents:-20});
});
test('all desk labels and reservation statuses exist in DE EN TR', () => {
  for (const language of ['de','en','tr'] as const) {
    assert.deepEqual(Object.keys(deskStrings[language]),Object.keys(deskStrings.en));
    assert.deepEqual(Object.keys(deskStrings[language].states),Object.keys(deskStrings.en.states));
  }
});

test('desk checkout requires known zero receivable, reviewed billing and no fiscal uncertainty', () => {
  const ready = {status:'checked_in',balance:{charges_cents:100,paid_cents:100,open_cents:0},billingReview:false,fiscalPending:false};
  assert.equal(canCompleteDeskCheckout(ready),true);
  for(const patch of [{balance:null},{status:'confirmed'},{billingReview:true},{fiscalPending:true},{balance:{charges_cents:100,paid_cents:0,open_cents:100}},{balance:{charges_cents:100,paid_cents:120,open_cents:-20}}]) assert.equal(canCompleteDeskCheckout({...ready,...patch}),false);
});
