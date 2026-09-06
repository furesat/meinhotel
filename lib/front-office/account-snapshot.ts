import { readDeskBalance } from './desk';
import type { Invoice, Payment } from '@/types/domain';
export type AccountEntry = {id:string;description:string;amount_cents:number;invoice_id:string|null;payment_id:string|null;entry_type:string;posting_date:string;source:string|null};
export function readAccountSnapshot(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as {balance:unknown;unbilled_cents:number;unbilled_count:number;entry_count:number;entries:AccountEntry[];invoices:Invoice[];fiscal_pending:boolean;last_payment:Payment|null};
  const balance=readDeskBalance(r.balance);
  if (!balance || ![r.unbilled_cents,r.unbilled_count,r.entry_count,balance.open_cents+r.unbilled_cents].every(Number.isSafeInteger) || r.unbilled_count<0 || r.entry_count<r.unbilled_count || !Array.isArray(r.entries) || !Array.isArray(r.invoices) || typeof r.fiscal_pending!=='boolean') return null;
  return {...r,balance,currentDueCents:balance.open_cents+r.unbilled_cents};
}
