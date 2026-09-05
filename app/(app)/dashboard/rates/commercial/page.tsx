/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { saveCommercialAgencyAction } from "@/server/actions/commercial-agencies";
import {
  saveAgencyCommercialProfileAction,
  saveAgencyContractAction,
  saveCommercialPriceCodeAction,
  saveContractRatePeriodAction,
  transitionAgencyContractAction,
} from "@/server/actions/commercial-pricing-admin";

export const metadata = { title: "Commercial Pricing | MeinHotel" };

const FIELD = "h-10 w-full rounded-xl border bg-white px-3 text-sm";
const AREA = "min-h-24 w-full rounded-xl border bg-white px-3 py-2 text-sm";
const TABS = [
  ["agencies", "Acenteler"],
  ["price-codes", "Price Codes"],
  ["contracts", "Kontratlar"],
] as const;

type Tab = (typeof TABS)[number][0];

function euro(cents: number | null | undefined) {
  return cents == null ? "" : (Number(cents) / 100).toFixed(2);
}

function money(cents: number | null | undefined, currency = "EUR") {
  if (cents == null) return "—";
  return `${(Number(cents) / 100).toFixed(2)} ${currency}`;
}

function label(row: any) {
  return [row?.code, row?.commercial_name || row?.name].filter(Boolean).join(" · ") || "—";
}

function statusClass(status: string) {
  if (status === "active") return "bg-emerald-100 text-emerald-800";
  if (status === "approved") return "bg-blue-100 text-blue-800";
  if (status === "inactive" || status === "archived") return "bg-slate-100 text-slate-700";
  return "bg-amber-100 text-amber-800";
}

