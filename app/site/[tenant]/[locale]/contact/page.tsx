import { getCountryName } from "@/lib/countries";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ClickToLoadMap } from "@/components/website/click-to-load-map";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { BookButton, Section } from "@/components/website/ui";
import { configText } from "@/lib/website/config";
import { formatText } from "@/lib/website/i18n";
import { WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.contact);
  if (!ctx) return {};
  return websiteMetadata({ ctx, path: WEBSITE_ROUTES.contact, title: ctx.dict.contact.title, description: ctx.dict.contact.subtitle });
}

export default async function WebsiteContactPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.contact);
  if (!ctx) notFound();
  const { config } = ctx.tenant;
  const address = [config.contact.addressLine, [config.contact.postalCode, config.contact.city].filter(Boolean).join(" "), getCountryName(config.contact.country, ctx.locale)]
    .filter(Boolean)
    .join(", ");
  const mapUrl =
    config.contact.mapUrl ??
    (config.contact.latitude != null && config.contact.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${config.contact.latitude},${config.contact.longitude}`
      : address
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${config.name} ${address}`)}`
        : null);

  return (
    <Section
      pageTitle
      eyebrow={config.name}
      title={ctx.dict.contact.title}
      subtitle={configText(config.content.locationIntro, ctx.locale, config) || ctx.dict.contact.subtitle}
      tone="surface"
    >
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <dl className="space-y-4 text-sm">
            {address ? (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{ctx.dict.common.address}</dt>
                <dd className="mt-1 leading-relaxed text-slate-700">{address}</dd>
              </div>
            ) : null}
            {config.contact.phone ? (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{ctx.dict.common.phone}</dt>
                <dd className="mt-1">
                  <a href={`tel:${config.contact.phone.replace(/[^+\d]/g, "")}`} className="text-slate-700 underline-offset-4 hover:underline">
                    {config.contact.phone}
                  </a>
                </dd>
              </div>
            ) : null}
            {config.contact.email ? (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{ctx.dict.common.email}</dt>
                <dd className="mt-1">
                  <a href={`mailto:${config.contact.email}`} className="text-slate-700 underline-offset-4 hover:underline">
                    {config.contact.email}
                  </a>
                </dd>
              </div>
            ) : null}
            {config.contact.whatsapp ? (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{ctx.dict.contact.whatsapp}</dt>
                <dd className="mt-1">
                  <a
                    href={`https://wa.me/${config.contact.whatsapp.replace(/\D/g, "")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-700 underline-offset-4 hover:underline"
                  >
                    {config.contact.whatsapp}
                  </a>
                </dd>
              </div>
            ) : null}
            {config.policies.checkInTime || config.policies.checkOutTime ? (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{ctx.dict.contact.checkInOut}</dt>
                <dd className="mt-1 text-slate-700">
                  {config.policies.checkInTime ? formatText(ctx.dict.contact.checkInFrom, { time: config.policies.checkInTime }) : ""}
                  {config.policies.checkInTime && config.policies.checkOutTime ? " · " : ""}
                  {config.policies.checkOutTime ? formatText(ctx.dict.contact.checkOutUntil, { time: config.policies.checkOutTime }) : ""}
                </dd>
              </div>
            ) : null}
          </dl>

          <div className="mt-6 flex flex-wrap gap-3">
            <BookButton href={ctx.nav.bookHref} label={ctx.dict.common.bookNow} variant="solid" />
            {mapUrl ? (
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-12 items-center justify-center rounded-full border border-slate-300 px-6 text-sm font-semibold uppercase tracking-[0.12em] text-slate-700"
              >
                {ctx.dict.contact.directions}
              </a>
            ) : null}
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {config.contact.latitude != null && config.contact.longitude != null ? (
            <ClickToLoadMap
              title={config.name}
              address={address || config.name}
              buttonLabel={ctx.dict.contact.loadMap}
              note={ctx.dict.contact.mapNote}
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${config.contact.longitude - 0.01}%2C${
                config.contact.latitude - 0.01
              }%2C${config.contact.longitude + 0.01}%2C${config.contact.latitude + 0.01}&layer=mapnik&marker=${
                config.contact.latitude
              }%2C${config.contact.longitude}`}
            />
          ) : (
            <div className="flex h-full min-h-[320px] items-center justify-center bg-[var(--w-surface)] p-8 text-center text-sm text-slate-500">
              {address || config.name}
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
