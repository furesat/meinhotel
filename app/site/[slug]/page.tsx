/* eslint-disable @typescript-eslint/no-explicit-any */
// Public hotel marketing website, living on the same domain as the PMS and
// wired straight into the booking engine: the availability search and every
// CTA submit into /book/<slug>. Hotel name, contact and room categories are
// read LIVE from the PMS when the slug resolves; a full "Fures Premium,
// Zell am See" showcase renders as fallback so the example site always works.
// All artwork is hand-crafted inline SVG — zero external assets.

import { createServiceClient } from "@/lib/supabase/service";
import { readBookingBrand, readOnlineBookingSettings } from "@/lib/booking/settings";
import { formatMoneyCents } from "@/lib/invoices/money";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Fures Premium — Bergresort Zell am See",
  description:
    "Fures Premium: 60 Zimmer & Suiten in Zell am See. Ski-in im Winter, See & Berge im Sommer. Direkt online buchen — Bestpreis auf der offiziellen Website.",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── Palette (alpine) ─────────────────────────────────────────────────────────
const PINE = "#1b4332";
const PINE_LIGHT = "#2d6a4f";
const LAKE = "#2a9d8f";
const GOLD = "#c8963e";
const SNOW = "#f8fafc";

type SiteHotel = {
  id: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
  slug: string;
  currency: string;
  rooms: { name: string; priceCents: number | null; occupancy: number | null }[];
};

const FALLBACK_ROOMS: SiteHotel["rooms"] = [
  { name: "Alpin Doppelzimmer", priceCents: 16900, occupancy: 2 },
  { name: "Panorama Suite", priceCents: 28900, occupancy: 3 },
  { name: "Familien-Suite Bergblick", priceCents: 34900, occupancy: 5 },
];

async function loadHotel(slug: string): Promise<SiteHotel> {
  const fallback: SiteHotel = {
    id: null,
    name: "Fures Premium",
    phone: "+43 6542 000 00",
    email: "welcome@furespremium.at",
    whatsapp: null,
    slug,
    currency: "EUR",
    rooms: FALLBACK_ROOMS,
  };
  const db = createServiceClient();
  if (!db) return fallback;
  let hotel: any = null;
  if (UUID_RE.test(slug)) {
    ({ data: hotel } = await db
      .from("hotels")
      .select("id, name, currency, contact_phone, contact_email, settings")
      .eq("id", slug)
      .maybeSingle());
  }
  if (!hotel) {
    ({ data: hotel } = await db
      .from("hotels")
      .select("id, name, currency, contact_phone, contact_email, settings")
      .eq("settings->hotelDefinition->profile->>subdomain", slug)
      .limit(1)
      .maybeSingle());
  }
  if (!hotel) return fallback;
  const online = readOnlineBookingSettings(hotel.settings);
  readBookingBrand(hotel.settings); // reserved for logo/colors once uploads exist
  const { data: categories } = await db
    .from("room_categories")
    .select("name, base_price_cents, max_occupancy")
    .eq("hotel_id", hotel.id)
    .order("base_price_cents")
    .limit(6);
  const rooms = (categories ?? [])
    .filter((c: any) => c.name)
    .map((c: any) => ({
      name: c.name as string,
      priceCents: (c.base_price_cents as number) ?? null,
      occupancy: (c.max_occupancy as number) ?? null,
    }));
  return {
    id: hotel.id,
    name: hotel.name ?? fallback.name,
    phone: hotel.contact_phone ?? fallback.phone,
    email: hotel.contact_email ?? fallback.email,
    whatsapp: online.whatsapp,
    slug,
    currency: hotel.currency ?? "EUR",
    rooms: rooms.length ? rooms : FALLBACK_ROOMS,
  };
}

