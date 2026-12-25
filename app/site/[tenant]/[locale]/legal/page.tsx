import { getCountryName } from "@/lib/countries";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { Section } from "@/components/website/ui";
import { websiteLegalText } from "@/lib/website/legal";
import { WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

const ROUTE = WEBSITE_ROUTES.legal;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) return {};
  const { config } = ctx.tenant;
  return websiteMetadata({ ctx, path: ROUTE, title: websiteLegalText(config, ctx.locale).title, description: config.legalName ?? config.name });
}

export default async function WebsiteLegalPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, ROUTE);
  if (!ctx) notFound();
  const { config } = ctx.tenant;
  const t = websiteLegalText(config, ctx.locale);
  const { contact } = config;
  const address = [contact.addressLine, [contact.postalCode, contact.city].filter(Boolean).join(" "), getCountryName(contact.country, ctx.locale)].filter(Boolean);

  return (
    <Section pageTitle eyebrow={config.name} title={t.title} tone="surface">
      <div className="max-w-3xl space-y-10 text-base leading-relaxed text-slate-700">
        <section>
          <h2 className="website-heading text-2xl text-slate-900">{t.imprint}</h2>
          <address className="mt-4 space-y-1 not-italic">
            <p className="font-semibold text-slate-900">{config.legalName ?? config.name}</p>
            {config.legalName && config.legalName !== config.name ? <p>{config.name}</p> : null}
            {address.map((line) => <p key={line}>{line}</p>)}
            {contact.phone ? <p>{t.phone}: <a className="underline underline-offset-4" href={`tel:${contact.phone.replace(/[^+\d]/g, "")}`}>{contact.phone}</a></p> : null}
            {contact.email ? <p>{t.email}: <a className="underline underline-offset-4" href={`mailto:${contact.email}`}>{contact.email}</a></p> : null}
            {config.policies.taxId ? <p>{t.taxId}: {config.policies.taxId}</p> : null}
          </address>
        </section>
        <section id="privacy" className="scroll-mt-28">
          <h2 className="website-heading text-2xl text-slate-900">{t.privacy}</h2>
          {t.sections.map((section) => (
            <div key={section.heading} className="mt-6">
              <h3 className="font-semibold text-slate-900">{section.heading}</h3>
              {section.paragraphs.map((paragraph) => <p key={paragraph} className="mt-2">{paragraph}</p>)}
            </div>
          ))}
        </section>
      </div>
    </Section>
  );
}
