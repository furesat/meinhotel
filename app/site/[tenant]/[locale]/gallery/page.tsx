import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteRooms } from "@/server/website/service";
import { EmptyState, Section, SiteImage } from "@/components/website/ui";
import { configText } from "@/lib/website/config";
import { WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.gallery);
  if (!ctx) return {};
  return websiteMetadata({ ctx, path: WEBSITE_ROUTES.gallery, title: ctx.dict.gallery.title, description: ctx.dict.gallery.subtitle });
}

export default async function WebsiteGalleryPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.gallery);
  if (!ctx) notFound();
  const { config } = ctx.tenant;
  const [gallery, rooms] = await Promise.all([
    loadWebsiteGallery(config.hotelId),
    loadWebsiteRooms(config.hotelId, ctx.locale, config.defaultLocale),
  ]);
  // Room photography is part of the hotel's gallery — no duplicate uploads.
  const images = [...config.brand.heroImages, ...gallery, ...rooms.flatMap((room) => room.images)];

  return (
    <Section
      pageTitle
      eyebrow={config.name}
      title={ctx.dict.gallery.title}
      subtitle={configText(config.content.galleryIntro, ctx.locale, config) || ctx.dict.gallery.subtitle}
      tone="surface"
    >
      {images.length ? (
        <div className="columns-2 gap-3 sm:columns-3 lg:columns-4 [&>*]:mb-3">
          {images.map((image, index) => (
            <SiteImage
              key={`${image.url}-${index}`}
              image={image}
              locale={ctx.locale}
              defaultLocale={config.defaultLocale}
              className="break-inside-avoid rounded-xl"
              ratio={index % 3 === 0 ? "3/4" : "4/3"}
              fallbackLabel={config.name}
              seed={index}
            />
          ))}
        </div>
      ) : (
        <EmptyState title={ctx.dict.gallery.empty} />
      )}
    </Section>
  );
}
