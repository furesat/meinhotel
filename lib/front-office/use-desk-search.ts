'use client';
import { useEffect, useRef, useState } from 'react';
import type { FrontOfficeReservation } from './metrics';
export type DeskSearchAction = (query:string,offset:number)=>Promise<{ok:true;rows:FrontOfficeReservation[];hasMore:boolean}|{ok:false}>;
export function useDeskSearch(query:string,offset:number,enabled:boolean,action:DeskSearchAction,scope:unknown=undefined) {
  const [result,setResult]=useState<{scope:unknown;query:string;offset:number;rows:FrontOfficeReservation[];hasMore:boolean;error:boolean}|null>(null);
  const sequence=useRef(0);
  useEffect(()=>{
    const id=++sequence.current;
    if (!enabled || !query.trim()) return;
    let active=true;
    const timer=setTimeout(async()=>{
      try {
        const data=await action(query.trim(),offset);
        if(active && id===sequence.current) setResult({scope,query,offset,rows:data.ok?data.rows:[],hasMore:data.ok && data.hasMore,error:!data.ok});
      } catch { if(active && id===sequence.current) setResult({scope,query,offset,rows:[],hasMore:false,error:true}); }
    },250);
    return ()=>{active=false;clearTimeout(timer);};
  },[query,offset,enabled,action,scope]);
  const current=enabled && query.trim() && result?.query===query && result.offset===offset && result.scope===scope ? result : null;
  return {rows:current?.rows ?? [],hasMore:current?.hasMore ?? false,error:current?.error ?? false,loading:Boolean(enabled && query.trim() && !current)};
}
