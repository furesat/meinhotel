/* eslint-disable @next/next/no-img-element */
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsitePages } from "@/server/website/service";
import { Section } from "@/components/website/ui";
import { pickLocalized, type LocalizedText } from "@/lib/website/locale";
import { WEBSITE_ROUTES } from "@/lib/website/urls";

// CMS pages: the foundation for "add a page in PMS settings" without a deploy.
// A block is { type, text|url|items }; unknown types are skipped rather than
// rendered as raw data.
type Params = { tenant: string; locale: string; slug: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale, slug } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.page(slug));
  if (!ctx) return {};
  const pages = await loadWebsitePages(ctx.tenant.config.hotelId, ctx.locale, ctx.tenant.config.defaultLocale);
  const page = pages.find((candidate) => candidate.slug === slug);
  if (!page) return {};
  return websiteMetadata({ ctx, path: WEBSITE_ROUTES.page(page.slug), title: page.title, description: page.excerpt });
}

export default async function WebsiteCustomPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale, slug } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.page(slug));
  if (!ctx) notFound();
  const pages = await loadWebsitePages(ctx.tenant.config.hotelId, ctx.locale, ctx.tenant.config.defaultLocale);
  const page = pages.find((candidate) => candidate.slug === slug);
  if (!page) notFound();

  const options = { defaultLocale: ctx.tenant.config.defaultLocale };

  return (
    <Section pageTitle eyebrow={ctx.tenant.config.name} title={page.title} subtitle={page.excerpt || undefined} tone="surface">
      <div className="website-prose max-w-3xl text-base leading-relaxed text-slate-600">
        {page.blocks.map((raw, index) => {
          const block = (raw ?? {}) as Record<string, unknown>;
          const type = typeof block.type === "string" ? block.type : "paragraph";
          const text = pickLocalized(block.text as LocalizedText, ctx.locale, options);
          if (type === "heading" && text) {
            return (
              <h2 key={index} className="website-heading mt-8 text-2xl text-slate-900">
                {text}
              </h2>
            );
          }
          if (type === "image" && typeof block.url === "string") {
            return (
              <img
                key={index}
                src={block.url}
                alt={pickLocalized(block.alt as LocalizedText, ctx.locale, options)}
                loading="lazy"
                decoding="async"
                className="my-6 w-full rounded-2xl object-cover"
              />
            );
          }
          if (type === "list" && Array.isArray(block.items)) {
            return (
              <ul key={index} className="my-4 list-disc pl-5">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{pickLocalized(item as LocalizedText, ctx.locale, options)}</li>
                ))}
              </ul>
            );
          }
          return text ? <p key={index}>{text}</p> : null;
        })}
      </div>
    </Section>
  );
}
