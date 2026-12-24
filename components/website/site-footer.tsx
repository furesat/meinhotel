// Website footer: the last thing a guest reads, so it is given room.
//
// Four columns — where to go next, service, legal, and the house itself — plus
// the one CTA that matters. Everything comes from the tenant's website
// configuration; nothing about a hotel is hardcoded here.

import type { WebsiteLocale } from "@/lib/website/locale";
import { getCountryName } from "@/lib/countries";
import Link from "next/link";
import type { TenantWebsiteConfig } from "@/lib/website/config";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import { formatText } from "@/lib/website/i18n";
import type { WebsiteNav } from "@/lib/website/nav";
import { LOCALE_LABELS } from "@/lib/localization/registry";

const SOCIAL_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X",
  tripadvisor: "Tripadvisor",
  youtube: "YouTube",
};

export function SiteFooter({
  config,
  nav,
  dict,
  locale,
}: {
  config: TenantWebsiteConfig;
  nav: WebsiteNav;
  dict: WebsiteDictionary;
  locale: WebsiteLocale;
}) {
  const social = Object.entries(config.contact.social).filter(([, href]) => Boolean(href)) as [string, string][];
  const addressLines = [
    config.contact.addressLine,
    [config.contact.postalCode, config.contact.city].filter(Boolean).join(" "),
    getCountryName(config.contact.country, locale),
  ].filter((line): line is string => Boolean(line && line.trim()));

  return (
    <footer className="bg-[var(--w-primary)] text-[var(--w-surface)]">
      <div className="mx-auto w-full min-w-0 max-w-[1440px] px-5 pb-36 pt-16 sm:px-10 sm:py-28">
        {/* Closing call to action */}
        <div className="flex flex-col gap-8 border-b border-white/10 pb-16 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl">
            <p className="website-heading w-h2">{config.name}</p>
            {addressLines.length ? (
              <p className="mt-4 text-sm leading-relaxed text-[var(--w-surface)]/70">{addressLines.join(" · ")}</p>
            ) : null}
          </div>
          <Link
            href={nav.bookHref}
            className="inline-flex min-h-12 w-fit max-w-full items-center justify-center rounded-[2px] bg-[var(--w-accent)] px-6 py-3 text-center text-[0.6875rem] uppercase tracking-[0.12em] text-white transition hover:brightness-110 sm:px-8 sm:tracking-[0.18em]"
          >
            {dict.footer.directBooking}
          </Link>
        </div>

        {/* Columns */}
        <div className="grid gap-12 py-16 sm:grid-cols-2 lg:grid-cols-4">
          <FooterColumn title={dict.nav.menu}>
            {nav.items.map((item) => (
              <li key={item.key}>
                <FooterLink href={item.href}>{item.label}</FooterLink>
              </li>
            ))}
          </FooterColumn>

          <FooterColumn title={dict.footer.service}>
            {nav.secondary.map((item) => (
              <li key={item.key}>
                <FooterLink href={item.href}>{item.label}</FooterLink>
              </li>
            ))}
          </FooterColumn>

          <FooterColumn title={dict.common.phone}>
            {config.contact.phone ? (
              <li>
                <a className="transition hover:text-[var(--w-accent)]" href={`tel:${config.contact.phone.replace(/[^+\d]/g, "")}`}>
                  {config.contact.phone}
                </a>
              </li>
            ) : null}
            {config.contact.email ? (
              <li>
                <a className="transition hover:text-[var(--w-accent)]" href={`mailto:${config.contact.email}`}>
                  {config.contact.email}
                </a>
              </li>
            ) : null}
            {config.contact.whatsapp ? (
              <li>
                <a
                  className="transition hover:text-[var(--w-accent)]"
                  href={`https://wa.me/${config.contact.whatsapp.replace(/\D/g, "")}`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {dict.contact.whatsapp}
                </a>
              </li>
            ) : null}
            {config.policies.checkInTime ? (
              <li className="pt-2 text-[var(--w-surface)]/55">
                {formatText(dict.contact.checkInFrom, { time: config.policies.checkInTime })}
              </li>
            ) : null}
            {config.policies.checkOutTime ? (
              <li className="text-[var(--w-surface)]/55">
                {formatText(dict.contact.checkOutUntil, { time: config.policies.checkOutTime })}
              </li>
            ) : null}
          </FooterColumn>

          <FooterColumn title={dict.footer.follow}>
            {social.length ? (
              social.map(([key, href]) => (
                <li key={key}>
                  <a className="transition hover:text-[var(--w-accent)]" href={href} rel="noopener noreferrer" target="_blank">
                    {SOCIAL_LABELS[key] ?? key}
                  </a>
                </li>
              ))
            ) : (
              <li className="text-[var(--w-surface)]/45">—</li>
            )}
            {nav.localeLinks.length > 1 ? (
              <li className="flex items-center gap-3 pt-4 text-[0.6875rem] uppercase tracking-[0.18em]">
                {nav.localeLinks.map((link) => (
                  <Link
                    key={link.locale}
                    href={link.href}
                    hrefLang={link.locale}
                    title={LOCALE_LABELS[link.locale]}
                    className={link.active ? "text-[var(--w-accent)]" : "text-[var(--w-surface)]/60 hover:text-[var(--w-surface)]"}
                  >
                    {link.locale}
                  </Link>
                ))}
              </li>
            ) : null}
          </FooterColumn>
        </div>

        <div className="flex min-w-0 flex-col gap-3 border-t border-white/10 pt-8 text-xs text-[var(--w-surface)]/50 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {config.legalName ?? config.name}. {dict.footer.rights}
          </p>
          {config.policies.taxId ? (
            <p>
              {dict.footer.taxId}: {config.policies.taxId}
            </p>
          ) : null}
          <Link href={nav.legalHref} className="py-1 text-[var(--w-surface)]/80 underline-offset-4 transition hover:text-[var(--w-accent)] hover:underline">
            {dict.footer.legal}
          </Link>
          <a
            href="https://fures.at"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1.5 text-[var(--w-surface)]/70 transition hover:text-[var(--w-accent)] focus-visible:text-[var(--w-accent)]"
            aria-label="Powered by Fures Tech"
          >
            <span>Powered by</span>
            <span className="font-semibold tracking-[0.08em] text-[var(--w-surface)]">Fures Tech</span>
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="w-eyebrow text-[var(--w-accent)]">{title}</p>
      <ul className="mt-6 space-y-3 text-sm text-[var(--w-surface)]/80">{children}</ul>
    </div>
  );
}

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="transition hover:text-[var(--w-accent)]">
      {children}
    </Link>
  );
}
