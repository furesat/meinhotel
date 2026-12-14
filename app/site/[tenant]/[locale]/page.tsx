import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import {
  loadWebsiteFromPrices,
  loadWebsiteGallery,
  loadWebsiteOffers,
  loadWebsiteRooms,
  loadWebsiteStories,
} from "@/server/website/service";
import { AlpenSuedHome } from "@/components/website/alpen-sued-home";
import { BookingBar } from "@/components/website/booking-bar";
import { RoomsEditorial } from "@/components/website/room-card";
import { OffersSection } from "@/components/website/offer-card";
import { NewsletterSection } from "@/components/website/newsletter";
import { subscribeToNewsletter } from "@/server/actions/website-newsletter";
import {
  ClosingCta,
  ExperienceGrid,
  Hero,
  IntroSection,
  LocationSection,
  MomentsGallery,
  PanoramaBreak,
  SeasonsSection,
  SplitChapter,
  TestimonialsSection,
} from "@/components/website/sections";
import { JsonLd } from "@/components/website/ui";
import { configText, sectionText } from "@/lib/website/config";
import { buildHotelJsonLd } from "@/lib/website/seo";
import { averageRating, storiesOfKind } from "@/lib/website/stories";
import { formatText } from "@/lib/website/i18n";
import { defaultStay, MAX_ROOMS } from "@/lib/website/stay";
import { websiteHref, websiteUrl, WEBSITE_ROUTES, bookingHref, mapsDirectionsUrl } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.home);
  if (!ctx) return {};
  const { config } = ctx.tenant;
  return websiteMetadata({
    ctx,
    path: WEBSITE_ROUTES.home,
    title:
      configText(config.seo.title, ctx.locale, config) ||
      configText(config.content.tagline, ctx.locale, config) ||
      config.name,
  });
}

/**
 * The home page is one continuous story, not a stack of widgets. Every chapter
 * below answers the question the guest has at that moment — arrive, understand,
 * picture yourself here, trust, choose, book — and a chapter with nothing to say
 * renders nothing at all, so a small hotel gets a short, complete page rather
 * than a long empty one.
 */
