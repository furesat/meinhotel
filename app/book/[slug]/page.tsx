/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
import { createServiceClient } from "@/lib/supabase/service";
import { bookingWindowIssue, readBookingBrand, readOnlineBookingSettings } from "@/lib/booking/settings";
import { searchBookingOptions, type BookingOption } from "@/lib/booking/search";
import { createPublicBooking } from "@/server/actions/booking";
import { hotelToday } from "@/lib/front-office/metrics";
import { formatMoneyCents } from "@/lib/invoices/money";

// Live by design: every request re-reads the hotel's PMS settings, prices and
// availability, so a change in the PMS shows up on the very next page load.
export const dynamic = "force-dynamic";

export const metadata = { title: "Online Rezervasyon" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELD = "h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-500";

type Params = { slug: string };
type Query = { check_in?: string; check_out?: string; adults?: string; children?: string; error?: string; done?: string; ref?: string };

async function resolveHotel(db: any, slug: string) {
  if (UUID_RE.test(slug)) {
    const { data } = await db.from("hotels").select("id, name, currency, timezone, settings").eq("id", slug).maybeSingle();
    if (data) return data;
  }
  const { data } = await db
    .from("hotels")
    .select("id, name, currency, timezone, settings")
    .eq("settings->hotelDefinition->profile->>subdomain", slug)
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

export default async function PublicBookingPage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Query>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const db = createServiceClient();
  if (!db) return <Shell title="Online Rezervasyon"><Notice text="Online rezervasyon henüz yapılandırılmadı." /></Shell>;
  const hotel = await resolveHotel(db, slug);
  if (!hotel) return <Shell title="Online Rezervasyon"><Notice text="Otel bulunamadı." /></Shell>;

  const online = readOnlineBookingSettings(hotel.settings);
  const brand = readBookingBrand(hotel.settings);
  const accent = brand.primaryColor ?? "#1d4ed8";
  const today = hotelToday(hotel.timezone);

  if (!online.enabled)
    return (
      <Shell title={hotel.name} logoUrl={brand.logoUrl} accent={accent}>
        <Notice text="Online rezervasyon şu anda kapalı. Lütfen otelle iletişime geçin." />
      </Shell>
    );

  const checkIn = query.check_in ?? "";
  const checkOut = query.check_out ?? "";
  const adults = Math.max(1, Number(query.adults ?? "2") || 2);
  const childAges = (query.children ?? "")
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number)
    .filter((age) => Number.isInteger(age) && age >= 0 && age <= 17);

  let options: BookingOption[] = [];
  let issue: string | null = null;
  const searched = Boolean(checkIn && checkOut);
  if (searched) {
    issue = bookingWindowIssue(online, { checkIn, checkOut, adults, childCount: childAges.length, today });
    if (!issue) options = await searchBookingOptions(db, hotel, online, { checkIn, checkOut, adults, childAges });
  }

  return (
    <Shell title={hotel.name} logoUrl={brand.logoUrl} accent={accent} whatsapp={online.whatsapp}>
      {brand.description ? <p className="mx-auto max-w-2xl text-center text-sm text-slate-600">{brand.description}</p> : null}

      {query.done ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
          <p className="text-lg font-semibold text-emerald-800">Rezervasyon talebiniz alındı ✓</p>
          {query.ref ? <p className="mt-1 text-sm text-emerald-700">Referans kodunuz: <b>{query.ref}</b></p> : null}
          <p className="mt-1 text-sm text-emerald-700">Onay bilgileri e-posta adresinize iletilecektir.</p>
        </div>
      ) : null}
      {query.error ? <Notice text={query.error} tone="error" /> : null}

      <form method="GET" className="grid gap-3 rounded-2xl border bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs font-semibold text-slate-600">Giriş
          <input type="date" name="check_in" required min={today} defaultValue={checkIn} className={FIELD} />
        </label>
        <label className="text-xs font-semibold text-slate-600">Çıkış
          <input type="date" name="check_out" required defaultValue={checkOut} className={FIELD} />
        </label>
        <label className="text-xs font-semibold text-slate-600">Yetişkin
          <input type="number" name="adults" min={1} max={online.maxAdults ?? 12} defaultValue={adults} className={FIELD} />
        </label>
        {!online.couplesOnly ? (
          <label className="text-xs font-semibold text-slate-600">Çocuk yaşları
            <input name="children" placeholder="örn. 4, 9" defaultValue={query.children ?? ""} className={FIELD} />
          </label>
        ) : (
          <p className="self-end pb-3 text-xs text-slate-500">Yalnızca yetişkin</p>
        )}
        <button className="h-11 self-end rounded-xl px-4 text-sm font-semibold text-white" style={{ background: accent }}>
          Müsaitlik ara
        </button>
      </form>

      {searched && issue ? <Notice text={issue} tone="error" /> : null}
      {searched && !issue && !options.length ? (
        <Notice text="Bu tarihlerde uygun oda bulunamadı. Farklı tarihler deneyebilirsiniz." />
      ) : null}

      <div className="grid gap-4">
        {options.map((option) => (
          <div key={`${option.roomTypeId}-${option.ratePlanId}`} className="rounded-2xl border bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">{option.roomTypeName}</h3>
                <p className="text-sm text-slate-600">
                  {option.boardName ?? option.mealPlan} · {option.ratePlanName}
                  {option.refundable ? " · Ücretsiz iptal" : " · İade edilmez"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {option.nights} gece · {option.availableRooms} oda kaldı
                </p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold" style={{ color: accent }}>
                  {formatMoneyCents(option.totalCents, option.currency)}
                </p>
                <p className="text-xs text-slate-500">vergiler dahil toplam</p>
              </div>
            </div>
            <details className="mt-3">
              <summary
                className="inline-flex h-10 cursor-pointer list-none items-center rounded-xl px-4 text-sm font-semibold text-white [&::-webkit-details-marker]:hidden"
                style={{ background: accent }}
              >
                Rezervasyon yap
              </summary>
              <form action={createPublicBooking} className="mt-3 grid gap-3 rounded-xl border bg-slate-50 p-4 sm:grid-cols-2">
                <input type="hidden" name="hotel_id" value={hotel.id} />
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="room_type_id" value={option.roomTypeId} />
                <input type="hidden" name="rate_plan_id" value={option.ratePlanId} />
                <input type="hidden" name="check_in" value={checkIn} />
                <input type="hidden" name="check_out" value={checkOut} />
                <input type="hidden" name="adults" value={adults} />
                <input type="hidden" name="child_ages" value={childAges.join(",")} />
                <label className="text-xs font-semibold text-slate-600">Ad *<input name="first_name" required className={FIELD} /></label>
                <label className="text-xs font-semibold text-slate-600">Soyad *<input name="last_name" required className={FIELD} /></label>
                <label className="text-xs font-semibold text-slate-600">E-posta *<input name="email" type="email" required className={FIELD} /></label>
                <label className="text-xs font-semibold text-slate-600">Telefon *<input name="phone" required className={FIELD} /></label>
                {online.askBirthDate ? (
                  <label className="text-xs font-semibold text-slate-600">Doğum tarihi<input name="birth_date" type="date" className={FIELD} /></label>
                ) : null}
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Not
                  <input name="note" placeholder="Özel istekleriniz" className={FIELD} />
                </label>
                <button className="h-11 rounded-xl text-sm font-semibold text-white sm:col-span-2" style={{ background: accent }}>
                  {formatMoneyCents(option.totalCents, option.currency)} — Rezervasyonu tamamla
                </button>
              </form>
            </details>
          </div>
        ))}
      </div>
    </Shell>
  );
}

function Shell({
  title,
  logoUrl,
  accent = "#1d4ed8",
  whatsapp,
  children,
}: {
  title: string;
  logoUrl?: string | null;
  accent?: string;
  whatsapp?: string | null;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-8 font-sans text-slate-900 antialiased">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="flex items-center justify-center gap-3">
          {logoUrl ? <img src={logoUrl} alt="" className="h-12 w-12 rounded-xl object-contain" /> : null}
          <h1 className="text-2xl font-bold" style={{ color: accent }}>{title}</h1>
        </header>
        {children}
        <footer className="pt-4 text-center text-xs text-slate-400">
          {whatsapp ? (
            <a href={`https://wa.me/${whatsapp.replace(/\D/g, "")}`} className="font-semibold text-emerald-600">
              WhatsApp ile sorun: {whatsapp}
            </a>
          ) : null}
          <p className="mt-1">Powered by MeinHotel</p>
        </footer>
      </div>
    </main>
  );
}

function Notice({ text, tone = "info" }: { text: string; tone?: "info" | "error" }) {
  return (
    <p
      className={`rounded-2xl border p-4 text-center text-sm ${
        tone === "error" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-white text-slate-600"
      }`}
    >
      {text}
    </p>
  );
}
