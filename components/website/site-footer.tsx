// Website footer: contact, policies and legal data — all from the tenant's
// website configuration, never hardcoded.

import Link from "next/link";
import type { TenantWebsiteConfig } from "@/lib/website/config";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import { formatText } from "@/lib/website/i18n";
import type { WebsiteNav } from "@/lib/website/nav";

export function SiteFooter({
  config,
  nav,
  dict,
}: {
  config: TenantWebsiteConfig;
  nav: WebsiteNav;
  dict: WebsiteDictionary;
}) {
  const social = Object.entries(config.contact.social).filter(([, href]) => Boolean(href)) as [string, string][];
  const address = [config.contact.addressLine, [config.contact.postalCode, config.contact.city].filter(Boolean).join(" "), config.contact.country]
    .filter(Boolean)
    .join(", ");

  return (
    <footer className="bg-[var(--w-primary)] px-5 py-14 text-white sm:px-8">
      <div className="mx-auto grid w-full max-w-6xl gap-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="website-heading text-xl">{config.name}</p>
          {address ? <p className="mt-3 text-sm leading-relaxed text-white/75">{address}</p> : null}
          {config.policies.checkInTime || config.policies.checkOutTime ? (
            <p className="mt-3 text-sm text-white/75">
              {config.policies.checkInTime ? formatText(dict.contact.checkInFrom, { time: config.policies.checkInTime }) : ""}
              {config.policies.checkInTime && config.policies.checkOutTime ? " · " : ""}
              {config.policies.checkOutTime ? formatText(dict.contact.checkOutUntil, { time: config.policies.checkOutTime }) : ""}
            </p>
          ) : null}
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--w-accent)]">{dict.common.phone}</p>
          <ul className="mt-3 space-y-2 text-sm text-white/85">
            {config.contact.phone ? (
              <li>
                <a href={`tel:${config.contact.phone.replace(/[^+\d]/g, "")}`}>{config.contact.phone}</a>
              </li>
            ) : null}
            {config.contact.email ? (
              <li>
                <a href={`mailto:${config.contact.email}`}>{config.contact.email}</a>
              </li>
            ) : null}
            {config.contact.whatsapp ? (
              <li>
                <a href={`https://wa.me/${config.contact.whatsapp.replace(/\D/g, "")}`} rel="noopener noreferrer" target="_blank">
                  {dict.contact.whatsapp}
                </a>
              </li>
            ) : null}
          </ul>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--w-accent)]">{dict.nav.menu}</p>
          <ul className="mt-3 space-y-2 text-sm text-white/85">
            {nav.items.map((item) => (
              <li key={item.key}>
                <Link href={item.href}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-4">
          <Link
            href={nav.bookHref}
            className="inline-flex h-12 items-center justify-center rounded-full bg-[var(--w-accent)] px-6 text-sm font-semibold uppercase tracking-[0.12em] text-[#1b1b1b]"
          >
            {dict.footer.directBooking}
          </Link>
          {social.length ? (
            <ul className="flex flex-wrap gap-3 text-sm text-white/85">
              {social.map(([key, href]) => (
                <li key={key}>
                  <a href={href} rel="noopener noreferrer" target="_blank" className="capitalize underline-offset-4 hover:underline">
                    {key}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      <div className="mx-auto mt-10 flex w-full max-w-6xl flex-col gap-2 border-t border-white/15 pt-6 text-xs text-white/60 sm:flex-row sm:items-center sm:justify-between">
        <p>
          © {new Date().getFullYear()} {config.legalName ?? config.name}. {dict.footer.rights}
        </p>
        {config.policies.taxId ? (
          <p>
            {dict.footer.taxId}: {config.policies.taxId}
          </p>
        ) : null}
      </div>
    </footer>
  );
}