export default async function WebsiteHomePage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.home);
  if (!ctx) notFound();

  const { config, online, today } = ctx.tenant;
  const { dict, routing } = ctx;
  const [rooms, offers, gallery, stories, prices] = await Promise.all([
    loadWebsiteRooms(config.hotelId, ctx.locale, config.defaultLocale),
    loadWebsiteOffers(config.hotelId, ctx.locale, config.defaultLocale, today),
    loadWebsiteGallery(config.hotelId),
    loadWebsiteStories(config.hotelId),
    loadWebsiteFromPrices(config.hotelId, today),
  ]);

  const of = (kind: Parameters<typeof storiesOfKind>[1], limit?: number) =>
    storiesOfKind(stories, kind, ctx.locale, config.defaultLocale, limit);

  const experiences = of("experience", 6);
  const seasons = of("season");
  const testimonials = of("testimonial", 3);
  const wellness = of("wellness");
  const culinary = of("culinary");
  const journey = of("journey");

  const href = (path: string) => websiteHref(routing, ctx.locale, path);
  const copy = (key: string, fallback: { eyebrow?: string; headline?: string; body?: string } = {}) =>
    sectionText(config, key, ctx.locale, fallback);

  const intro = configText(config.content.intro, ctx.locale, config);
  const tagline = configText(config.content.tagline, ctx.locale, config);
  const heroCopy = copy("hero", { headline: config.name, body: tagline });
  const place = [config.contact.city, config.contact.country].filter(Boolean).join(" · ");

  const stats = config.content.stats
    .map((stat) => ({
      value: configText(stat.value, ctx.locale, config),
      label: configText(stat.label, ctx.locale, config),
    }))
    .filter((stat) => stat.value || stat.label);

  const directions = mapsDirectionsUrl(config.contact);
  const guestAverage = averageRating(testimonials);

  // Unpublished MARS design preview. No PMS inventory or pricing is mocked.
  if (config.hotelId === "f680ea3c-2a13-46f2-abe0-05258f576808" && ctx.locale === "de") {
    return <AlpenSuedHome bookHref={ctx.nav.bookHref} roomsHref={href(WEBSITE_ROUTES.rooms)} contactHref={href(WEBSITE_ROUTES.contact)}
      booking={<BookingBar bookHref={ctx.nav.bookHref} dict={dict} locale={ctx.locale} hotelId={config.hotelId} today={today} initial={defaultStay(today)} limits={{ maxAdults: online.maxAdults, maxChildren: online.maxChildren, couplesOnly: online.couplesOnly, maxRooms: MAX_ROOMS }} variant="hero" />}
      rooms={<RoomsEditorial eyebrow="PMS · Live-Zimmerkategorien" headline="Verfügbare Kategorien im System" body="Die aktuellen Zimmerkategorien stammen aus dem bestehenden PMS; das 40-Zimmer-Konzept ist eine Designstudie." rooms={rooms.slice(0,4)} hrefFor={(room)=>href(WEBSITE_ROUTES.room(room.slug))} bookHrefFor={(room)=>bookingHref(routing,ctx.locale,{roomTypeId:room.roomTypeId})} prices={prices} dict={dict} locale={ctx.locale} defaultLocale={config.defaultLocale} tone="surface" allHref={href(WEBSITE_ROUTES.rooms)} />}
    />;
  }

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

      {/* 01 — arrive */}
      <Hero
        image={config.brand.heroImages[0] ?? null}
        kicker={heroCopy.eyebrow || place}
        headline={heroCopy.headline}
        subline={heroCopy.body}
        fallbackLabel={config.name}
        scene="peak"
        primary={{ href: href(WEBSITE_ROUTES.hotel), label: dict.editorial.exploreStay }}
        secondary={{ href: href(WEBSITE_ROUTES.rooms), label: dict.editorial.discoverRooms }}
      >
        <div className="mx-auto w-full max-w-[1440px] px-6 pb-8 sm:px-10 sm:pb-12">
          <BookingBar
            bookHref={ctx.nav.bookHref}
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
      </Hero>

      {/* 02 — understand */}
      <IntroSection
        eyebrow={copy("intro", { eyebrow: dict.editorial.introEyebrow }).eyebrow}
        headline={copy("intro", { headline: dict.home.aboutTitle }).headline}
        body={copy("intro").body || intro}
        stats={stats}
        image={gallery[0] ?? null}
        locale={ctx.locale}
        defaultLocale={config.defaultLocale}
        moreHref={href(WEBSITE_ROUTES.hotel)}
        moreLabel={dict.common.more}
        fallbackLabel={config.name}
      />

      {/* 03 — picture yourself in a room */}
      <RoomsEditorial
        eyebrow={copy("rooms", { eyebrow: dict.home.discover }).eyebrow}
        headline={copy("rooms", { headline: dict.home.roomsTitle }).headline}
        body={copy("rooms", { body: dict.home.roomsSubtitle }).body}
        rooms={rooms.slice(0, 4)}
        hrefFor={(room) => href(WEBSITE_ROUTES.room(room.slug))}
        bookHrefFor={(room) => bookingHref(routing, ctx.locale, { roomTypeId: room.roomTypeId })}
        prices={prices}
        dict={dict}
        locale={ctx.locale}
        defaultLocale={config.defaultLocale}
        tone="surface"
        allHref={rooms.length > 4 ? href(WEBSITE_ROUTES.rooms) : undefined}
      />

      {/* 04 — breathe */}
      <PanoramaBreak
        image={config.brand.heroImages[1] ?? gallery[1] ?? null}
        line={copy("break", { headline: dict.editorial.breakTitle }).headline}
      />

      {/* 05 — warmth */}
      {wellness.length || copy("wellness").headline ? (
        <SplitChapter
          eyebrow={copy("wellness", { eyebrow: dict.editorial.wellnessEyebrow }).eyebrow}
          headline={copy("wellness", { headline: dict.editorial.wellnessTitle }).headline}
          body={copy("wellness").body}
          labels={wellness.map((entry) => entry.title).filter(Boolean)}
          image={wellness[0]?.imageUrl ?? null}
          secondaryImage={wellness[1]?.imageUrl ?? null}
          tone="surface"
          scene="water"
          fallbackLabel={config.name}
          cta={
            ctx.sections.includes("wellness")
              ? { href: href(WEBSITE_ROUTES.wellness), label: dict.editorial.wellnessCta }
              : undefined
          }
        />
      ) : null}

      {/* 06 — evening */}
      {culinary.length || copy("culinary").headline ? (
        <SplitChapter
          eyebrow={copy("culinary", { eyebrow: dict.editorial.culinaryEyebrow }).eyebrow}
          headline={copy("culinary", { headline: dict.editorial.culinaryTitle }).headline}
          body={copy("culinary").body}
          labels={culinary.map((entry) => entry.title).filter(Boolean)}
          image={culinary[0]?.imageUrl ?? null}
          secondaryImage={culinary[1]?.imageUrl ?? null}
          tone="dark"
          reverse
          scene="table"
          fallbackLabel={config.name}
          cta={
            ctx.sections.includes("culinary")
              ? { href: href(WEBSITE_ROUTES.culinary), label: dict.editorial.culinaryCta }
              : undefined
          }
        />
      ) : null}

      {/* 07 — the year */}
      <SeasonsSection
        eyebrow={copy("seasons", { eyebrow: dict.editorial.seasonsEyebrow }).eyebrow}
        headline={copy("seasons", { headline: dict.editorial.seasonsTitle }).headline}
        seasons={seasons}
        ctaLabel={dict.common.more}
        hrefFor={(season) =>
          season.slug === "winter" && ctx.sections.includes("winter")
            ? href(WEBSITE_ROUTES.winter)
            : season.slug === "summer" && ctx.sections.includes("summer")
              ? href(WEBSITE_ROUTES.summer)
              : null
        }
      />

      {/* 08 — what you would do */}
      <ExperienceGrid
        eyebrow={copy("experiences", { eyebrow: dict.editorial.experiencesEyebrow }).eyebrow}
        headline={copy("experiences", { headline: dict.editorial.experiencesTitle }).headline}
        body={copy("experiences").body}
        experiences={experiences}
        tone="surface"
        cta={
          experiences.length >= 6
            ? { href: href(WEBSITE_ROUTES.experiences), label: dict.editorial.experiencesCta }
            : undefined
        }
      />

      {/* 09 — how far away it is */}
      <LocationSection
        eyebrow={copy("location", { eyebrow: dict.editorial.locationEyebrow }).eyebrow}
        headline={copy("location", { headline: dict.home.locationTitle }).headline}
        body={copy("location").body || configText(config.content.locationIntro, ctx.locale, config)}
        legs={journey}
        address={[
          config.contact.addressLine,
          [config.contact.postalCode, config.contact.city].filter(Boolean).join(" "),
          config.contact.country,
        ].filter((line): line is string => Boolean(line && line.trim()))}
        coordinates={
          config.contact.latitude != null && config.contact.longitude != null
            ? { latitude: config.contact.latitude, longitude: config.contact.longitude }
            : null
        }
        directionsHref={directions}
        ctaLabel={dict.editorial.locationCta}
        tone="paper"
      />

      {/* 10 — a reason to come now */}
      <OffersSection
        eyebrow={copy("offers", { eyebrow: dict.home.discover }).eyebrow}
        headline={copy("offers", { headline: dict.home.offersTitle }).headline}
        body={copy("offers", { body: configText(config.content.offersIntro, ctx.locale, config) || dict.home.offersSubtitle }).body}
        offers={offers.map((offer) => ({
          id: offer.id,
          slug: offer.slug,
          title: offer.title,
          description: offer.description,
          badge: offer.badge,
          imageUrl: offer.imageUrl,
          minNights: offer.minNights,
          bookHref: bookingHref(routing, ctx.locale, { ratePlanId: offer.ratePlanId, promo: offer.promoCode }),
        }))}
        dict={dict}
        tone="surface"
        allHref={href(WEBSITE_ROUTES.offers)}
      />

      {/* 11 — trust */}
      <TestimonialsSection
        eyebrow={copy("testimonials", { eyebrow: dict.editorial.testimonialsEyebrow }).eyebrow}
        headline={copy("testimonials", { headline: dict.editorial.testimonialsTitle }).headline}
        testimonials={testimonials}
        average={guestAverage}
        averageLabel={guestAverage ? formatText(dict.editorial.ratingOf, { score: guestAverage.toFixed(1) }) : undefined}
      />

      {/* 12 — atmosphere */}
      {gallery.length || !config.brand.heroImages.length ? (
        <MomentsGallery
          eyebrow={copy("moments", { eyebrow: dict.editorial.momentsEyebrow }).eyebrow}
          headline={copy("moments", { headline: dict.editorial.momentsTitle }).headline}
          images={gallery}
          locale={ctx.locale}
          defaultLocale={config.defaultLocale}
          fallbackLabel={config.name}
          moreHref={gallery.length > 6 ? href(WEBSITE_ROUTES.gallery) : undefined}
          moreLabel={dict.gallery.title}
        />
      ) : null}

      {/* 13 — stay in touch */}
      <NewsletterSection
        eyebrow={copy("newsletter").eyebrow}
        headline={copy("newsletter", { headline: dict.editorial.newsletterTitle }).headline}
        body={copy("newsletter", { body: dict.editorial.newsletterText }).body}
        dict={dict}
        tenant={ctx.tenantKey}
        locale={ctx.locale}
        action={subscribeToNewsletter}
      />

      {/* 14 — book */}
      <ClosingCta
        headline={copy("finalCta", { headline: dict.editorial.finalTitle }).headline}
        body={copy("finalCta", { body: dict.home.ctaText }).body}
        image={config.brand.heroImages[2] ?? gallery[2] ?? null}
        primary={{ href: ctx.nav.bookHref, label: dict.editorial.finalCta }}
        secondary={{ href: href(WEBSITE_ROUTES.rooms), label: dict.editorial.discoverRooms }}
      />
    </>
  );
}
