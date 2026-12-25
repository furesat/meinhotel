import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteOffers } from "@/server/website/service";
import { EmptyState, Section, SiteImage } from "@/components/website/ui";
import { formatText } from "@/lib/website/i18n";
import { configText } from "@/lib/website/config";
import { bookingHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.offers);
  if (!ctx) return {};
  return websiteMetadata({ ctx, path: WEBSITE_ROUTES.offers, title: ctx.dict.offers.title, description: ctx.dict.offers.subtitle });
}

export default async function WebsiteOffersPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.offers);
  if (!ctx) notFound();
  const { config, today } = ctx.tenant;
  const offers = await loadWebsiteOffers(config.hotelId, ctx.locale, config.defaultLocale, today);

  return (
    <Section
      pageTitle
      eyebrow={config.name}
      title={ctx.dict.offers.title}
      subtitle={configText(config.content.offersIntro, ctx.locale, config) || ctx.dict.offers.subtitle}
      tone="surface"
    >
      {offers.length ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {offers.map((offer) => (
            <article key={offer.id} className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <SiteImage
                image={offer.imageUrl ? { url: offer.imageUrl, alt: offer.title } : null}
                locale={ctx.locale}
                defaultLocale={config.defaultLocale}
                ratio="16/9"
                fallbackLabel={offer.title}
              />
              <div className="flex flex-1 flex-col gap-3 p-5">
                {offer.badge ? (
                  <span className="w-fit rounded-full bg-[var(--w-accent)]/20 px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--w-primary)]">
                    {offer.badge}
                  </span>
                ) : null}
                <h2 className="website-heading text-xl">{offer.title}</h2>
                {offer.description ? <p className="text-sm leading-relaxed text-slate-600">{offer.description}</p> : null}
                <ul className="text-xs text-slate-500">
                  {offer.minNights ? <li>{formatText(ctx.dict.offers.minNights, { count: offer.minNights })}</li> : null}
                  {offer.validFrom || offer.validTo ? (
                    <li>
                      {ctx.dict.offers.validity}: {offer.validFrom ?? "…"} – {offer.validTo ?? "…"}
                    </li>
                  ) : null}
                </ul>
                {offer.terms ? <p className="text-xs leading-relaxed text-slate-500">{offer.terms}</p> : null}
                <div className="mt-auto pt-2">
                  <Link
                    href={bookingHref(ctx.routing, ctx.locale, { ratePlanId: offer.ratePlanId, promo: offer.promoCode })}
                    className="inline-flex h-11 items-center justify-center rounded-full bg-[var(--w-primary)] px-5 text-xs font-semibold uppercase tracking-[0.12em] text-white"
                  >
                    {ctx.dict.offers.book}
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState title={ctx.dict.offers.empty} hint={ctx.dict.home.ctaText} />
      )}
    </Section>
  );
}
