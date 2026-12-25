import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { BookButton, EmptyState, Section } from "@/components/website/ui";
import { configText } from "@/lib/website/config";
import { WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.facilities);
  if (!ctx) return {};
  return websiteMetadata({ ctx, path: WEBSITE_ROUTES.facilities, title: ctx.dict.facilities.title, description: ctx.dict.facilities.subtitle });
}

export default async function WebsiteFacilitiesPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.facilities);
  if (!ctx) notFound();
  const { config } = ctx.tenant;

  return (
    <Section
      pageTitle
      eyebrow={config.name}
      title={ctx.dict.facilities.title}
      subtitle={configText(config.content.facilitiesIntro, ctx.locale, config) || ctx.dict.facilities.subtitle}
      tone="surface"
    >
      {config.facilities.length ? (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {config.facilities.map((facility) => (
              <li key={facility.code} className="rounded-2xl border border-slate-200 bg-white p-6">
                <p className="website-heading text-lg">{configText(facility.name, ctx.locale, config)}</p>
                {facility.description ? (
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{configText(facility.description, ctx.locale, config)}</p>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="mt-10">
            <BookButton href={ctx.nav.bookHref} label={ctx.dict.common.bookNow} variant="solid" />
          </div>
        </>
      ) : (
        <EmptyState title={ctx.dict.facilities.empty} />
      )}
    </Section>
  );
}
