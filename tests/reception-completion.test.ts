import test from 'node:test';
import assert from 'node:assert/strict';
import {readAccountSnapshot} from '../lib/front-office/account-snapshot';
import {canCompleteDeskCheckout} from '../lib/front-office/desk';
const raw={balance:{charges_cents:200,paid_cents:200,open_cents:0},unbilled_cents:-1000,unbilled_count:121,entry_count:121,entries:[],invoices:[],fiscal_pending:false,last_payment:null};
test('account headline uses full signed aggregate, never the preview',()=>{
  const account=readAccountSnapshot(raw)!;assert.equal(account.currentDueCents,-1000);
  assert.equal(canCompleteDeskCheckout({status:'checked_in',balance:account.balance,billingReview:account.unbilled_count>0,fiscalPending:false}),false);
});
test('malformed and unsafe aggregate snapshots fail closed',()=>{
  for(const data of [null,{}, {...raw,unbilled_cents:NaN},{...raw,unbilled_cents:Number.MAX_SAFE_INTEGER,balance:{charges_cents:100,paid_cents:0,open_cents:100}},{...raw,unbilled_count:122},{...raw,fiscal_pending:null}]) assert.equal(readAccountSnapshot(data),null);
});
