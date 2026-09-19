/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteOffers, loadWebsiteRooms } from "@/server/website/service";
import { BookingBar } from "@/components/website/booking-bar";
import { RoomCard } from "@/components/website/room-card";
import { BookButton, ImagePlaceholder, JsonLd, Section, SiteImage } from "@/components/website/ui";
import { configText } from "@/lib/website/config";
import { buildHotelJsonLd } from "@/lib/website/seo";
import { defaultStay, MAX_ROOMS } from "@/lib/website/stay";
import { websiteHref, websiteUrl, WEBSITE_ROUTES, bookingHref } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.home);
  if (!ctx) return {};
  const { config } = ctx.tenant;
  return websiteMetadata({
    ctx,
    path: WEBSITE_ROUTES.home,
    title: configText(config.seo.title, ctx.locale, config) || configText(config.content.tagline, ctx.locale, config) || config.name,
  });
}

export default async function WebsiteHomePage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.home);
  if (!ctx) notFound();

  const { config, online, today } = ctx.tenant;
  const { dict, routing } = ctx;
  const [rooms, offers, gallery] = await Promise.all([
    loadWebsiteRooms(config.hotelId, ctx.locale, config.defaultLocale),
    loadWebsiteOffers(config.hotelId, ctx.locale, config.defaultLocale, today),
    loadWebsiteGallery(config.hotelId),
  ]);

  const hero = config.brand.heroImages[0] ?? null;
  const tagline = configText(config.content.tagline, ctx.locale, config);
  const intro = configText(config.content.intro, ctx.locale, config);
  const bookHref = ctx.nav.bookHref;

  return (
    <>
      <JsonLd
        data={buildHotelJsonLd({
          config,
          url: websiteUrl(routing, ctx.locale, WEBSITE_ROUTES.home),
          description: intro,
          images: [
            ...config.brand.heroImages.map((image) => image.url),
            ...gallery.slice(0, 6).map((image) => image.url),
          ].slice(0, 8),
        })}
      />

      <section className="relative isolate flex min-h-[78vh] items-end overflow-hidden bg-[var(--w-primary)] sm:min-h-[86vh]">
        {hero ? (
          <img
            src={hero.url}
            alt=""
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 -z-10 h-full w-full object-cover"
          />
        ) : (
          <div aria-hidden className="absolute inset-0 -z-10">
            <ImagePlaceholder label={config.name} seed={1} />
          </div>
        )}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/70 via-black/25 to-black/10" />

        <div className="mx-auto w-full max-w-6xl px-5 pb-10 pt-28 text-white sm:px-8 sm:pb-16">
          {config.starRating ? (
            <p className="mb-3 text-sm tracking-[0.3em] text-[var(--w-accent)]">{"★".repeat(Math.min(5, config.starRating))}</p>
          ) : null}
          <h1 className="website-heading max-w-3xl text-4xl sm:text-6xl">{config.name}</h1>
          {tagline ? <p className="mt-4 max-w-xl text-lg text-white/85">{tagline}</p> : null}
          <div className="mt-8 flex flex-wrap gap-3">
            <BookButton href={bookHref} label={dict.common.bookNow} variant="accent" />
            <BookButton href={websiteHref(routing, ctx.locale, WEBSITE_ROUTES.rooms)} label={dict.home.allRooms} variant="outline" />
          </div>
        </div>
      </section>

      <div className="relative z-10 mx-auto -mt-10 w-full max-w-6xl px-5 sm:px-8">
        <BookingBar
          bookHref={bookHref}
          dict={dict}
          locale={ctx.locale}
          hotelId={config.hotelId}
          today={today}
          initial={defaultStay(today)}
          limits={{
            maxAdults: online.maxAdults,
            maxChildren: online.maxChildren,
            couplesOnly: online.couplesOnly,
            maxRooms: MAX_ROOMS,
          }}
          variant="hero"
        />
      </div>

      {intro ? (
        <Section eyebrow={dict.home.discover} title={dict.home.aboutTitle} tone="light">
          <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
            <div className="website-prose max-w-2xl text-base leading-relaxed text-slate-600">
              {intro.split(/\n{2,}/).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
              <p className="mt-6">
                <Link
                  href={websiteHref(routing, ctx.locale, WEBSITE_ROUTES.hotel)}
                  className="text-sm font-semibold uppercase tracking-[0.12em] text-[var(--w-primary)] underline-offset-4 hover:underline"
                >
                  {dict.common.more}
                </Link>
              </p>
            </div>
            {gallery[0] ? (
              <SiteImage
                image={gallery[0]}
                locale={ctx.locale}
                defaultLocale={config.defaultLocale}
                className="rounded-2xl"
                ratio="5/4"
                fallbackLabel={config.name}
              />
            ) : null}
          </div>
        </Section>
      ) : null}

      {rooms.length ? (
        <Section eyebrow={dict.home.discover} title={dict.home.roomsTitle} subtitle={dict.home.roomsSubtitle} tone="surface">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.slice(0, 3).map((room) => (
              <RoomCard
                key={room.roomTypeId}
                room={room}
                href={websiteHref(routing, ctx.locale, WEBSITE_ROUTES.room(room.slug))}
                bookHref={bookingHref(routing, ctx.locale, { roomTypeId: room.roomTypeId })}
                dict={dict}
                locale={ctx.locale}
                defaultLocale={config.defaultLocale}
              />
            ))}
          </div>
          {rooms.length > 3 ? (
            <div className="mt-8">
              <BookButton href={websiteHref(routing, ctx.locale, WEBSITE_ROUTES.rooms)} label={dict.home.allRooms} variant="solid" />
            </div>
          ) : null}
        </Section>
      ) : null}

      {offers.length ? (
        <Section eyebrow={dict.home.discover} title={dict.home.offersTitle} subtitle={dict.home.offersSubtitle}>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {offers.slice(0, 3).map((offer) => (
              <article key={offer.id} className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <SiteImage
                  image={offer.imageUrl ? { url: offer.imageUrl, alt: offer.title } : null}
                  locale={ctx.locale}
                  defaultLocale={config.defaultLocale}
                  ratio="16/9"
                  fallbackLabel={offer.title}
                />
                <div className="flex flex-1 flex-col gap-3 p-5">
                  {offer.badge ? (
                    <span className="w-fit rounded-full bg-[var(--w-accent)]/20 px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--w-primary)]">
                      {offer.badge}
                    </span>
                  ) : null}
                  <h3 className="website-heading text-xl">{offer.title}</h3>
                  {offer.description ? <p className="line-clamp-3 text-sm text-slate-600">{offer.description}</p> : null}
                  <div className="mt-auto pt-2">
                    <Link
                      href={bookingHref(routing, ctx.locale, { ratePlanId: offer.ratePlanId, promo: offer.promoCode })}
                      className="inline-flex h-11 items-center justify-center rounded-full bg-[var(--w-primary)] px-5 text-xs font-semibold uppercase tracking-[0.12em] text-white"
                    >
                      {dict.offers.book}
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </Section>
      ) : null}

      {config.facilities.length ? (
        <Section title={dict.home.facilitiesTitle} subtitle={configText(config.content.facilitiesIntro, ctx.locale, config)} tone="surface">
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {config.facilities.slice(0, 9).map((facility) => (
              <li key={facility.code} className="rounded-2xl border border-slate-200 bg-white p-5">
                <p className="website-heading text-lg">{configText(facility.name, ctx.locale, config)}</p>
                {facility.description ? (
                  <p className="mt-2 text-sm text-slate-600">{configText(facility.description, ctx.locale, config)}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {gallery.length ? (
        <Section title={dict.home.galleryTitle} subtitle={configText(config.content.galleryIntro, ctx.locale, config)}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {gallery.slice(0, 8).map((image, index) => (
              <SiteImage
                key={`${image.url}-${index}`}
                image={image}
                locale={ctx.locale}
                defaultLocale={config.defaultLocale}
                className="rounded-xl"
                ratio="1/1"
                fallbackLabel={config.name}
              />
            ))}
          </div>
          <div className="mt-8">
            <BookButton href={websiteHref(routing, ctx.locale, WEBSITE_ROUTES.gallery)} label={dict.gallery.title} variant="solid" />
          </div>
        </Section>
      ) : null}

      <Section tone="dark" className="text-center">
        <h2 className="website-heading mx-auto max-w-2xl text-3xl sm:text-4xl">{dict.home.ctaTitle}</h2>
        <p className="mx-auto mt-4 max-w-xl text-white/80">{dict.home.ctaText}</p>
        <div className="mt-8 flex justify-center">
          <BookButton href={bookHref} label={dict.common.bookNow} variant="accent" />
        </div>
      </Section>
    </>
  );
}
