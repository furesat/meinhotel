import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery } from "@/server/website/service";
import { BookButton, Section, SiteImage } from "@/components/website/ui";
import { configText } from "@/lib/website/config";
import { formatText } from "@/lib/website/i18n";
import { WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.hotel);
  if (!ctx) return {};
  const { config } = ctx.tenant;
  return websiteMetadata({
    ctx,
    path: WEBSITE_ROUTES.hotel,
    title: ctx.dict.nav.hotel,
    description: configText(config.content.about, ctx.locale, config),
  });
}

export default async function WebsiteAboutPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.hotel);
  if (!ctx) notFound();
  const { config } = ctx.tenant;
  const gallery = await loadWebsiteGallery(config.hotelId);
  const about = configText(config.content.about, ctx.locale, config) || configText(config.content.intro, ctx.locale, config);
  const policies = [
    { label: ctx.dict.contact.checkInOut, value: [config.policies.checkInTime ? formatText(ctx.dict.contact.checkInFrom, { time: config.policies.checkInTime }) : null, config.policies.checkOutTime ? formatText(ctx.dict.contact.checkOutUntil, { time: config.policies.checkOutTime }) : null].filter(Boolean).join(" · ") },
    { label: ctx.dict.booking.cancellationPolicy, value: configText(config.policies.cancellation, ctx.locale, config) },
    { label: ctx.dict.common.children, value: configText(config.policies.children, ctx.locale, config) },
    { label: ctx.dict.booking.policiesTitle, value: configText(config.policies.house, ctx.locale, config) },
  ].filter((entry) => entry.value);

  return (
    <>
      <Section pageTitle eyebrow={config.conceptName ?? config.name} title={ctx.dict.home.aboutTitle} tone="surface">
        <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-start">
          <div className="website-prose text-base leading-relaxed text-slate-600">
            {about ? about.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>) : null}
            <div className="mt-8">
              <BookButton href={ctx.nav.bookHref} label={ctx.dict.common.bookNow} variant="solid" />
            </div>
          </div>
          {gallery[0] ? (
            <SiteImage
              image={gallery[0]}
              locale={ctx.locale}
              defaultLocale={config.defaultLocale}
              className="rounded-2xl"
              ratio="4/5"
              fallbackLabel={config.name}
            />
          ) : null}
        </div>
      </Section>

      {policies.length ? (
        <Section title={ctx.dict.booking.policiesTitle}>
          <dl className="grid gap-6 sm:grid-cols-2">
            {policies.map((entry) => (
              <div key={entry.label} className="rounded-2xl border border-slate-200 bg-white p-5">
                <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{entry.label}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-slate-600">{entry.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      ) : null}
    </>
  );
}
