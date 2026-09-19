import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteStories } from "@/server/website/service";
import { ClosingCta, ExperienceGrid, Hero } from "@/components/website/sections";
import { sectionText } from "@/lib/website/config";
import { storiesOfKind } from "@/lib/website/stories";
import { websiteHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

const ROUTE = WEBSITE_ROUTES.experiences;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) return {};
  const copy = sectionText(ctx.tenant.config, "experiences", ctx.locale, {
    headline: ctx.dict.editorial.experiencesTitle,
  });
  return websiteMetadata({ ctx, path: ROUTE, title: copy.headline, description: copy.body });
}

export default async function WebsiteExperiencesPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) notFound();
  const { config } = ctx.tenant;

  const [stories, gallery] = await Promise.all([
    loadWebsiteStories(config.hotelId),
    loadWebsiteGallery(config.hotelId),
  ]);
  const experiences = storiesOfKind(stories, "experience", ctx.locale, config.defaultLocale);
  if (!experiences.length) notFound();

  const copy = sectionText(config, "experiences", ctx.locale, {
    eyebrow: ctx.dict.editorial.experiencesEyebrow,
    headline: ctx.dict.editorial.experiencesTitle,
  });

  return (
    <>
      <Hero
        image={config.brand.heroImages[1] ?? gallery[1] ?? null}
        kicker={copy.eyebrow}
        headline={copy.headline}
        subline={copy.body}
        fallbackLabel={config.name}
        scene="forest"
        height="short"
      />
      <ExperienceGrid headline="" experiences={experiences} tone="paper" />
      <ClosingCta
        headline={ctx.dict.editorial.finalTitle}
        image={config.brand.heroImages[2] ?? gallery[2] ?? null}
        primary={{ href: ctx.nav.bookHref, label: ctx.dict.editorial.finalCta }}
        secondary={{
          href: websiteHref(ctx.routing, ctx.locale, WEBSITE_ROUTES.rooms),
          label: ctx.dict.editorial.discoverRooms,
        }}
      />
    </>
  );
}
