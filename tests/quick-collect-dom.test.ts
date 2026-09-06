import { render, flush, click, typeInto } from './helpers/dom';
import { createElement as h } from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { QuickCollectForm } from '../components/payments/quick-collect-form';
import { getPaymentStrings } from '../lib/payments/i18n';
const props = {reservationId:'reservation-a', currency:'EUR', openBalanceCents:120, methods:['cash','card'] as ('cash'|'card')[], returnTo:'/reception?selected=reservation-a', strings:getPaymentStrings('en'),idempotencyKey:'initial-request-key',preserveRequestKey:true};
test('quick collect displays major units and submits integer cents with explicit context', async () => {
  const received: FormData[] = [];
  const ctx = render(h(QuickCollectForm,{...props,action:async form=>{received.push(form);}}));
  const input = ctx.getByRole('textbox');
  assert.equal((input as HTMLInputElement).value,'1,20');
  typeInto(input,'100'); click(ctx.getByRole('button',{name:'Card'}));await flush();
  assert.equal(received.length,1);
  assert.equal(received[0].get('amount_cents'),'10000');
  assert.equal(received[0].get('reservation_id'),'reservation-a');
  assert.equal(received[0].get('return_to'),'/reception?selected=reservation-a');
  assert.equal(received[0].get('method'),'card');
  assert.equal(received[0].get('idempotency_key'),'initial-request-key');
  ctx.unmount();
});
test('refresh preserves request identity and amount; pending prevents a second method submission', async () => {
  let finish!:()=>void;
  const action = async () => new Promise<void>(resolve=>{finish=resolve;});
  const ctx = render(h(QuickCollectForm,{...props,action}));
  typeInto(ctx.getByRole('textbox'),'1');
  ctx.rerender(h(QuickCollectForm,{...props,idempotencyKey:'new-server-render-key',action}));
  assert.equal(ctx.container.querySelector<HTMLInputElement>('[name=idempotency_key]')?.value,'initial-request-key');
  assert.equal((ctx.getByRole('textbox') as HTMLInputElement).value,'1');
  click(ctx.getByRole('button',{name:'Cash'}));await flush();
  for(const b of ctx.getAllByRole('button')) assert.equal(b.matches(':disabled'),true);
  finish();await flush();ctx.unmount();
});

test('a concurrent account refresh freezes the intent without rotating its idempotency key', async () => {
  const action = async () => {};
  const ctx = render(h(QuickCollectForm,{...props,accountVersion:'120:old',accountChangedLabel:'Account updated',action}));
  ctx.rerender(h(QuickCollectForm,{...props,openBalanceCents:20,accountVersion:'20:new',idempotencyKey:'new-render-key',accountChangedLabel:'Account updated',action}));
  assert.equal(ctx.container.querySelector<HTMLInputElement>('[name=idempotency_key]')?.value,'initial-request-key');
  for(const b of ctx.getAllByRole('button')) assert.equal(b.matches(':disabled'),true);
  assert.equal(ctx.getByRole('status').textContent,'Account updated');
  ctx.unmount();
});
