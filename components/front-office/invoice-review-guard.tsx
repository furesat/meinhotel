'use client';
import {createContext,useContext,useState,type ReactNode} from 'react';
import {ConfirmSubmit} from '@/components/ui/confirm-submit';
const DirtyRecipient=createContext(false);
export function InvoiceReviewGuard({children,initial,hint}:{children:ReactNode;initial:Record<string,string>;hint:string}) {
  const [dirty,setDirty]=useState(false);
  return <DirtyRecipient.Provider value={dirty}><div className="space-y-3" onChangeCapture={event=>{
    const form=(event.target as HTMLElement).closest<HTMLFormElement>('form[data-invoice-recipient]');
    if(form) {const data=new FormData(form);setDirty(Object.entries(initial).some(([key,value])=>String(data.get(key) ?? '')!==value));}
  }}>{dirty && <p role="status" className="text-sm text-amber-800">{hint}</p>}{children}</div></DirtyRecipient.Provider>;
}
export function ReviewedInvoiceSubmit({message,children}:{message:string;children:ReactNode}) {
  return <ConfirmSubmit disabled={useContext(DirtyRecipient)} message={message}>{children}</ConfirmSubmit>;
}
