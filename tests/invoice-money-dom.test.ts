import {render,typeInto} from './helpers/dom';
import {createElement as h} from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import {MoneyInput} from '../components/ui/money-input';
test('invoice gross editor displays major units and submits signed integer cents',()=>{
 const ctx=render(h(MoneyInput,{name:'unit_price_gross_cents',label:'Gross',currency:'EUR',defaultCents:120,required:true,allowNegative:true}));
 const input=ctx.getByRole('textbox') as HTMLInputElement;
 assert.equal(input.value,'1,20');
 for(const [value,cents] of [['1','100'],['1,20','120'],['100','10000'],['-1,20','-120']]){typeInto(input,value);assert.equal(ctx.container.querySelector<HTMLInputElement>('[name=unit_price_gross_cents]')?.value,cents);}
 ctx.unmount();
});