export default async function HotelSitePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const hotel = await loadHotel(slug);
  const bookUrl = `/book/${encodeURIComponent(slug)}`;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <main className="min-h-screen bg-white font-sans text-slate-800 antialiased">
      {/* ── Nav ─────────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <a href="#top" className="flex items-center gap-2.5">
            <LogoMark />
            <span className="text-lg font-bold tracking-tight" style={{ color: PINE }}>
              {hotel.name}
            </span>
          </a>
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <a href="#zimmer" className="hover:text-slate-900">Zimmer</a>
            <a href="#erlebnis" className="hover:text-slate-900">Winter & Sommer</a>
            <a href="#wellness" className="hover:text-slate-900">Wellness</a>
            <a href="#galerie" className="hover:text-slate-900">Galerie</a>
            <a href="#lage" className="hover:text-slate-900">Lage</a>
          </nav>
          <a
            href={bookUrl}
            className="rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
            style={{ background: PINE }}
          >
            Jetzt buchen
          </a>
        </div>
      </header>

      {/* ── Hero ────────────────────────────────────────────────────────── */}
      <section id="top" className="relative">
        <HeroPanorama />
        <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <p className="rounded-full bg-white/85 px-4 py-1 text-xs font-bold uppercase tracking-[0.22em]" style={{ color: PINE }}>
            Zell am See · Salzburger Land · 757 m
          </p>
          <h1
            className="mt-4 max-w-3xl text-4xl font-black leading-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.35)] sm:text-6xl"
            style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
          >
            {hotel.name}
          </h1>
          <p className="mt-3 max-w-xl text-base font-medium text-white/95 drop-shadow sm:text-lg">
            60 Zimmer & Suiten zwischen See und Gipfel — Ski-in im Winter, Bergsommer am Wasser.
          </p>
        </div>
      </section>

      {/* ── Booking search (submits straight into the booking engine) ───── */}
      <section className="relative z-10 mx-auto -mt-14 max-w-4xl px-4">
        <form
          method="GET"
          action={bookUrl}
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:grid-cols-2 lg:grid-cols-5"
        >
          <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Anreise
            <input type="date" name="check_in" required min={today} className={FIELD} />
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Abreise
            <input type="date" name="check_out" required className={FIELD} />
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Erwachsene
            <input type="number" name="adults" min={1} max={6} defaultValue={2} className={FIELD} />
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Kinder (Alter)
            <input name="children" placeholder="z. B. 4, 9" className={FIELD} />
          </label>
          <button
            className="h-11 self-end rounded-xl text-sm font-bold text-white shadow-sm transition hover:brightness-110"
            style={{ background: GOLD }}
          >
            Verfügbarkeit prüfen
          </button>
        </form>
        <p className="mt-2 text-center text-xs text-slate-400">
          Bestpreis-Garantie bei Direktbuchung · Live-Verfügbarkeit aus dem Hotelsystem
        </p>
      </section>

      {/* ── Highlights ──────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Highlight icon={<IconBed />} title="60 Zimmer & Suiten" text="Vom Alpin-Doppelzimmer bis zur Familien-Suite mit Bergblick." />
          <Highlight icon={<IconGondola />} title="200 m zur Gondel" text="Areitbahn vor der Tür — Schmittenhöhe & Kitzsteinhorn-Gletscher." />
          <Highlight icon={<IconLake />} title="Sommer am See" text="Zeller See, Wander- und Bikewege direkt ab Hotel." />
          <Highlight icon={<IconSpa />} title="1.200 m² Spa" text="Panorama-Pool, Saunawelt und Ruheräume mit Gipfelblick." />
        </div>
      </section>

      {/* ── Rooms (live from the PMS when configured) ───────────────────── */}
      <section id="zimmer" className="bg-slate-50 py-16">
        <div className="mx-auto max-w-6xl px-4">
          <SectionHead kicker="Wohnen" title="Zimmer & Suiten" text="Alle Kategorien mit Balkon oder Loggia — und immer mit Blick auf See oder Schmittenhöhe." />
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {hotel.rooms.slice(0, 3).map((room, index) => (
              <div key={room.name} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md">
                <RoomArt variant={index} />
                <div className="p-5">
                  <h3 className="text-lg font-bold text-slate-900">{room.name}</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {room.occupancy ? `Bis ${room.occupancy} Personen · ` : ""}Balkon · Bergblick · Frühstück zubuchbar
                  </p>
                  <div className="mt-4 flex items-center justify-between">
                    <p className="text-sm text-slate-500">
                      {room.priceCents ? (
                        <>ab <span className="text-xl font-black text-slate-900">{formatMoneyCents(room.priceCents, hotel.currency)}</span> / Nacht</>
                      ) : (
                        "Preis auf Anfrage"
                      )}
                    </p>
                    <a href={bookUrl} className="rounded-xl px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110" style={{ background: PINE }}>
                      Buchen
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Seasons ─────────────────────────────────────────────────────── */}
      <section id="erlebnis" className="mx-auto max-w-6xl px-4 py-16">
        <SectionHead kicker="Erlebnis" title="Zwei Jahreszeiten, ein Zuhause" text="Zell am See-Kaprun: 408 Pistenkilometer mit der Ski ALPIN CARD — und im Sommer Badesee, Trails und Gletscher-Ausflüge." />
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <SeasonCard
            art={<WinterArt />}
            title="Winter — Ski-in, Ski-out Gefühl"
            items={[
              "Schmittenhöhe: 77 km Pisten ab Hausbahn (200 m)",
              "Kitzsteinhorn-Gletscher: Schnee von Oktober bis Juni",
              "Skidepot, Skischule & Verleih im Haus",
              "Après-Ski Lounge mit Kamin",
            ]}
          />
          <SeasonCard
            art={<SummerArt />}
            title="Sommer — See & Gipfel"
            items={[
              "Zeller See: Badestrand & Bootsverleih (5 Gehminuten)",
              "400 km markierte Wander- & Bikewege",
              "Sommerkarte inklusive: Bergbahnen & Schifffahrt",
              "Golfclub Zell am See-Kaprun (36 Loch) in 10 Min.",
            ]}
          />
        </div>
      </section>

      {/* ── Wellness ────────────────────────────────────────────────────── */}
      <section id="wellness" className="bg-slate-50 py-16">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 md:grid-cols-2">
          <WellnessArt />
          <div>
            <SectionHead kicker="Spa & Wellness" title="1.200 m² zum Durchatmen" left />
            <ul className="mt-5 space-y-3 text-sm text-slate-600">
              {[
                "Panorama-Infinity-Pool (ganzjährig beheizt, 30 °C)",
                "Finnische Sauna, Bio-Sauna, Dampfbad & Eisbrunnen",
                "Ruheraum mit Seeblick und offenem Kamin",
                "Massagen & Alpine-Treatments täglich buchbar",
                "Fitnessraum mit Technogym — 24 Stunden geöffnet",
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: LAKE }}>✓</span>
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ── Gallery ─────────────────────────────────────────────────────── */}
      <section id="galerie" className="mx-auto max-w-6xl px-4 py-16">
        <SectionHead kicker="Galerie" title="Momente aus dem Fures Premium" />
        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3">
          <GalleryTile label="Sonnenaufgang über der Schmittenhöhe"><DawnArt /></GalleryTile>
          <GalleryTile label="Winterabend an der Piste"><NightSkiArt /></GalleryTile>
          <GalleryTile label="Steg am Zeller See"><PierArt /></GalleryTile>
          <GalleryTile label="Waldtrail hinterm Haus"><ForestArt /></GalleryTile>
          <GalleryTile label="Panorama-Pool"><PoolArt /></GalleryTile>
          <GalleryTile label="Alpine Küche im Restaurant"><DinnerArt /></GalleryTile>
        </div>
      </section>

      {/* ── Location ────────────────────────────────────────────────────── */}
      <section id="lage" className="bg-slate-50 py-16">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 md:grid-cols-2">
          <div>
            <SectionHead kicker="Lage" title="Mitten in Zell am See" left />
            <dl className="mt-5 space-y-2.5 text-sm text-slate-600">
              {[
                ["Areitbahn (Schmittenhöhe)", "200 m"],
                ["Zeller See / Strandbad", "400 m"],
                ["Ortszentrum & Bahnhof", "1,2 km"],
                ["Kitzsteinhorn-Gletscher (Kaprun)", "12 km"],
                ["Flughafen Salzburg (SZG)", "85 km"],
                ["Flughafen München (MUC)", "190 km"],
              ].map(([place, distance]) => (
                <div key={place} className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <dt>{place}</dt>
                  <dd className="font-bold text-slate-900">{distance}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-sm text-slate-500">
              Seeuferstraße 60 · 5700 Zell am See · Österreich
            </p>
          </div>
          <MapArt />
        </div>
      </section>

      {/* ── CTA ─────────────────────────────────────────────────────────── */}
      <section className="px-4 py-16 text-center" style={{ background: PINE }}>
        <h2 className="text-3xl font-black text-white" style={{ fontFamily: "Georgia, serif" }}>
          Ihr Bergurlaub beginnt hier
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm text-white/80">
          Direkt buchen heißt: Bestpreis, flexible Stornobedingungen und ein Welcome-Drink an der Bar.
        </p>
        <a
          href={bookUrl}
          className="mt-6 inline-block rounded-xl px-8 py-3 text-base font-bold text-slate-900 shadow-lg transition hover:brightness-110"
          style={{ background: GOLD, color: "#fff" }}
        >
          Verfügbarkeit & Preise ansehen
        </a>
      </section>

      {/* ── Footer ──────────────────────────────────────────────────────── */}
      <footer className="border-t border-slate-100 bg-white px-4 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 text-center text-sm text-slate-500">
          <div className="flex items-center gap-2">
            <LogoMark small />
            <span className="font-bold" style={{ color: PINE }}>{hotel.name}</span>
          </div>
          <p>Seeuferstraße 60 · 5700 Zell am See · Österreich</p>
          <p className="flex flex-wrap items-center justify-center gap-3">
            {hotel.phone ? <a href={`tel:${hotel.phone.replace(/\s/g, "")}`} className="hover:text-slate-800">{hotel.phone}</a> : null}
            {hotel.email ? <a href={`mailto:${hotel.email}`} className="hover:text-slate-800">{hotel.email}</a> : null}
            {hotel.whatsapp ? (
              <a href={`https://wa.me/${hotel.whatsapp.replace(/\D/g, "")}`} className="font-semibold text-emerald-600">WhatsApp</a>
            ) : null}
          </p>
          <a href={bookUrl} className="font-semibold" style={{ color: GOLD }}>Online buchen →</a>
          <p className="mt-2 text-xs text-slate-300">Powered by MeinHotel PMS</p>
        </div>
      </footer>
    </main>
  );
}

const FIELD = "mt-1 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-normal normal-case tracking-normal text-slate-800 outline-none focus:border-slate-500";

// ── Small building blocks ─────────────────────────────────────────────────────

function SectionHead({ kicker, title, text, left = false }: { kicker: string; title: string; text?: string; left?: boolean }) {
  return (
    <div className={left ? "" : "text-center"}>
      <p className="text-xs font-bold uppercase tracking-[0.22em]" style={{ color: GOLD }}>{kicker}</p>
      <h2 className="mt-2 text-3xl font-black text-slate-900" style={{ fontFamily: "Georgia, serif" }}>{title}</h2>
      {text ? <p className={`mt-3 text-sm text-slate-500 ${left ? "" : "mx-auto max-w-2xl"}`}>{text}</p> : null}
    </div>
  );
}

function Highlight({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: "#e8f2ee", color: PINE }}>{icon}</div>
      <h3 className="mt-3 font-bold text-slate-900">{title}</h3>
      <p className="mt-1 text-sm text-slate-500">{text}</p>
    </div>
  );
}

