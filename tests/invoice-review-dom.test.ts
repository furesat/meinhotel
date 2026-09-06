import {render,typeInto} from './helpers/dom';
import {createElement as h} from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import {InvoiceReviewGuard,ReviewedInvoiceSubmit} from '../components/front-office/invoice-review-guard';
test('unsaved recipient edits prevent issuance until saved or restored',()=>{
 const view=(name:string)=>h(InvoiceReviewGuard,{key:name,initial:{bill_to_name:name},hint:'Save recipient',children:[h('form',{'data-invoice-recipient':true,key:'r'},h('input',{name:'bill_to_name',defaultValue:name})),h('form',{key:'i'},h(ReviewedInvoiceSubmit,{message:'Issue?',children:'Issue'}))]});
 const ctx=render(view('Guest A'));const issue=ctx.getByRole('button',{name:'Issue'});
 assert.equal(issue.matches(':disabled'),false);
 typeInto(ctx.getByRole('textbox'),'Guest B');assert.equal(issue.matches(':disabled'),true);assert.equal(ctx.getByRole('status').textContent,'Save recipient');
 typeInto(ctx.getByRole('textbox'),'Guest A');assert.equal(issue.matches(':disabled'),false);
 typeInto(ctx.getByRole('textbox'),'Guest B');ctx.rerender(view('Guest B'));assert.equal(ctx.getByRole('button',{name:'Issue'}).matches(':disabled'),false);ctx.unmount();
});