export default async function CommercialPricingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const params = await searchParams;
  const tab: Tab = TABS.some(([key]) => key === params.tab) ? (params.tab as Tab) : "agencies";
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return <div className="rounded-xl border bg-white p-6">Önce bir otel seç.</div>;

  const supabase: any = await createClient();
  const { data: member } = await supabase
    .from("hotel_members")
    .select("role")
    .eq("hotel_id", hotel.id)
    .eq("user_id", user.id)
    .maybeSingle();
  const role = member?.role ?? "";
  const canAgency = hasPermission(role, "agency.manage");
  const canRates = hasPermission(role, "rates.manage");
  const canContracts = hasPermission(role, "contract.manage");
  const canApprove = hasPermission(role, "contract.approve");
  const canAudit = hasPermission(role, "pricing.audit_read");

  const [agenciesR, profilesR, plansR, linksR, contractsR, periodsR] = await Promise.all([
    supabase.from("agencies").select("*").eq("hotel_id", hotel.id).order("code"),
    supabase.from("agency_commercial_profiles").select("*").eq("hotel_id", hotel.id),
    supabase.from("rate_plans").select("*").eq("hotel_id", hotel.id).order("code"),
    supabase.from("rate_plan_agencies").select("*").eq("hotel_id", hotel.id).eq("active", true),
    supabase.from("agency_contracts").select("*").eq("hotel_id", hotel.id).order("priority", { ascending: false }).order("contract_code"),
    supabase.from("contract_rate_periods").select("*").eq("hotel_id", hotel.id).order("stay_start", { ascending: false }),
  ]);
  const auditR = canAudit
    ? await supabase.from("commercial_pricing_audit").select("*").eq("hotel_id", hotel.id).order("created_at", { ascending: false }).limit(20)
    : { data: [] };

  const agencies = agenciesR.data ?? [];
  const profiles = profilesR.data ?? [];
  const plans = plansR.data ?? [];
  const links = linksR.data ?? [];
  const contracts = contractsR.data ?? [];
  const periods = periodsR.data ?? [];
  const audits = auditR.data ?? [];
  const hotelCurrency = String((hotel as any).currency || "EUR").toUpperCase();

  const agencyById = new Map(agencies.map((a: any) => [a.id, a]));
  const planById = new Map(plans.map((p: any) => [p.id, p]));
  const profileByAgency = new Map(profiles.map((p: any) => [p.agency_id, p]));
  const contractsByAgency = new Map<string, any[]>();
  for (const c of contracts) contractsByAgency.set(c.agency_id, [...(contractsByAgency.get(c.agency_id) ?? []), c]);
  const linksByPlan = new Map<string, any[]>();
  for (const l of links) linksByPlan.set(l.rate_plan_id, [...(linksByPlan.get(l.rate_plan_id) ?? []), l]);
  const periodsByContract = new Map<string, any[]>();
  for (const p of periods) periodsByContract.set(p.contract_id, [...(periodsByContract.get(p.contract_id) ?? []), p]);

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-600">Commercial pricing workspace</p>
            <h1 className="text-2xl font-semibold">Acenteden folioya tek ticari fiyat zinciri</h1>
            <p className="max-w-3xl text-sm text-gray-600">
              Agency → Price Code → Contract → Period → Resolver → immutable snapshot → folio. Legacy tekli rate-plan/acente yönetimi bu ekranda kullanılmaz.
            </p>
          </div>
          <Link href="/dashboard/rates" className="rounded-xl border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Rates ana sayfa</Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            ["Aktif acente", agencies.filter((a: any) => a.is_active !== false).length],
            ["Price code", plans.length],
            ["Aktif kontrat", contracts.filter((c: any) => c.status === "active").length],
            ["Fiyat periyodu", periods.length],
          ].map(([name, value]) => (
            <div key={String(name)} className="rounded-xl border bg-white p-4"><div className="text-2xl font-semibold">{value}</div><div className="text-xs text-gray-500">{name}</div></div>
          ))}
        </div>
      </header>

      <nav className="flex flex-wrap gap-2 rounded-xl border bg-white p-2">
        {TABS.map(([key, name]) => (
          <Link key={key} href={`/dashboard/rates/commercial?tab=${key}`} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === key ? "bg-slate-900 text-white" : "hover:bg-slate-100"}`}>{name}</Link>
        ))}
      </nav>

      {!canAgency && !canRates && !canContracts ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Bu ticari yapılandırmayı okuyabilirsin, fakat değiştirme yetkin yok.</div>
      ) : null}

      {tab === "agencies" ? (
        <section className="space-y-4">
          {canAgency ? (
            <details className="rounded-xl border bg-white" open={!agencies.length}>
              <summary className="cursor-pointer p-4 font-medium">Yeni acente / şirket</summary>
              <form action={saveCommercialAgencyAction} className="grid gap-3 border-t p-4 md:grid-cols-3 lg:grid-cols-4">
                <label className="text-sm">Kod<input name="code" required className={FIELD} placeholder="TUI" /></label>
                <label className="text-sm">Ad<input name="name" required className={FIELD} placeholder="TUI Austria" /></label>
                <label className="text-sm">Tip<select name="type" className={FIELD} defaultValue="agency"><option value="agency">Agency</option><option value="tour_operator">Tour operator</option><option value="ota">OTA</option><option value="company">Company</option></select></label>
                <label className="text-sm">Komisyon %<input name="commission_percent" type="number" min="0" max="100" step="0.001" className={FIELD} /></label>
                <label className="text-sm">Yetkili<input name="contact_person" className={FIELD} /></label>
                <label className="text-sm">E-posta<input name="email" type="email" className={FIELD} /></label>
                <label className="text-sm">Telefon<input name="phone" className={FIELD} /></label>
                <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="is_active" defaultChecked /> Aktif</label>
                <label className="text-sm md:col-span-3 lg:col-span-4">Not<textarea name="notes" className={AREA} /></label>
                <button className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white md:col-span-3 lg:col-span-4">Acente oluştur</button>
              </form>
            </details>
          ) : null}

          <div className="grid gap-4">
            {agencies.map((agency: any) => {
              const profile: any = profileByAgency.get(agency.id) ?? {};
              const agencyContracts = contractsByAgency.get(agency.id) ?? [];
              return (
                <details key={agency.id} id={`agency-${agency.id}`} className="rounded-xl border bg-white">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-4 text-sm">
                    <b>{agency.code}</b><span>{agency.name}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{agency.type}</span>
                    {agency.is_active === false ? <span className="rounded bg-rose-100 px-2 py-0.5 text-xs text-rose-700">Pasif</span> : null}
                    <span className="ml-auto text-xs text-gray-500">{agencyContracts.length} kontrat · varsayılan {label(planById.get(profile.default_rate_plan_id))}</span>
                  </summary>
                  <div className="grid gap-5 border-t p-4 xl:grid-cols-2">
                    <form action={saveCommercialAgencyAction} className="grid gap-3 rounded-xl border bg-slate-50 p-4 md:grid-cols-2">
                      <input type="hidden" name="id" value={agency.id} />
                      <h3 className="font-medium md:col-span-2">Partner kartı</h3>
                      <label className="text-sm">Kod<input name="code" required defaultValue={agency.code ?? ""} className={FIELD} /></label>
                      <label className="text-sm">Ad<input name="name" required defaultValue={agency.name ?? ""} className={FIELD} /></label>
                      <label className="text-sm">Tip<select name="type" defaultValue={agency.type ?? "agency"} className={FIELD}><option value="agency">Agency</option><option value="tour_operator">Tour operator</option><option value="ota">OTA</option><option value="company">Company</option></select></label>
                      <label className="text-sm">Komisyon %<input name="commission_percent" type="number" min="0" max="100" step="0.001" defaultValue={agency.commission_percent ?? ""} className={FIELD} /></label>
                      <label className="text-sm">Yetkili<input name="contact_person" defaultValue={agency.contact_person ?? ""} className={FIELD} /></label>
                      <label className="text-sm">E-posta<input name="email" type="email" defaultValue={agency.email ?? ""} className={FIELD} /></label>
                      <label className="text-sm">Telefon<input name="phone" defaultValue={agency.phone ?? ""} className={FIELD} /></label>
                      <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={agency.is_active !== false} /> Aktif</label>
                      <label className="text-sm md:col-span-2">Not<textarea name="notes" defaultValue={agency.notes ?? ""} className={AREA} /></label>
                      {canAgency ? <button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white md:col-span-2">Partner kartını kaydet</button> : null}
                    </form>

                    <form action={saveAgencyCommercialProfileAction} className="grid gap-3 rounded-xl border bg-slate-50 p-4 md:grid-cols-2">
                      <input type="hidden" name="agency_id" value={agency.id} />
                      <h3 className="font-medium md:col-span-2">Ticari varsayılanlar</h3>
                      <label className="text-sm">Varsayılan Price Code<select name="default_rate_plan_id" defaultValue={profile.default_rate_plan_id ?? ""} className={FIELD}><option value="">—</option>{plans.map((p: any) => <option key={p.id} value={p.id}>{label(p)}</option>)}</select></label>
                      <label className="text-sm">Varsayılan kontrat<select name="default_contract_id" defaultValue={profile.default_contract_id ?? ""} className={FIELD}><option value="">—</option>{agencyContracts.map((c: any) => <option key={c.id} value={c.id}>{c.contract_code} · {c.contract_name}</option>)}</select></label>
                      <label className="text-sm">Para birimi<input name="default_currency" defaultValue={profile.default_currency ?? hotelCurrency} maxLength={3} className={FIELD} /></label>
                      <label className="text-sm">Varsayılan ödeyen<select name="default_payer" defaultValue={profile.default_payer ?? "guest"} className={FIELD}><option value="guest">Guest</option><option value="agency">Agency</option><option value="company">Company</option></select></label>
                      <label className="text-sm">Kredi limiti<input name="credit_limit" type="number" min="0" step="0.01" defaultValue={euro(profile.credit_limit_cents)} className={FIELD} /></label>
                      <label className="text-sm">Ticari komisyon %<input name="commission_percent" type="number" min="0" max="100" step="0.001" defaultValue={profile.commission_percent ?? ""} className={FIELD} /></label>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="open_account_active" defaultChecked={profile.open_account_active === true} /> Açık hesap</label>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="commission_included" defaultChecked={profile.commission_included === true} /> Komisyon dahil</label>
                      <label className="text-sm md:col-span-2">Ticari not<textarea name="notes" defaultValue={profile.notes ?? ""} className={AREA} /></label>
                      {canAgency ? <button className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white md:col-span-2">Ticari profili kaydet</button> : null}
                    </form>
                  </div>
                </details>
              );
            })}
            {!agencies.length ? <div className="rounded-xl border bg-white p-6 text-sm text-gray-500">Henüz acente yok.</div> : null}
          </div>
        </section>
      ) : null}

      {tab === "price-codes" ? (
        <section className="space-y-4">
          {canRates ? (
            <details className="rounded-xl border bg-white" open={!plans.length}>
              <summary className="cursor-pointer p-4 font-medium">Yeni Price Code</summary>
              <PriceCodeForm hotelCurrency={hotelCurrency} agencies={agencies} />
            </details>
          ) : null}
          <div className="grid gap-4">
            {plans.map((plan: any) => (
              <details key={plan.id} className="rounded-xl border bg-white">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-4 text-sm">
                  <b>{plan.code}</b><span>{plan.commercial_name || plan.name}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{plan.price_source || "hotel_daily"}</span>
                  {plan.b2c_visible ? <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">B2C</span> : null}
                  {plan.b2b_visible ? <span className="rounded bg-blue-100 px-2 py-0.5 text-xs text-blue-800">B2B</span> : null}
                  <span className="ml-auto text-xs text-gray-500">{(linksByPlan.get(plan.id) ?? []).length} acente bağlantısı</span>
                </summary>
                <PriceCodeForm hotelCurrency={hotelCurrency} agencies={agencies} plan={plan} links={linksByPlan.get(plan.id) ?? []} canSave={canRates} />
              </details>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "contracts" ? (
        <section className="space-y-4">
          {canContracts ? (
            <details className="rounded-xl border bg-white" open={!contracts.length}>
              <summary className="cursor-pointer p-4 font-medium">Yeni kontrat</summary>
              <ContractForm agencies={agencies} plans={plans} currency={hotelCurrency} />
            </details>
          ) : null}
          <div className="grid gap-4">
            {contracts.map((contract: any) => {
              const contractPeriods = periodsByContract.get(contract.id) ?? [];
              return (
                <details key={contract.id} className="rounded-xl border bg-white">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-4 text-sm">
                    <b>{contract.contract_code}</b><span>{contract.contract_name}</span>
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${statusClass(contract.status)}`}>{contract.status}</span>
                    <span className="text-xs text-gray-500">{label(agencyById.get(contract.agency_id))} · {label(planById.get(contract.contract_rate_plan_id))}</span>
                    <span className="ml-auto text-xs text-gray-500">{contractPeriods.length} periyot</span>
                  </summary>
                  <div className="space-y-5 border-t p-4">
                    <ContractForm agencies={agencies} plans={plans} currency={hotelCurrency} contract={contract} canSave={canContracts} />
                    {canApprove ? (
                      <div className="flex flex-wrap gap-2 rounded-xl border bg-slate-50 p-3">
                        {contract.status === "draft" ? <StatusButton id={contract.id} target="approved" label="Onayla" /> : null}
                        {contract.status === "approved" ? <StatusButton id={contract.id} target="active" label="Aktifleştir" /> : null}
                        {contract.status === "active" ? <StatusButton id={contract.id} target="inactive" label="Pasife al" /> : null}
                        {contract.status === "inactive" ? <StatusButton id={contract.id} target="active" label="Tekrar aktifleştir" /> : null}
                        {contract.status !== "archived" ? <StatusButton id={contract.id} target="archived" label="Arşivle" secondary /> : null}
                      </div>
                    ) : null}

                    <div className="space-y-3 rounded-xl border bg-slate-50 p-4">
                      <div className="flex items-center justify-between"><h3 className="font-medium">Contract rate periods</h3><span className="text-xs text-gray-500">NULL = tanımsız, 0 = gerçek sıfır fiyat ve DB onayı gerekir</span></div>
                      {contractPeriods.map((period: any) => (
                        <PeriodForm key={period.id} contract={contract} period={period} currency={hotelCurrency} canSave={canContracts} />
                      ))}
                      {canContracts ? <PeriodForm contract={contract} currency={hotelCurrency} /> : null}
                    </div>
                  </div>
                </details>
              );
            })}
            {!contracts.length ? <div className="rounded-xl border bg-white p-6 text-sm text-gray-500">Henüz kontrat yok.</div> : null}
          </div>
        </section>
      ) : null}

      {canAudit && audits.length ? (
        <details className="rounded-xl border bg-white">
          <summary className="cursor-pointer p-4 font-medium">Son ticari audit hareketleri ({audits.length})</summary>
          <div className="divide-y border-t">
            {audits.map((a: any) => <div key={a.id} className="grid gap-1 px-4 py-3 text-sm md:grid-cols-[160px_160px_1fr_140px]"><span className="font-medium">{a.action}</span><span className="text-gray-600">{a.entity_type}</span><span className="truncate text-gray-600">{a.reason || a.entity_id}</span><span className="text-xs text-gray-400">{a.created_at ? new Date(a.created_at).toLocaleString() : ""}</span></div>)}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function PriceCodeForm({ hotelCurrency, agencies, plan, links = [], canSave = true }: { hotelCurrency: string; agencies: any[]; plan?: any; links?: any[]; canSave?: boolean }) {
  const linked = new Set(links.map((l: any) => l.agency_id));
  const defaultAgency = links.find((l: any) => l.is_default)?.agency_id ?? "";
  return (
    <form action={saveCommercialPriceCodeAction} className="grid gap-3 border-t p-4 md:grid-cols-3 lg:grid-cols-4">
      <input type="hidden" name="id" value={plan?.id ?? ""} />
      <label className="text-sm">Kod<input name="code" required defaultValue={plan?.code ?? ""} className={FIELD} placeholder="TUI-S26" /></label>
      <label className="text-sm">İç ad<input name="name" required defaultValue={plan?.name ?? ""} className={FIELD} placeholder="TUI Summer 2026" /></label>
      <label className="text-sm">Ticari ad<input name="commercial_name" defaultValue={plan?.commercial_name ?? ""} className={FIELD} placeholder="Sommer Vertrag" /></label>
      <label className="text-sm">Para birimi<input name="currency" required maxLength={3} defaultValue={plan?.currency ?? hotelCurrency} className={FIELD} /></label>
      <label className="text-sm">Fiyat kaynağı<select name="price_source" defaultValue={plan?.price_source ?? "contract_daily"} className={FIELD}><option value="contract_daily">Contract daily</option><option value="hotel_daily">Hotel daily</option><option value="derived">Derived</option></select></label>
      <label className="text-sm">Komisyon tipi<select name="commission_type" defaultValue={plan?.commission_type ?? "none"} className={FIELD}><option value="none">None</option><option value="percent">Percent</option><option value="fixed">Fixed</option></select></label>
      <label className="text-sm">Komisyon değeri<input name="commission_value" type="number" min="0" step="0.001" defaultValue={plan?.commission_value ?? 0} className={FIELD} /></label>
      <label className="text-sm">Markup %<input name="markup_percent" type="number" min="0" step="0.001" defaultValue={plan?.markup_percent ?? 0} className={FIELD} /></label>
      <div className="flex flex-wrap items-center gap-4 text-sm md:col-span-3 lg:col-span-4">
        <label className="flex items-center gap-2"><input type="checkbox" name="b2b_visible" defaultChecked={plan ? plan.b2b_visible !== false : true} /> B2B görünür</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="b2c_visible" defaultChecked={plan?.b2c_visible === true} /> B2C görünür</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="commission_included" defaultChecked={plan?.commission_included === true} /> Komisyon dahil</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="tax_included" defaultChecked={plan ? plan.tax_included !== false : true} /> Vergi dahil</label>
      </div>
      <div className="rounded-xl border bg-slate-50 p-3 md:col-span-2 lg:col-span-3">
        <div className="mb-2 text-sm font-medium">Bağlı acenteler (M:N kanonik bağlantı)</div>
        <div className="grid max-h-48 gap-2 overflow-auto sm:grid-cols-2 xl:grid-cols-3">
          {agencies.map((a: any) => <label key={a.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="agency_ids" value={a.id} defaultChecked={linked.has(a.id)} /> <span>{a.code} · {a.name}</span></label>)}
          {!agencies.length ? <span className="text-sm text-gray-500">Önce bir acente oluştur.</span> : null}
        </div>
      </div>
      <label className="text-sm">Bu code hangi acentede default?<select name="default_agency_id" defaultValue={defaultAgency} className={FIELD}><option value="">Hiçbiri</option>{agencies.map((a: any) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
      <label className="text-sm md:col-span-3 lg:col-span-4">Ticari not<textarea name="notes" defaultValue={plan?.commercial_notes ?? ""} className={AREA} /></label>
      {canSave ? <button className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white md:col-span-3 lg:col-span-4">Price Code kaydet</button> : null}
    </form>
  );
}

function ContractForm({ agencies, plans, currency, contract, canSave = true }: { agencies: any[]; plans: any[]; currency: string; contract?: any; canSave?: boolean }) {
  return (
    <form action={saveAgencyContractAction} className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-3 lg:grid-cols-4">
      <input type="hidden" name="id" value={contract?.id ?? ""} />
      <label className="text-sm">Acente<select name="agency_id" required defaultValue={contract?.agency_id ?? ""} className={FIELD}><option value="" disabled>Seç</option>{agencies.map((a: any) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
      <label className="text-sm">Kontrat kodu<input name="contract_code" required defaultValue={contract?.contract_code ?? ""} className={FIELD} /></label>
      <label className="text-sm">Kontrat adı<input name="contract_name" required defaultValue={contract?.contract_name ?? ""} className={FIELD} /></label>
      <label className="text-sm">Price Code<select name="contract_rate_plan_id" defaultValue={contract?.contract_rate_plan_id ?? ""} className={FIELD}><option value="">—</option>{plans.map((p: any) => <option key={p.id} value={p.id}>{label(p)}</option>)}</select></label>
      <label className="text-sm">Stay başlangıç<input name="stay_start" type="date" defaultValue={contract?.stay_start ?? ""} className={FIELD} /></label>
      <label className="text-sm">Stay bitiş<input name="stay_end" type="date" defaultValue={contract?.stay_end ?? ""} className={FIELD} /></label>
      <label className="text-sm">Sales başlangıç<input name="sales_start" type="date" defaultValue={contract?.sales_start ?? ""} className={FIELD} /></label>
      <label className="text-sm">Sales bitiş<input name="sales_end" type="date" defaultValue={contract?.sales_end ?? ""} className={FIELD} /></label>
      <label className="text-sm">Para birimi<input name="currency" required maxLength={3} defaultValue={contract?.currency ?? currency} className={FIELD} /></label>
      <label className="text-sm">Priority<input name="priority" type="number" defaultValue={contract?.priority ?? 100} className={FIELD} /></label>
      <label className="text-sm">Komisyon tipi<select name="commission_type" defaultValue={contract?.commission_type ?? "none"} className={FIELD}><option value="none">None</option><option value="percent">Percent</option><option value="fixed">Fixed</option></select></label>
      <label className="text-sm">Komisyon değeri<input name="commission_value" type="number" min="0" step="0.001" defaultValue={contract?.commission_value ?? 0} className={FIELD} /></label>
      <div className="flex items-center gap-4 text-sm md:col-span-3 lg:col-span-4"><label className="flex items-center gap-2"><input type="checkbox" name="commission_included" defaultChecked={contract?.commission_included === true} /> Komisyon dahil</label><label className="flex items-center gap-2"><input type="checkbox" name="tax_included" defaultChecked={contract ? contract.tax_included !== false : true} /> Vergi dahil</label></div>
      <label className="text-sm md:col-span-3 lg:col-span-4">Not<textarea name="notes" defaultValue={contract?.notes ?? ""} className={AREA} /></label>
      {canSave ? <button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white md:col-span-3 lg:col-span-4">{contract ? "Kontratı kaydet" : "Draft kontrat oluştur"}</button> : null}
    </form>
  );
}

function StatusButton({ id, target, label: buttonLabel, secondary = false }: { id: string; target: "approved" | "active" | "inactive" | "archived"; label: string; secondary?: boolean }) {
  return <form action={transitionAgencyContractAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="target" value={target} /><input type="hidden" name="reason" value={`workspace:${target}`} /><button className={`rounded-lg px-3 py-2 text-sm font-medium ${secondary ? "border bg-white" : "bg-blue-600 text-white"}`}>{buttonLabel}</button></form>;
}

function PeriodForm({ contract, period, currency, canSave = true }: { contract: any; period?: any; currency: string; canSave?: boolean }) {
  return (
    <form action={saveContractRatePeriodAction} className="grid gap-2 rounded-xl border bg-white p-3 md:grid-cols-4 xl:grid-cols-8">
      <input type="hidden" name="id" value={period?.id ?? ""} /><input type="hidden" name="contract_id" value={contract.id} /><input type="hidden" name="rate_plan_id" value={period?.rate_plan_id ?? contract.contract_rate_plan_id ?? ""} />
      <label className="text-xs">Başlangıç<input name="stay_start" required type="date" defaultValue={period?.stay_start ?? contract.stay_start ?? ""} className={FIELD} /></label>
      <label className="text-xs">Bitiş<input name="stay_end" required type="date" defaultValue={period?.stay_end ?? contract.stay_end ?? ""} className={FIELD} /></label>
      <label className="text-xs">Currency<input name="currency" required maxLength={3} defaultValue={period?.currency ?? contract.currency ?? currency} className={FIELD} /></label>
      <label className="text-xs">Priority<input name="priority" type="number" defaultValue={period?.priority ?? 100} className={FIELD} /></label>
      <label className="text-xs">Base occ.<input name="base_occupancy" type="number" min="1" max="20" defaultValue={period?.base_occupancy ?? ""} className={FIELD} /></label>
      <label className="text-xs">Single<input name="single" type="number" min="0" step="0.01" defaultValue={euro(period?.single_cents)} className={FIELD} /></label>
      <label className="text-xs">Double<input name="double" type="number" min="0" step="0.01" defaultValue={euro(period?.double_cents)} className={FIELD} /></label>
      <label className="text-xs">Triple<input name="triple" type="number" min="0" step="0.01" defaultValue={euro(period?.triple_cents)} className={FIELD} /></label>
      <label className="text-xs">Quad<input name="quad" type="number" min="0" step="0.01" defaultValue={euro(period?.quad_cents)} className={FIELD} /></label>
      <label className="text-xs">Extra bed<input name="extra_bed" type="number" min="0" step="0.01" defaultValue={euro(period?.extra_bed_cents)} className={FIELD} /></label>
      <label className="text-xs">Extra adult<input name="extra_adult" type="number" min="0" step="0.01" defaultValue={euro(period?.extra_adult_cents)} className={FIELD} /></label>
      <label className="text-xs">Durum<select name="approval_status" defaultValue={period?.approval_status ?? "draft"} className={FIELD}><option value="draft">draft</option><option value="approved">approved</option><option value="active">active</option><option value="archived">archived</option></select></label>
      <label className="text-xs md:col-span-4 xl:col-span-7">Not<input name="notes" defaultValue={period?.notes ?? ""} className={FIELD} /></label>
      {canSave ? <button className="self-end rounded-xl bg-blue-600 px-3 py-2 text-sm font-medium text-white">{period ? "Periyodu kaydet" : "Periyot ekle"}</button> : null}
      {period ? <div className="text-xs text-gray-500 md:col-span-4 xl:col-span-8">Mevcut toplam örnek: double {money(period.double_cents, period.currency)}</div> : null}
    </form>
  );
}