function SeasonCard({ art, title, items }: { art: React.ReactNode; title: string; items: string[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {art}
      <div className="p-5">
        <h3 className="text-lg font-bold text-slate-900">{title}</h3>
        <ul className="mt-3 space-y-2 text-sm text-slate-600">
          {items.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: GOLD }} />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function GalleryTile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <figure className="overflow-hidden rounded-2xl border border-slate-100 shadow-sm">
      {children}
      <figcaption className="bg-white px-3 py-2 text-xs font-medium text-slate-500">{label}</figcaption>
    </figure>
  );
}

// ── Hand-crafted SVG artwork ─────────────────────────────────────────────────

function LogoMark({ small = false }: { small?: boolean }) {
  const size = small ? 24 : 34;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <rect width="40" height="40" rx="10" fill={PINE} />
      <path d="M6 28 L16 12 L22 21 L27 14 L34 28 Z" fill={SNOW} opacity="0.95" />
      <path d="M16 12 L19 17 L16 17.5 L13.5 16 Z" fill={LAKE} />
      <circle cx="30" cy="9" r="3" fill={GOLD} />
    </svg>
  );
}

function HeroPanorama() {
  return (
    <svg viewBox="0 0 1440 560" className="h-[420px] w-full sm:h-[520px]" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Bergpanorama von Zell am See">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7ec8e3" />
          <stop offset="0.55" stopColor="#bfe3ef" />
          <stop offset="1" stopColor="#eef7f9" />
        </linearGradient>
        <linearGradient id="far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9db8c9" />
          <stop offset="1" stopColor="#c3d5e0" />
        </linearGradient>
        <linearGradient id="mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5c8374" />
          <stop offset="1" stopColor="#7ba18f" />
        </linearGradient>
        <linearGradient id="near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={PINE_LIGHT} />
          <stop offset="1" stopColor={PINE} />
        </linearGradient>
        <linearGradient id="lakeG" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#48cae4" />
          <stop offset="1" stopColor={LAKE} />
        </linearGradient>
      </defs>
      <rect width="1440" height="560" fill="url(#sky)" />
      <circle cx="1160" cy="110" r="52" fill="#fff3c4" opacity="0.95" />
      <circle cx="1160" cy="110" r="78" fill="#fff3c4" opacity="0.28" />
      {/* far ridge with snow caps */}
      <path d="M0 320 L150 200 L260 300 L400 160 L540 300 L660 210 L800 320 L960 180 L1120 310 L1260 220 L1440 330 L1440 560 L0 560 Z" fill="url(#far)" />
      <path d="M380 185 L400 160 L425 190 L400 200 Z M940 205 L960 180 L985 210 L958 215 Z M1240 245 L1260 220 L1282 250 L1258 252 Z M132 222 L150 200 L170 226 L148 230 Z" fill="#ffffff" opacity="0.92" />
      {/* mid ridge */}
      <path d="M0 400 L180 300 L340 400 L520 280 L700 410 L880 310 L1060 420 L1240 330 L1440 420 L1440 560 L0 560 Z" fill="url(#mid)" />
      {/* gondola line */}
      <path d="M300 395 L520 285" stroke="#3d4f5c" strokeWidth="2.5" opacity="0.7" />
      <g opacity="0.85">
        <rect x="352" y="368" width="14" height="12" rx="3" fill="#c1121f" />
        <rect x="440" y="322" width="14" height="12" rx="3" fill="#c1121f" />
        <path d="M359 368 L359 361 M447 322 L447 315" stroke="#3d4f5c" strokeWidth="2" />
      </g>
      {/* lake */}
      <path d="M0 470 Q 360 440 720 468 T 1440 466 L1440 560 L0 560 Z" fill="url(#lakeG)" />
      <path d="M240 492 Q 400 484 560 492 M760 500 Q 940 492 1120 500" stroke="#ffffff" strokeWidth="2.5" opacity="0.35" fill="none" />
      {/* sailboat */}
      <g transform="translate(980 470)">
        <path d="M0 22 L34 22 L28 30 L6 30 Z" fill="#ffffff" />
        <path d="M16 22 L16 -6 L30 18 Z" fill="#ffffff" />
        <path d="M14 22 L14 0 L2 18 Z" fill="#f1f5f9" />
      </g>
      {/* near forest */}
      <path d="M0 560 L0 470 L120 500 L260 462 L420 505 L600 470 L780 512 L960 478 L1140 515 L1300 485 L1440 510 L1440 560 Z" fill="url(#near)" />
      {[80, 150, 230, 1180, 1260, 1340].map((x) => (
        <g key={x} transform={`translate(${x} 470)`}>
          <path d="M0 40 L14 8 L28 40 Z" fill={PINE} />
          <path d="M3 28 L14 4 L25 28 Z" fill={PINE_LIGHT} />
          <rect x="12" y="40" width="5" height="9" fill="#4a3728" />
        </g>
      ))}
      {/* hotel building */}
      <g transform="translate(560 420)">
        <rect x="0" y="26" width="150" height="64" rx="4" fill="#f5efe6" />
        <path d="M-10 30 L75 -8 L160 30 Z" fill="#7f5539" />
        {[14, 44, 74, 104, 128].map((x) => (
          <g key={x}>
            <rect x={x} y="38" width="14" height="12" rx="2" fill="#ffd166" opacity="0.95" />
            <rect x={x} y="60" width="14" height="12" rx="2" fill="#ffd166" opacity="0.8" />
          </g>
        ))}
        <rect x="64" y="66" width="22" height="24" rx="2" fill="#4a3728" />
        <rect x="-4" y="52" width="158" height="4" fill="#b08968" />
      </g>
    </svg>
  );
}

