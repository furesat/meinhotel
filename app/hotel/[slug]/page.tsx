import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDemoHotelWebsite } from "@/lib/hotel-website/demo";

const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://meinhotel.vercel.app").replace(/\/$/, "");

type Params = { slug: string };

type Props = { params: Promise<Params> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const hotel = getDemoHotelWebsite(slug);
  if (!hotel) return { title: "Hotel website" };
  const url = `${baseUrl}/hotel/${hotel.slug}`;
  const title = `${hotel.name} | Mountain Hotel in Zell am See`;
  const description = `${hotel.name} is a ${hotel.rooms}-room alpine hotel website template for Zell am See with a same-domain booking engine.`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: hotel.name, locale: "en_AT" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function HotelWebsitePage({ params }: Props) {
  const { slug } = await params;
  const hotel = getDemoHotelWebsite(slug);
  if (!hotel) notFound();
  const bookingPath = `/book/${hotel.slug}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Hotel",
    name: hotel.name,
    description: hotel.shortDescription,
    address: { "@type": "PostalAddress", addressLocality: "Zell am See", addressCountry: "AT" },
    numberOfRooms: hotel.rooms,
    url: `${baseUrl}/hotel/${hotel.slug}`,
    potentialAction: { "@type": "ReserveAction", target: `${baseUrl}${bookingPath}` },
  };

  return (
    <main className="min-h-screen bg-[#f7f1e8] text-stone-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <section className="relative overflow-hidden px-5 py-6 sm:px-8 lg:px-12">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,#f8d98a,transparent_32%),linear-gradient(135deg,#14302a_0%,#28352e_45%,#f7f1e8_45%)]" />
        <div className="relative mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <header className="flex items-center justify-between rounded-full border border-white/25 bg-white/15 px-5 py-3 text-white backdrop-blur lg:col-span-2">
            <Link href={`/hotel/${hotel.slug}`} className="font-serif text-xl font-bold tracking-wide">{hotel.name}</Link>
            <nav aria-label="Primary" className="hidden gap-5 text-sm font-medium md:flex">
              <a href="#rooms">Rooms</a><a href="#experiences">Experiences</a><a href="#booking">Book</a>
            </nav>
            <Link href={bookingPath} className="rounded-full bg-amber-300 px-4 py-2 text-sm font-bold text-stone-950">Book now</Link>
          </header>
          <div className="max-w-2xl py-16 text-white lg:py-24">
            <p className="mb-4 text-sm font-semibold uppercase tracking-[0.35em] text-amber-200">{hotel.location}</p>
            <h1 className="font-serif text-5xl font-black leading-tight sm:text-7xl">{hotel.name}</h1>
            <p className="mt-6 text-xl leading-8 text-stone-100">{hotel.tagline}</p>
            <div className="mt-8 flex flex-wrap gap-3">{hotel.seasons.map((season) => <span key={season} className="rounded-full border border-white/30 bg-white/15 px-4 py-2 text-sm backdrop-blur">{season}</span>)}</div>
          </div>
          <div className="rounded-[2rem] border border-white/30 bg-white/20 p-3 shadow-2xl backdrop-blur">
            <div className="min-h-[420px] rounded-[1.5rem] bg-[linear-gradient(160deg,#17251f_0%,#355342_38%,#d9eef8_39%,#f9d681_70%,#f7f1e8_100%)] p-6 text-white">
              <div className="mt-52 rounded-3xl bg-stone-950/80 p-5 backdrop-blur">
                <p className="text-sm uppercase tracking-[0.25em] text-amber-200">60 rooms · ski & summer</p>
                <p className="mt-2 text-2xl font-bold">Direct mountain stays, powered by the PMS booking engine.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="booking" className="mx-auto -mt-10 max-w-6xl px-5 pb-16 relative z-10">
        <form action={bookingPath} className="grid gap-3 rounded-3xl border bg-white p-5 shadow-xl md:grid-cols-5">
          <label className="text-sm font-semibold">Check-in<input name="check_in" type="date" required className="mt-1 h-12 w-full rounded-2xl border px-3" /></label>
          <label className="text-sm font-semibold">Check-out<input name="check_out" type="date" required className="mt-1 h-12 w-full rounded-2xl border px-3" /></label>
          <label className="text-sm font-semibold">Adults<input name="adults" type="number" min="1" defaultValue="2" className="mt-1 h-12 w-full rounded-2xl border px-3" /></label>
          <label className="text-sm font-semibold">Children ages<input name="children" placeholder="4, 9" className="mt-1 h-12 w-full rounded-2xl border px-3" /></label>
          <button className="self-end rounded-2xl bg-stone-950 px-5 py-4 font-bold text-white">Search availability</button>
        </form>
      </section>

      <section id="rooms" className="mx-auto grid max-w-6xl gap-4 px-5 py-12 md:grid-cols-3">
        {hotel.highlights.map((item) => <article key={item.title} className="rounded-3xl border bg-white p-6 shadow-sm"><h2 className="font-serif text-2xl font-bold">{item.title}</h2><p className="mt-3 text-stone-600">{item.text}</p></article>)}
      </section>

      <section className="mx-auto max-w-6xl px-5 py-12">
        <div className="grid gap-4 md:grid-cols-3">{hotel.gallery.map((image) => <figure key={image.title} className={`min-h-72 rounded-[2rem] bg-gradient-to-br ${image.className} p-5 text-white shadow-lg`} aria-label={image.alt}><figcaption className="mt-48 rounded-2xl bg-black/45 p-3 font-semibold backdrop-blur">{image.title}</figcaption></figure>)}</div>
      </section>

      <section id="experiences" className="mx-auto max-w-6xl px-5 py-12">
        <p className="text-sm font-semibold uppercase tracking-[0.3em] text-stone-500">Zell am See seasons</p>
        <div className="mt-5 grid gap-4 md:grid-cols-3">{hotel.experiences.map((item) => <article key={item.title} className="rounded-3xl bg-stone-950 p-6 text-white"><h2 className="font-serif text-2xl font-bold text-amber-200">{item.title}</h2><p className="mt-3 text-stone-200">{item.text}</p></article>)}</div>
      </section>

      <section className="px-5 py-16 text-center"><h2 className="font-serif text-4xl font-black">Ready for the mountains?</h2><p className="mx-auto mt-3 max-w-2xl text-stone-600">Start with dates on the hotel website, finish in the live booking engine on the same domain.</p><Link href={bookingPath} className="mt-8 inline-flex rounded-full bg-amber-300 px-8 py-4 font-bold text-stone-950">Open booking engine</Link></section>
    </main>
  );
}
