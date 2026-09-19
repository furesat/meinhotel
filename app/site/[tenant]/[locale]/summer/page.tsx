import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteStories } from "@/server/website/service";
import { ChapterPage } from "@/components/website/chapter-page";
import { storiesByMeta, storyBySlug } from "@/lib/website/stories";
import { websiteHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

const ROUTE = WEBSITE_ROUTES.summer;
const SEASON = "summer";

async function seasonPage(tenant: string, locale: string) {
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) return null;
  const { config } = ctx.tenant;
  const [stories, gallery] = await Promise.all([
    loadWebsiteStories(config.hotelId),
    loadWebsiteGallery(config.hotelId),
  ]);
  const season = storyBySlug(stories, "season", SEASON, ctx.locale, config.defaultLocale);
  if (!season) return null;
  return {
    ctx,
    season,
    gallery,
    // The season's own chapters, then the experiences that belong to it.
    chapters: storiesByMeta(stories, "highlight", "season", SEASON, ctx.locale, config.defaultLocale),
    experiences: storiesByMeta(stories, "experience", "season", SEASON, ctx.locale, config.defaultLocale),
  };
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const page = await seasonPage(tenant, locale);
  if (!page) return {};
  return websiteMetadata({
    ctx: page.ctx,
    path: ROUTE,
    title: page.season.title,
    description: page.season.body,
    images: page.season.imageUrl ? [page.season.imageUrl] : [],
  });
}

export default async function WebsiteSummerPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const page = await seasonPage(tenant, locale);
  if (!page) notFound();
  const { ctx, season, gallery, chapters, experiences } = page;
  const { config } = ctx.tenant;

  return (
    <ChapterPage
      heroImage={season.imageUrl ? { url: season.imageUrl, alt: season.imageAlt } : (gallery[1] ?? null)}
      heroKicker={season.subtitle}
      heroHeadline={season.title}
      heroSubline={season.body}
      heroScene="forest"
      fallbackLabel={season.title}
      chapters={chapters}
      extras={experiences}
      extrasEyebrow={ctx.dict.editorial.experiencesEyebrow}
      extrasHeadline={ctx.dict.editorial.experiencesTitle}
      dict={ctx.dict}
      bookHref={ctx.nav.bookHref}
      closingHeadline={ctx.dict.editorial.finalTitle}
      closingImage={config.brand.heroImages[0] ?? null}
      roomsHref={websiteHref(ctx.routing, ctx.locale, WEBSITE_ROUTES.rooms)}
    />
  );
}