function ArtFrame({ children, sky = "#dbeafe", height = 150 }: { children: React.ReactNode; sky?: string; height?: number }) {
  return (
    <svg viewBox="0 0 400 200" style={{ height }} className="w-full" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="400" height="200" fill={sky} />
      {children}
    </svg>
  );
}

function RoomArt({ variant }: { variant: number }) {
  const wall = ["#f5efe6", "#eee6da", "#f3ece1"][variant % 3];
  return (
    <ArtFrame sky={wall} height={160}>
      {/* window with mountain view */}
      <rect x="220" y="24" width="150" height="110" rx="8" fill="#bfe3ef" stroke="#d9cfc0" strokeWidth="6" />
      <path d="M226 110 L266 62 L296 100 L326 54 L364 110 Z" fill="#7ba18f" />
      <path d="M319 63 L326 54 L334 65 L325 67 Z" fill="#fff" />
      <circle cx="348" cy="44" r="9" fill="#ffd166" />
      {/* bed */}
      <rect x="28" y="98" width="170" height="54" rx="8" fill={variant === 1 ? PINE_LIGHT : "#8d99ae"} />
      <rect x="28" y="86" width="170" height="26" rx="8" fill="#ffffff" />
      <rect x="38" y="76" width="52" height="22" rx="6" fill="#ffffff" />
      <rect x="96" y="76" width="52" height="22" rx="6" fill="#ffffff" />
      <rect x="20" y="60" width="12" height="92" rx="4" fill="#7f5539" />
      <rect x="28" y="118" width="170" height="12" fill={GOLD} opacity="0.85" />
      {/* lamp */}
      <rect x="206" y="96" width="4" height="40" fill="#7f5539" />
      <path d="M196 96 L220 96 L214 78 L202 78 Z" fill={GOLD} />
      <rect x="0" y="152" width="400" height="48" fill="#d9cfc0" />
      {variant === 2 ? (
        <g>
          <rect x="120" y="52" width="60" height="34" rx="5" fill="#ffffff" />
          <rect x="126" y="58" width="48" height="10" rx="3" fill="#8d99ae" opacity="0.5" />
          <rect x="126" y="72" width="30" height="8" rx="3" fill="#8d99ae" opacity="0.35" />
        </g>
      ) : null}
    </ArtFrame>
  );
}

