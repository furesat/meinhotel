import { render, flush, click, typeInto } from './helpers/dom';
import { createElement as h } from 'react';
import test, {afterEach} from 'node:test';
import {cleanup} from '@testing-library/react';
afterEach(cleanup);
import assert from 'node:assert/strict';
import { fireEvent } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { DeskProductChargeForm } from '../components/front-office/desk-product-charge-form';
import { deskStrings } from '../lib/front-office/desk-i18n';

// Assert against the dictionary the form renders. Hardcoding the wording here is
// what turned the deliberate "charge" → "posting" terminology pass into red CI.
const en = deskStrings.en;
const props = {reservationId:'reservation-a',today:'2026-09-06',currency:'EUR',language:'en' as const,products:[{id:'product-a',name:'Water',price_gross_cents:120}]};
const router = {back(){},forward(){},refresh(){},push(){},replace(){},prefetch:async()=>{}};
const view = (action: Parameters<typeof DeskProductChargeForm>[0]['action'], extra = {}) => h(AppRouterContext.Provider,{value:router},h(DeskProductChargeForm,{...props,...extra,action}));

test('desk product keyboard selection previews major units and posts only product intent', async () => {
  const calls: FormData[] = [];
  const ctx = render(view(async data => {calls.push(data);return {ok:true};}));
  assert.match(ctx.getByRole('button',{name:/Water/}).textContent ?? '',/1\.20/);
  const search = ctx.getByRole('searchbox');
  typeInto(search,'Water');fireEvent.keyDown(search,{key:'Enter'});
  assert.match(ctx.getByRole('status').textContent ?? '',/1[,.]20/);
  assert.equal(document.activeElement,ctx.getByRole('button',{name:'Post'}));
  click(ctx.getByRole('button',{name:'Post'}));await flush();
  assert.equal(calls.length,1);
  assert.equal(calls[0].get('reservation_id'),'reservation-a');
  assert.equal(calls[0].get('product_id'),'product-a');
  assert.equal(calls[0].get('quantity'),'1');
  assert.equal(calls[0].get('posting_date'),'2026-09-06');
  assert.equal(calls[0].get('target_window'),'main');
  assert.equal(calls[0].has('amount_cents'),false);
  assert.equal(calls[0].has('tax_rate_percent'),false);
  assert.match(String(calls[0].get('idempotency_key')),/^[a-f0-9-]{36}$/);
  assert.ok((ctx.container.textContent ?? '').includes(en.chargeSaved));
  ctx.unmount();
});

test('pending locks editing and prevents double submission; refresh keeps the operation', async () => {
  let finish!:()=>void;let calls=0;
  const action=async()=>{calls++;await new Promise<void>(resolve=>{finish=resolve;});return {ok:true as const};};
  const ctx=render(view(action));click(ctx.getByRole('button',{name:/Water/}));
  click(ctx.getByRole('button',{name:'Post'}));await flush();
  assert.equal(ctx.container.querySelector('input')?.matches(':disabled'),true);
  fireEvent.submit(ctx.container.querySelector('form')!);await flush();
  ctx.rerender(view(action,{products:[{...props.products[0],price_gross_cents:500}]}));
  assert.equal(calls,1);
  finish();await flush();
  assert.ok(ctx.getByRole('button',{name:en.anotherCharge}));ctx.unmount();
});

for (const mode of ['thrown','returned'] as const) test(`uncertain ${mode} response retries identical payload after a catalog refresh`, async () => {
  const calls: FormData[]=[];
  const action=async(data:FormData)=>{calls.push(data);if(calls.length===1){if(mode==='thrown') throw new Error('network');return {ok:false as const,error:'Unavailable'};}return {ok:true as const};};
  const ctx=render(view(action));click(ctx.getByRole('button',{name:/Water/}));click(ctx.getByRole('button',{name:'Post'}));await flush();
  assert.ok(ctx.getByRole('alert'));
  assert.equal(ctx.container.querySelector('input')?.matches(':disabled'),true);
  ctx.rerender(view(action,{today:'2026-09-07',products:[]}));
  click(ctx.getByRole('button',{name:en.retryCharge}));await flush();
  assert.equal(calls.length,2);assert.deepEqual([...calls[0]],[...calls[1]]);
  assert.equal(calls[1].get('posting_date'),'2026-09-06');ctx.unmount();
});

test('only explicit another charge after confirmed success creates a new token', async () => {
  const calls:FormData[]=[];
  const action=async(data:FormData)=>{calls.push(data);return {ok:true as const};};
  const ctx=render(view(action));click(ctx.getByRole('button',{name:/Water/}));click(ctx.getByRole('button',{name:'Post'}));await flush();
  ctx.rerender(view(action));
  fireEvent.submit(ctx.container.querySelector('form')!);await flush();assert.equal(calls.length,1);
  click(ctx.getByRole('button',{name:en.anotherCharge}));
  click(ctx.getByRole('button',{name:/Water/}));click(ctx.getByRole('button',{name:'Post'}));await flush();
  assert.equal(calls.length,2);assert.notEqual(calls[0].get('idempotency_key'),calls[1].get('idempotency_key'));ctx.unmount();
});
