import Image from "next/image";
import type { Metadata } from "next";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://meinhotel.vercel.app").replace(/\/$/, "");
const hotelSlug = "fures-premium";
const bookingPath = `/book/${hotelSlug}`;
const bookingUrl = `${siteUrl}${bookingPath}`;

export const metadata: Metadata = {
  title: "Fures Premium Zell am See | 60 Zimmer Mountain Hotel mit Direktbuchung",
  description:
    "Fures Premium ist ein Beispielhotel in Zell am See: 60 Zimmer, alpiner Spa, Ski- und Sommerurlaub sowie eine integrierte MeinHotel Booking Engine.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Fures Premium Zell am See",
    description: "Premium Mountain Hotel in Österreich mit integrierter Direktbuchung.",
    url: siteUrl,
    siteName: "Fures Premium",
    images: [{ url: "/fures/alpine-hero.svg", width: 1600, height: 1000, alt: "Fures Premium Mountain Hotel in Zell am See" }],
    locale: "de_AT",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Fures Premium Zell am See",
    description: "60 Zimmer Mountain Hotel mit Ski, Sommer, Spa und integrierter Booking Engine.",
    images: ["/fures/alpine-hero.svg"],
  },
};

const highlights = [
  "60 Zimmer & Suiten",
  "Skiurlaub im Winter",
  "See, Wandern & Bike im Sommer",
  "Alpiner Spa & regionale Küche",
];

const rooms = [
  { name: "Alpine Comfort", text: "Warme Naturmaterialien, Balkon und Bergblick für aktive Kurzurlaube." },
  { name: "Lake View Suite", text: "Mehr Raum, Panoramafenster und ruhige Lounge-Zone für längere Aufenthalte." },
  { name: "Family Mountain Room", text: "Flexible Belegung für Familien, Sommerwochen und Skiferien." },
];

const experiences = [
  { title: "Winter in Zell am See", text: "Morgens auf die Piste, abends Sauna, Kaminlounge und direkte Anfrage über die Booking Engine." },
  { title: "Sommer am See", text: "Wandern, Radfahren, Stand-up-Paddling und entspannte Tage zwischen Berg und Wasser." },
  { title: "Premium ohne Reibung", text: "Website, Verfügbarkeitssuche und Direktbuchung liegen in derselben Oberfläche." },
];