function WinterArt() {
  return (
    <ArtFrame sky="#cfe8f5" height={170}>
      <circle cx="330" cy="40" r="20" fill="#fff3c4" />
      <path d="M0 130 L110 40 L210 130 Z" fill="#e2e8f0" />
      <path d="M96 52 L110 40 L126 55 L110 62 Z" fill="#ffffff" />
      <path d="M150 200 L260 70 L400 200 Z" fill="#cbd5e1" />
      <path d="M0 200 L0 130 L400 170 L400 200 Z" fill="#ffffff" />
      {/* skier */}
      <g transform="translate(180 108) rotate(12)">
        <circle cx="0" cy="-22" r="7" fill="#c1121f" />
        <path d="M0 -15 L-4 4 L8 10" stroke="#1d3557" strokeWidth="5" fill="none" strokeLinecap="round" />
        <path d="M-16 14 L26 6" stroke="#e63946" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M-2 -10 L-14 -2 M-2 -8 L12 -2" stroke="#1d3557" strokeWidth="3" strokeLinecap="round" />
      </g>
      <path d="M186 124 Q 150 150 90 166" stroke="#94a3b8" strokeWidth="2.5" fill="none" strokeDasharray="1 7" strokeLinecap="round" />
      {[40, 320, 366].map((x) => (
        <g key={x} transform={`translate(${x} 138)`}>
          <path d="M0 34 L12 6 L24 34 Z" fill={PINE} />
          <path d="M2 24 L12 2 L22 24 Z" fill={PINE_LIGHT} />
        </g>
      ))}
    </ArtFrame>
  );
}

