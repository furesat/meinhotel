/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getAppLanguage } from "@/lib/i18n";
import { getQuickPostingStrings } from "@/lib/quick-posting-i18n";
import { canPostManualAmount } from "@/lib/pos/quick-posting";
import {
  buildReservationFolioBalances,
  type ReservationBalanceEntry,
  type ReservationBalancePayment,
} from "@/lib/payments/folio";
import {
  QuickPosting,
  type QuickPostingProductOption,
  type QuickPostingReservation,
  type QuickPostingRevenueOption,
} from "@/components/pos/quick-posting";

const BALANCE_CHUNK = 400;
const localeFor = (language: string) => (language === "en" ? "en-US" : language === "tr" ? "tr-TR" : "de-AT");

function guestName(g: any): string {
  if (!g) return "—";
  return (g.company_name || [g.first_name, g.last_name].filter(Boolean).join(" ") || "—").trim();
}

export default async function QuickPostingPage() {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return null;
  const hotel = membership.hotel;
  const language = await getAppLanguage();
  const s = getQuickPostingStrings(language);
  const locale = localeFor(language);
  const supabase = await createClient();

  const [reservationsRes, departmentsRes, revenueCodesRes, productsRes] = await Promise.all([
    // Default eligibility is enforced at the query (checked_in only) AND again by
    // the pure filter / server action — never confirmed future reservations.
    supabase
      .from("reservations")
      .select("id, status, folio_locked, check_in, check_out, rooms(number), guests(first_name,last_name,company_name)")
      .eq("hotel_id", hotel.id)
      .eq("status", "checked_in")
      .order("check_in", { ascending: false })
      .limit(300),
    (supabase.from("departments" as never) as any).select("id, name").eq("hotel_id", hotel.id),
    (supabase.from("revenue_codes" as never) as any)
      .select("id, code, name, department_id, is_active, posts_to_folio, tax_rates(rate_percent)")
      .eq("hotel_id", hotel.id)
      .order("code"),
    (supabase.from("products") as any)
      .select("id, code, name, unit_price_gross_cents, price_gross_cents, department_id, revenue_code_id")
      .eq("hotel_id", hotel.id)
      .eq("is_active", true)
      .order("name"),
  ]);

  const rawReservations = (reservationsRes.data ?? []) as any[];
  const departments = (departmentsRes.data ?? []) as any[];
  const revenueCodes = (revenueCodesRes.data ?? []) as any[];
  const products = (productsRes.data ?? []) as any[];

  // Folio balances for the in-house reservations (best-effort; "when available").
  const ids = rawReservations.map((r) => r.id);
  const payments: ReservationBalancePayment[] = [];
  const entries: ReservationBalanceEntry[] = [];
  for (let i = 0; i < ids.length; i += BALANCE_CHUNK) {
    const slice = ids.slice(i, i + BALANCE_CHUNK);
    const [payRes, folioRes] = await Promise.all([
      supabase.from("payments").select("reservation_id, type, amount_cents").eq("hotel_id", hotel.id).in("reservation_id", slice),
      (supabase.from("folio_entries" as never) as any).select("reservation_id, entry_type, amount_cents").eq("hotel_id", hotel.id).in("reservation_id", slice),
    ]);
    payments.push(...((payRes.data ?? []) as ReservationBalancePayment[]));
    entries.push(...((folioRes.data ?? []) as ReservationBalanceEntry[]));
  }
  const balances = buildReservationFolioBalances(payments, entries);

  const fmtDate = (value: unknown) => {
    if (!value || typeof value !== "string") return null;
    try {
      return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(value));
    } catch {
      return value;
    }
  };

  const reservations: QuickPostingReservation[] = rawReservations.map((r) => {
    const g = Array.isArray(r.guests) ? r.guests[0] : r.guests;
    const room = Array.isArray(r.rooms) ? r.rooms[0] : r.rooms;
    return {
      id: r.id,
      roomNumber: room?.number ?? null,
      guestName: guestName(g),
      firstName: g?.first_name ?? null,
      lastName: g?.last_name ?? null,
      companyName: g?.company_name ?? null,
      checkIn: fmtDate(r.check_in),
      checkOut: fmtDate(r.check_out),
      balanceCents: balances[r.id]?.balance ?? null,
      folioLocked: r.folio_locked === true,
    };
  });

  const deptName = new Map(departments.map((d) => [d.id, d.name as string]));
  const rcById = new Map(revenueCodes.map((rc) => [rc.id, rc]));

  const productOptions: QuickPostingProductOption[] = products.map((p) => {
    const rc = p.revenue_code_id ? rcById.get(p.revenue_code_id) : null;
    const deptId = p.department_id ?? rc?.department_id ?? null;
    return {
      id: p.id,
      code: p.code ?? null,
      name: p.name ?? null,
      price_gross_cents: Number(p.price_gross_cents ?? p.unit_price_gross_cents ?? 0),
      tax_rate_percent: Number(rc?.tax_rates?.rate_percent ?? 0),
      department_label: deptId ? deptName.get(deptId) ?? null : null,
      revenue_code_label: rc ? [rc.code, rc.name].filter(Boolean).join(" · ") || rc.name || null : null,
    };
  });

  const revenueOptions: QuickPostingRevenueOption[] = revenueCodes
    .filter((rc) => rc.is_active !== false && rc.posts_to_folio !== false)
    .map((rc) => ({
      id: rc.id,
      code: rc.code ?? null,
      name: rc.name ?? null,
      tax_rate_percent: Number(rc.tax_rates?.rate_percent ?? 0),
      department_label: rc.department_id ? deptName.get(rc.department_id) ?? null : null,
    }));

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border bg-card p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{s.eyebrow}</p>
          <h1 className="text-3xl font-semibold">{s.title}</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{s.subtitle}</p>
        </div>
        <Link
          href="/bar-pos"
          className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--pms-border-strong,#e2e8f0)] bg-slate-50 px-5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
        >
          🍸 {s.openTerminal}
        </Link>
      </header>

      <QuickPosting
        currency={hotel.currency}
        locale={locale}
        canManual={canPostManualAmount(membership.role)}
        reservations={reservations}
        products={productOptions}
        revenueCodes={revenueOptions}
        strings={s}
      />
    </div>
  );
}
