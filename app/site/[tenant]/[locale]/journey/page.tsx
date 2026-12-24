import { getCountryName } from "@/lib/countries";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteStories } from "@/server/website/service";
import { ClosingCta, FaqSection, Hero, LocationSection } from "@/components/website/sections";
import { configText, sectionText } from "@/lib/website/config";
import { storiesOfKind } from "@/lib/website/stories";
import { mapsDirectionsUrl, websiteHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

const ROUTE = WEBSITE_ROUTES.journey;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) return {};
  const copy = sectionText(ctx.tenant.config, "journey", ctx.locale, { headline: ctx.dict.editorial.journeyTitle });
  return websiteMetadata({ ctx, path: ROUTE, title: copy.headline, description: copy.body });
}

export default async function WebsiteJourneyPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) notFound();
  const { config } = ctx.tenant;

  const [stories, gallery] = await Promise.all([
    loadWebsiteStories(config.hotelId),
    loadWebsiteGallery(config.hotelId),
  ]);
  const legs = storiesOfKind(stories, "journey", ctx.locale, config.defaultLocale);
  if (!legs.length) notFound();

  const copy = sectionText(config, "journey", ctx.locale, {
    eyebrow: ctx.dict.editorial.journeyEyebrow,
    headline: ctx.dict.editorial.journeyTitle,
  });
  // Arrival questions belong next to the arrival information.
  const faq = storiesOfKind(stories, "faq", ctx.locale, config.defaultLocale, 6);

  return (
    <>
      <Hero
        image={config.brand.heroImages[2] ?? gallery[2] ?? null}
        kicker={copy.eyebrow}
        headline={copy.headline}
        subline={copy.body}
        fallbackLabel={config.name}
        scene="valley"
        height="short"
      />

      <LocationSection
        headline={configText(config.content.locationIntro, ctx.locale, config) || copy.headline}
        legs={legs}
        address={[
          config.contact.addressLine,
          [config.contact.postalCode, config.contact.city].filter(Boolean).join(" "),
          getCountryName(config.contact.country, ctx.locale),
        ].filter((line): line is string => Boolean(line && line.trim()))}
        coordinates={
          config.contact.latitude != null && config.contact.longitude != null
            ? { latitude: config.contact.latitude, longitude: config.contact.longitude }
            : null
        }
        directionsHref={mapsDirectionsUrl(config.contact)}
        ctaLabel={ctx.dict.editorial.locationCta}
        tone="paper"
      />

      <FaqSection eyebrow={ctx.dict.editorial.faqEyebrow} headline={ctx.dict.editorial.faqTitle} entries={faq} />

      <ClosingCta
        headline={ctx.dict.editorial.finalTitle}
        image={config.brand.heroImages[0] ?? null}
        primary={{ href: ctx.nav.bookHref, label: ctx.dict.editorial.finalCta }}
        secondary={{
          href: websiteHref(ctx.routing, ctx.locale, WEBSITE_ROUTES.contact),
          label: ctx.dict.nav.contact,
        }}
      />
    </>
  );
}