function SummerArt() {
  return (
    <ArtFrame sky="#bde0fe" height={170}>
      <circle cx="70" cy="42" r="18" fill="#ffd166" />
      <path d="M120 110 L220 34 L330 110 Z" fill="#5c8374" />
      <path d="M208 46 L220 34 L234 48 L220 54 Z" fill="#ffffff" />
      <path d="M0 200 L0 118 Q 200 96 400 122 L400 200 Z" fill="#48cae4" />
      <path d="M60 140 Q 140 132 220 140 M220 160 Q 300 152 380 160" stroke="#ffffff" strokeWidth="2.5" opacity="0.45" fill="none" />
      {/* sailboat */}
      <g transform="translate(150 118)">
        <path d="M0 18 L40 18 L33 27 L7 27 Z" fill="#ffffff" />
        <path d="M19 18 L19 -12 L36 14 Z" fill="#ffffff" />
        <path d="M17 18 L17 -6 L4 14 Z" fill="#f1f5f9" />
      </g>
      {/* hikers on ridge */}
      <g transform="translate(268 92)">
        <circle cx="0" cy="-8" r="4" fill="#c1121f" />
        <path d="M0 -4 L0 8 M0 0 L-5 6 M0 0 L5 6 M0 8 L-4 16 M0 8 L4 16" stroke="#1d3557" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="16" cy="-4" r="4" fill="#e9c46a" />
        <path d="M16 0 L16 12 M16 4 L11 9 M16 4 L21 9 M16 12 L12 20 M16 12 L20 20" stroke="#1d3557" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </ArtFrame>
  );
}

