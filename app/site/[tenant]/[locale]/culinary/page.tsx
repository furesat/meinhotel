import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteStories } from "@/server/website/service";
import { ChapterPage } from "@/components/website/chapter-page";
import { configText, sectionText } from "@/lib/website/config";
import { storiesOfKind } from "@/lib/website/stories";
import { websiteHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

const ROUTE = WEBSITE_ROUTES.culinary;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) return {};
  const copy = sectionText(ctx.tenant.config, "culinary", ctx.locale, { headline: ctx.dict.editorial.culinaryTitle });
  return websiteMetadata({ ctx, path: ROUTE, title: copy.headline, description: copy.body });
}

export default async function WebsiteCulinaryPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) notFound();
  const { config } = ctx.tenant;

  const [stories, gallery] = await Promise.all([
    loadWebsiteStories(config.hotelId),
    loadWebsiteGallery(config.hotelId),
  ]);
  const chapters = storiesOfKind(stories, "culinary", ctx.locale, config.defaultLocale);
  if (!chapters.length) notFound();

  const copy = sectionText(config, "culinary", ctx.locale, {
    eyebrow: ctx.dict.editorial.culinaryEyebrow,
    headline: ctx.dict.editorial.culinaryTitle,
  });

  return (
    <ChapterPage
      heroImage={config.brand.heroImages[2] ?? gallery[2] ?? null}
      heroKicker={copy.eyebrow}
      heroHeadline={copy.headline}
      heroSubline={copy.body}
      heroScene="table"
      fallbackLabel={config.name}
      intro={configText(config.content.facilitiesIntro, ctx.locale, config)}
      chapters={chapters}
      dict={ctx.dict}
      bookHref={ctx.nav.bookHref}
      closingHeadline={ctx.dict.editorial.finalTitle}
      closingImage={config.brand.heroImages[2] ?? gallery[2] ?? null}
      roomsHref={websiteHref(ctx.routing, ctx.locale, WEBSITE_ROUTES.rooms)}
    />
  );
}
