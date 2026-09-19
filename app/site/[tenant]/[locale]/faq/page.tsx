import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteStories } from "@/server/website/service";
import { ClosingCta, FaqSection, Hero } from "@/components/website/sections";
import { JsonLd } from "@/components/website/ui";
import { sectionText } from "@/lib/website/config";
import { buildFaqJsonLd } from "@/lib/website/seo";
import { storiesOfKind } from "@/lib/website/stories";
import { websiteHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

const ROUTE = WEBSITE_ROUTES.faq;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) return {};
  const copy = sectionText(ctx.tenant.config, "faq", ctx.locale, { headline: ctx.dict.editorial.faqTitle });
  return websiteMetadata({ ctx, path: ROUTE, title: copy.headline, description: copy.body });
}

export default async function WebsiteFaqPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) notFound();
  const { config } = ctx.tenant;

  const [stories, gallery] = await Promise.all([
    loadWebsiteStories(config.hotelId),
    loadWebsiteGallery(config.hotelId),
  ]);
  const entries = storiesOfKind(stories, "faq", ctx.locale, config.defaultLocale);
  if (!entries.length) notFound();

  const copy = sectionText(config, "faq", ctx.locale, {
    eyebrow: ctx.dict.editorial.faqEyebrow,
    headline: ctx.dict.editorial.faqTitle,
  });

  return (
    <>
      {/* Google renders answered questions straight in the result page — worth
          the few extra bytes of structured data. */}
      <JsonLd data={buildFaqJsonLd(entries.map((entry) => ({ question: entry.title, answer: entry.body })))} />

      <Hero
        image={config.brand.heroImages[1] ?? gallery[1] ?? null}
        kicker={copy.eyebrow}
        headline={copy.headline}
        subline={copy.body}
        fallbackLabel={config.name}
        scene="interior"
        height="short"
      />

      <FaqSection headline="" entries={entries} tone="paper" />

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