function WellnessArt() {
  return (
    <svg viewBox="0 0 480 340" className="w-full rounded-2xl border border-slate-200 shadow-sm" aria-hidden>
      <rect width="480" height="340" fill="#f5efe6" />
      <rect x="30" y="30" width="420" height="150" rx="10" fill="#bfe3ef" />
      <path d="M40 150 L150 70 L240 140 L330 60 L440 150 Z" fill="#7ba18f" opacity="0.9" />
      <path d="M322 70 L330 60 L340 72 L330 76 Z" fill="#fff" />
      <circle cx="404" cy="62" r="14" fill="#ffd166" />
      {/* infinity pool */}
      <path d="M30 220 Q 240 200 450 220 L450 300 Q 240 316 30 300 Z" fill="#48cae4" />
      <path d="M70 250 Q 160 242 250 250 M250 274 Q 340 266 430 274" stroke="#ffffff" strokeWidth="3" opacity="0.5" fill="none" />
      {/* steam */}
      {[120, 240, 360].map((x) => (
        <path key={x} d={`M${x} 208 q 8 -14 0 -26 q -8 -12 0 -24`} stroke="#ffffff" strokeWidth="4" fill="none" opacity="0.6" strokeLinecap="round" />
      ))}
      {/* loungers */}
      <g transform="translate(48 188)">
        <rect x="0" y="8" width="56" height="8" rx="3" fill="#7f5539" />
        <path d="M4 8 L18 -6 L26 -6 L12 8 Z" fill="#7f5539" />
        <rect x="8" y="16" width="6" height="10" fill="#7f5539" />
        <rect x="42" y="16" width="6" height="10" fill="#7f5539" />
      </g>
      <rect x="0" y="316" width="480" height="24" fill="#d9cfc0" />
    </svg>
  );
}

function DawnArt() {
  return (
    <ArtFrame sky="#fde4cf">
      <circle cx="200" cy="90" r="34" fill="#ffb703" opacity="0.9" />
      <path d="M0 150 L110 60 L200 140 L300 52 L400 150 Z" fill="#b08968" />
      <path d="M290 62 L300 52 L312 66 L300 70 Z M100 70 L110 60 L122 74 L110 78 Z" fill="#fff" />
      <rect x="0" y="150" width="400" height="50" fill="#7f5539" />
    </ArtFrame>
  );
}

function NightSkiArt() {
  return (
    <ArtFrame sky="#1d3557">
      {[[50, 30], [120, 60], [210, 24], [300, 50], [360, 90], [90, 100]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="2" fill="#ffffff" opacity="0.9" />
      ))}
      <circle cx="330" cy="44" r="16" fill="#f1faee" opacity="0.9" />
      <path d="M0 200 L0 120 L160 60 L400 160 L400 200 Z" fill="#274760" />
      <path d="M0 200 L0 150 L400 190 L400 200 Z" fill="#e2e8f0" />
      <path d="M60 132 L200 84" stroke="#94a3b8" strokeWidth="2" opacity="0.8" />
      <rect x="118" y="106" width="10" height="9" rx="2" fill="#ffd166" />
      {[250, 320].map((x) => (
        <g key={x} transform={`translate(${x} 150)`}>
          <path d="M0 30 L11 6 L22 30 Z" fill="#122620" />
        </g>
      ))}
    </ArtFrame>
  );
}

function PierArt() {
  return (
    <ArtFrame sky="#bde0fe">
      <path d="M0 90 L90 30 L180 86 L280 26 L400 90 Z" fill="#7ba18f" opacity="0.8" />
      <path d="M0 200 L0 96 Q 200 82 400 98 L400 200 Z" fill="#48cae4" />
      <path d="M170 200 L180 108 L220 108 L230 200 Z" fill="#b08968" />
      {[118, 138, 158, 178].map((y) => (
        <rect key={y} x={166 + (y - 118) / 4} y={y} width={64 - (y - 118) / 2} height="5" rx="2" fill="#7f5539" />
      ))}
      <path d="M60 150 Q 110 144 160 150 M250 160 Q 310 152 370 160" stroke="#fff" strokeWidth="2.5" opacity="0.4" fill="none" />
    </ArtFrame>
  );
}

function ForestArt() {
  return (
    <ArtFrame sky="#d8f3dc">
      <path d="M0 200 L0 80 Q 200 60 400 86 L400 200 Z" fill="#95d5b2" />
      {[30, 90, 160, 240, 310, 360].map((x, i) => (
        <g key={x} transform={`translate(${x} ${70 + (i % 3) * 18})`}>
          <path d="M0 70 L20 18 L40 70 Z" fill={PINE} />
          <path d="M4 50 L20 10 L36 50 Z" fill={PINE_LIGHT} />
          <rect x="17" y="70" width="7" height="14" fill="#4a3728" />
        </g>
      ))}
      <path d="M180 200 Q 200 150 190 96" stroke="#b08968" strokeWidth="12" fill="none" strokeLinecap="round" opacity="0.8" />
    </ArtFrame>
  );
}

function PoolArt() {
  return (
    <ArtFrame sky="#eef7f9">
      <rect x="0" y="0" width="400" height="90" fill="#bfe3ef" />
      <path d="M0 90 L120 30 L230 88 L320 34 L400 90 Z" fill="#9db8c9" />
      <path d="M0 200 L0 100 Q 200 86 400 102 L400 200 Z" fill="#48cae4" />
      <ellipse cx="200" cy="146" rx="150" ry="34" fill="#90e0ef" opacity="0.55" />
      <path d="M90 140 Q 200 130 310 142" stroke="#fff" strokeWidth="3" opacity="0.6" fill="none" />
    </ArtFrame>
  );
}

