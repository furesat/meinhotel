import { render, flush } from './helpers/dom';
import { createElement as h } from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fireEvent } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { LanguageProvider } from '../components/i18n/language-context';
import { DeskDialog } from '../components/front-office/desk-dialog';
import { deskStrings } from '../lib/front-office/desk-i18n';

// Read the shortcut labels from the dictionary the dialog itself renders, so a
// deliberate terminology change stays a one-line dictionary edit instead of a
// broken test.
const en = deskStrings.en;

// jsdom has no browser top layer. Emulate opening only; native inert/focus trap
// still needs the manual Chromium acceptance case documented in the audit.
const prototype = window.HTMLDialogElement.prototype;
prototype.showModal = function () { this.setAttribute('open',''); };
prototype.close = function () { this.removeAttribute('open'); };
HTMLElement.prototype.scrollIntoView = function () {};

test('account F3/F4 focus contextual controls, Esc returns to the same queue', async () => {
  const paths: string[] = [];
  const router = { back(){}, forward(){}, refresh(){}, push(){}, replace(path:string){paths.push(path);}, prefetch:async()=>{} };
  const ctx = render(h(AppRouterContext.Provider, {value:router}, h(LanguageProvider,{language:'en',children:
    h(DeskDialog,{title:'201 · Test guest',returnTo:'/reception?filter=departures',reservationId:'test',sections:['charge','payment','invoices'],children:[
      h('details',{key:'c',id:'desk-charge'},h('summary',null,'Charge'),h('input',{'aria-label':'Product'})),
      h('section',{key:'p',id:'desk-payment'},h('input',{'aria-label':'Amount'})),
      h('section',{key:'i',id:'desk-invoices'},h('a',{href:'/invoices/test'},'Invoice')),
    ]})
  })));
  await flush();
  const dialog = ctx.container.querySelector('dialog')!;
  assert.equal(dialog.getAttribute('aria-labelledby'),'desk-account-title');
  fireEvent.keyDown(dialog,{key:'F2'});
  assert.equal(ctx.container.querySelector<HTMLDetailsElement>('#desk-charge')?.open,true);
  assert.equal(document.activeElement,ctx.container.querySelector('#desk-charge input'));
  fireEvent.keyDown(dialog,{key:'F3'});
  assert.equal(document.activeElement,ctx.container.querySelector('#desk-payment input'));
  fireEvent.keyDown(dialog,{key:'F4'});
  assert.equal(document.activeElement,ctx.container.querySelector('#desk-invoices a'));
  fireEvent.click(ctx.getByRole('button',{name:`F2 · ${en.extra}`}));
  assert.equal(document.activeElement,ctx.container.querySelector('#desk-charge input'));
  fireEvent(dialog,new Event('cancel',{bubbles:false,cancelable:true}));
  assert.deepEqual(paths,['/reception?filter=departures']);
  ctx.unmount();
});

test('offline disables posting and restores the reservation opener on close', async () => {
  const opener = document.createElement('button');opener.dataset.deskReservation='test';document.body.append(opener);
  Object.defineProperty(navigator,'onLine',{value:false,configurable:true});
  const router = {back(){},forward(){},refresh(){},push(){},replace(){},prefetch:async()=>{}};
  const ctx = render(h(AppRouterContext.Provider,{value:router},h(DeskDialog,{title:'Test',returnTo:'/reception',reservationId:'test',children:h('button',null,'Record')})));
  await flush();
  assert.equal(ctx.container.querySelector('fieldset')?.disabled,true);
  assert.ok(ctx.container.querySelector('[role=alert]'));
  ctx.unmount();
  assert.equal(document.activeElement,opener);
  opener.remove();Object.defineProperty(navigator,'onLine',{value:true,configurable:true});
});

test('opening a contextual invoice focuses its review without closing the account',async()=>{
 const router={back(){},forward(){},refresh(){},push(){},replace(){},prefetch:async()=>{}};
 const ctx=render(h(AppRouterContext.Provider,{value:router},h(DeskDialog,{title:'Guest',returnTo:'/reception',reservationId:'test',reviewId:'invoice-a',children:h('section',{id:'desk-invoice-review',tabIndex:-1},'Invoice review')})));
 await flush();assert.equal(document.activeElement,ctx.container.querySelector('#desk-invoice-review'));ctx.unmount();
});