export default function HomePage() {
  const today = new Date().toISOString().slice(0, 10);

  const hotelJsonLd = {
    "@context": "https://schema.org",
    "@type": "Hotel",
    name: "Fures Premium",
    description:
      "Beispielhaftes 60-Zimmer Mountain Hotel in Zell am See, Österreich, mit integrierter MeinHotel Booking Engine.",
    url: siteUrl,
    image: [`${siteUrl}/fures/alpine-hero.svg`, `${siteUrl}/fures/spa-suite.svg`],
    address: {
      "@type": "PostalAddress",
      addressLocality: "Zell am See",
      addressCountry: "AT",
    },
    amenityFeature: ["Ski tourism", "Summer tourism", "Spa", "Restaurant"].map((name) => ({
      "@type": "LocationFeatureSpecification",
      name,
      value: true,
    })),
    potentialAction: {
      "@type": "ReserveAction",
      target: bookingUrl,
    },
  };

  return (
    <main className="min-h-screen bg-[#f7f1e8] text-stone-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(hotelJsonLd) }} />
      <section className="relative isolate overflow-hidden">
        <Image src="/fures/alpine-hero.svg" alt="Illustration des Fures Premium Mountain Hotels in Zell am See" fill priority className="-z-10 object-cover" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-stone-950/80 via-stone-950/45 to-white/10" />
        <div className="mx-auto grid min-h-[760px] max-w-7xl gap-10 px-6 py-8 lg:grid-cols-[1fr_430px] lg:items-center">
          <div className="max-w-3xl text-white">
            <p className="text-sm font-semibold uppercase tracking-[0.35em] text-amber-200">Zell am See · Österreich</p>
            <h1 className="mt-5 text-5xl font-black leading-tight tracking-tight md:text-7xl">Fures Premium Mountain Hotel</h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-stone-100 md:text-xl">
              Beispielhafte Hotel-Website für ein 60-Zimmer Premium-Berghotel: Ski im Winter, See- und Wandertourismus im Sommer und eine Direktbuchung, die direkt mit MeinHotel zusammenspielt.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {highlights.map((item) => (
                <span key={item} className="rounded-full border border-white/30 bg-white/15 px-4 py-2 text-sm font-semibold backdrop-blur">{item}</span>
              ))}
            </div>
          </div>
          <BookingWidget today={today} />
        </div>
      </section>

      <section id="hotel" className="mx-auto grid max-w-7xl gap-10 px-6 py-20 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-700">Das Konzept</p>
          <h2 className="mt-3 text-4xl font-black tracking-tight">Eine öffentliche Website, die direkt zur Buchung führt.</h2>
          <p className="mt-5 text-lg leading-8 text-stone-700">
            Diese erste Phase liefert eine SEO-fähige Beispielseite für Fures Premium und platziert die Verfügbarkeitssuche sichtbar im Hero. Die echte Verfügbarkeits- und Preislogik bleibt in der bestehenden Booking Engine unter <code className="rounded bg-white px-2 py-1">{bookingPath}</code>.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Image src="/fures/spa-suite.svg" alt="Alpine Suite und Spa Illustration" width={1200} height={800} className="rounded-[2rem] shadow-2xl" />
          <Image src="/fures/ski-summer.svg" alt="Ski- und Sommeraktivitäten in Zell am See" width={1200} height={800} className="rounded-[2rem] shadow-2xl sm:mt-12" />
        </div>
      </section>

      <section className="bg-stone-950 px-6 py-20 text-white">
        <div className="mx-auto max-w-7xl">
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-300">Zimmer</p>
          <h2 className="mt-3 text-4xl font-black tracking-tight">60 Zimmer für Bergtage und Seetage.</h2>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {rooms.map((room) => (
              <article key={room.name} className="rounded-[2rem] border border-white/10 bg-white/10 p-6 shadow-2xl backdrop-blur">
                <h3 className="text-2xl font-bold">{room.name}</h3>
                <p className="mt-4 leading-7 text-stone-200">{room.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="erlebnisse" className="mx-auto max-w-7xl px-6 py-20">
        <div className="grid gap-6 lg:grid-cols-[1fr_420px] lg:items-start">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-700">Erlebnisse</p>
            <h2 className="mt-3 text-4xl font-black tracking-tight">Ganzjährig buchbar: Schnee, See und Spa.</h2>
            <div className="mt-8 grid gap-4">
              {experiences.map((item) => (
                <article key={item.title} className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
                  <h3 className="text-xl font-bold">{item.title}</h3>
                  <p className="mt-2 leading-7 text-stone-700">{item.text}</p>
                </article>
              ))}
            </div>
          </div>
          <Image src="/fures/dining.svg" alt="Premium Restaurant und regionale Küche" width={1200} height={800} className="rounded-[2rem] shadow-2xl" />
        </div>
      </section>
    </main>
  );
}

function BookingWidget({ today }: { today: string }) {
  return (
    <form action={bookingPath} method="GET" className="rounded-[2rem] border border-white/40 bg-white/95 p-6 shadow-2xl backdrop-blur" aria-label="Fures Premium Direktbuchung">
      <p className="text-sm font-bold uppercase tracking-[0.25em] text-amber-700">Booking Engine</p>
      <h2 className="mt-2 text-3xl font-black tracking-tight">Aufenthalt direkt prüfen</h2>
      <p className="mt-2 text-sm leading-6 text-stone-600">Die Suche öffnet die bestehende MeinHotel Booking Engine für das Beispielhotel.</p>
      <div className="mt-6 grid gap-4">
        <label className="text-sm font-semibold">Anreise<input className="mt-1 h-12 w-full rounded-2xl border border-stone-300 px-4" type="date" name="check_in" min={today} required /></label>
        <label className="text-sm font-semibold">Abreise<input className="mt-1 h-12 w-full rounded-2xl border border-stone-300 px-4" type="date" name="check_out" min={today} required /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold">Erwachsene<input className="mt-1 h-12 w-full rounded-2xl border border-stone-300 px-4" type="number" name="adults" min="1" defaultValue="2" required /></label>
          <label className="text-sm font-semibold">Kinder<input className="mt-1 h-12 w-full rounded-2xl border border-stone-300 px-4" name="children" placeholder="z. B. 7, 12" /></label>
        </div>
      </div>
      <button className="mt-6 h-14 w-full rounded-2xl bg-stone-950 px-5 py-4 text-sm font-black uppercase tracking-[0.18em] text-white shadow-lg transition hover:bg-amber-700" type="submit">Verfügbarkeit suchen</button>
      <p className="mt-3 text-xs leading-5 text-stone-500">Demo-Slug: {hotelSlug}. In Produktion muss dieser Slug im Hotelprofil existieren.</p>
    </form>
  );
}