function DinnerArt() {
  return (
    <ArtFrame sky="#f5efe6">
      <rect x="40" y="40" width="140" height="90" rx="8" fill="#bfe3ef" stroke="#d9cfc0" strokeWidth="5" />
      <path d="M46 112 L86 66 L116 100 L146 60 L174 112 Z" fill="#7ba18f" />
      <rect x="0" y="130" width="400" height="70" fill="#7f5539" />
      <ellipse cx="270" cy="128" rx="90" ry="16" fill="#ffffff" />
      <circle cx="240" cy="122" r="16" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="2" />
      <circle cx="240" cy="122" r="8" fill={GOLD} opacity="0.8" />
      <circle cx="300" cy="124" r="12" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="2" />
      <rect x="330" y="96" width="5" height="26" fill="#83c5be" />
      <path d="M326 96 L342 96 L334 78 Z" fill="#83c5be" />
      <path d="M258 92 q 5 -9 0 -16" stroke="#94a3b8" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </ArtFrame>
  );
}

function MapArt() {
  return (
    <svg viewBox="0 0 480 360" className="w-full rounded-2xl border border-slate-200 bg-white shadow-sm" aria-hidden>
      <rect width="480" height="360" fill="#eef4f1" />
      {/* lake Zell */}
      <path d="M200 70 Q 260 66 276 120 Q 290 180 258 240 Q 230 292 196 268 Q 168 246 172 180 Q 176 110 200 70 Z" fill="#8fd6e6" stroke="#48cae4" strokeWidth="3" />
      <text x="206" y="176" fontSize="13" fontWeight="700" fill="#1b6b7a" fontFamily="sans-serif">Zeller See</text>
      {/* roads */}
      <path d="M40 320 Q 140 300 180 262 M186 96 Q 120 60 40 52 M262 250 Q 330 300 440 312 M270 108 Q 350 70 440 62" stroke="#c9d6cf" strokeWidth="8" fill="none" strokeLinecap="round" />
      {/* mountains */}
      {[[70, 140], [96, 210], [366, 150], [396, 220], [340, 84]].map(([x, y]) => (
        <path key={`${x}-${y}`} d={`M${x - 22} ${y + 16} L${x} ${y - 16} L${x + 22} ${y + 16} Z`} fill="#a7c4b5" />
      ))}
      <text x="46" y="252" fontSize="11" fontWeight="700" fill="#5c8374" fontFamily="sans-serif">Schmittenhöhe</text>
      <text x="342" y="258" fontSize="11" fontWeight="700" fill="#5c8374" fontFamily="sans-serif">Kitzsteinhorn</text>
      {/* hotel pin */}
      <g transform="translate(152 150)">
        <path d="M0 0 C -16 -22 16 -22 0 0 Z" transform="scale(1.6)" fill={GOLD} />
        <circle cx="0" cy="-22" r="14" fill={GOLD} />
        <path d="M-7 -20 L0 -28 L7 -20 L7 -14 L-7 -14 Z" fill="#ffffff" />
      </g>
      <text x="108" y="118" fontSize="12" fontWeight="800" fill={PINE} fontFamily="sans-serif">Fures Premium</text>
      <text x="300" y="330" fontSize="11" fill="#94a3b8" fontFamily="sans-serif">→ Salzburg 85 km</text>
      <text x="52" y="40" fontSize="11" fill="#94a3b8" fontFamily="sans-serif">→ Saalbach 18 km</text>
    </svg>
  );
}

// ── Icons ────────────────────────────────────────────────────────────────────

function IconBed() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 18 V8 M3 14 h18 v4 M3 11 h7 a3 3 0 0 1 3 3" /><circle cx="6.5" cy="9.5" r="1.5" /></svg>;
}
function IconGondola() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M2 5 L22 3 M12 4 v4" /><rect x="7" y="8" width="10" height="9" rx="2" /><path d="M9 12 h6" /></svg>;
}
function IconLake() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 15 q 3 -2 6 0 t 6 0 t 6 0 M3 19 q 3 -2 6 0 t 6 0 t 6 0 M8 11 L12 4 L16 11" /></svg>;
}
function IconSpa() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 21 C 7 18 4 14 4 10 c 3 0 6 1 8 4 c 2 -3 5 -4 8 -4 c 0 4 -3 8 -8 11 Z M12 3 q 2 3 0 6 q -2 -3 0 -6 Z" /></svg>;
}
