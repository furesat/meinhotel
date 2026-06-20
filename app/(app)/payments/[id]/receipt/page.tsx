import { notFound } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import type { Payment } from "@/types/domain";
export default async function ReceiptPage({params}:{params:Promise<{id:string}>}){const {id}=await params; const user=await requireUser(); const hotel=await getCurrentHotel(user.id); if(!hotel) notFound(); const lang=await getAppLanguage(); const s=getPaymentStrings(lang); const supabase=await createClient(); const {data:pData}=await supabase.from("payments").select("*").eq("id",id).eq("hotel_id",hotel.id).maybeSingle(); const p = pData as Payment | null; if(!p) notFound(); return <main className="mx-auto max-w-2xl space-y-4 bg-white p-8 print:p-0"><h1 className="text-2xl font-bold">{s.internalReceipt}</h1><div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{s.notOfficial}</div><dl className="grid grid-cols-2 gap-3 text-sm"><dt>ID</dt><dd>{p.id}</dd><dt>{s.type}</dt><dd>{s.types[p.type as 'charge']}</dd><dt>{s.method}</dt><dd>{s.methods[p.method as 'cash']}</dd><dt>{s.amount}</dt><dd>{formatMoneyCents(p.amount_cents,p.currency)}</dd><dt>{s.status}</dt><dd>{p.fiscal_status ? s.fiscal[p.fiscal_status as 'not_required'] : '—'}</dd><dt>{s.reference}</dt><dd>{p.reference??'—'}</dd></dl></main>}
