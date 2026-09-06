import {render,flush} from './helpers/dom';
import {createElement as h} from 'react';
import {cleanup} from '@testing-library/react';
import test,{afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {useDeskSearch,type DeskSearchAction} from '../lib/front-office/use-desk-search';
import type {FrontOfficeReservation} from '../lib/front-office/metrics';
afterEach(cleanup);
function Harness({query,offset=0,enabled=true,action,scope}:{query:string;offset?:number;enabled?:boolean;action:DeskSearchAction;scope?:string}) {const r=useDeskSearch(query,offset,enabled,action,scope);return h('output',null,JSON.stringify(r));}
test('out of order search responses cannot open the previous guest',async()=>{
 const finish:Record<string,(value:Awaited<ReturnType<DeskSearchAction>>)=>void>={};
 const action:DeskSearchAction=q=>new Promise(resolve=>{finish[q]=resolve;});
 const ctx=render(h(Harness,{query:'old',action}));await flush(270);
 ctx.rerender(h(Harness,{query:'new',action}));await flush(270);
 finish.new({ok:true,rows:[{id:'new'} as FrontOfficeReservation],hasMore:false});await flush();
 finish.old({ok:true,rows:[{id:'old'} as FrontOfficeReservation],hasMore:true});await flush();
 assert.equal(JSON.parse(ctx.container.textContent!).rows[0].id,'new');
});
test('pagination hides the previous page until the new page arrives; errors are visible',async()=>{
 const calls:number[]=[];const action:DeskSearchAction=async(_q,offset)=>{calls.push(offset);return offset?{ok:false}:{ok:true,rows:[{id:'one'} as FrontOfficeReservation],hasMore:true};};
 const ctx=render(h(Harness,{query:'guest',action}));await flush(270);
 ctx.rerender(h(Harness,{query:'guest',offset:50,action}));
 assert.equal(JSON.parse(ctx.container.textContent!).loading,true);assert.equal(JSON.parse(ctx.container.textContent!).rows.length,0);
 await flush(270);assert.equal(JSON.parse(ctx.container.textContent!).error,true);assert.deepEqual(calls,[0,50]);
});
test('empty or loaded-only searches never call the server',async()=>{
 let calls=0;const action:DeskSearchAction=async()=>{calls++;return {ok:false};};
 const ctx=render(h(Harness,{query:'',action}));await flush(270);ctx.rerender(h(Harness,{query:'guest',enabled:false,action}));await flush(270);assert.equal(calls,0);
});

test('hotel or refreshed data scope immediately discards previous results',async()=>{
 const action:DeskSearchAction=async()=>({ok:true,rows:[{id:'old-tenant'} as FrontOfficeReservation],hasMore:false});
 const ctx=render(h(Harness,{query:'guest',action,scope:'hotel-a'}));await flush(270);
 ctx.rerender(h(Harness,{query:'guest',action,scope:'hotel-b'}));
 assert.equal(JSON.parse(ctx.container.textContent!).rows.length,0);assert.equal(JSON.parse(ctx.container.textContent!).loading,true);
});
