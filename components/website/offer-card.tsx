// Offers, presented as curated stays rather than discounts.
//
// No strike-through prices, no percentage badges, no countdown: the brief asks
// for offers that read as chosen, not as cheap. What a guest needs is the same
// as for a room — a picture, what is included, what it costs, one way in.

import Link from "next/link";
import { Arrow, BookButton, revealDelay, SectionHeader, UrlImage, type SectionTone } from "@/components/website/ui";
import { seedFrom } from "@/components/website/artwork";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import { formatText } from "@/lib/website/i18n";

export type OfferCardModel = {
  id: string;
  slug: string;
  title: string;
  description: string;
  badge: string;
  imageUrl: string | null;
  minNights: number | null;
  bookHref: string;
};

export function OffersSection({
  eyebrow,
  headline,
  body,
  offers,
  dict,
  tone = "surface",
  allHref,
}: {
  eyebrow?: string;
  headline: string;
  body?: string;
  offers: OfferCardModel[];
  dict: WebsiteDictionary;
  tone?: SectionTone;
  allHref?: string;
}) {
  if (!offers.length) return null;
  return (
    <section className={`${tone === "surface" ? "bg-[var(--w-surface)]" : "bg-[var(--w-paper)]"} py-20 text-[var(--w-ink)] sm:py-28 lg:py-32`}>
      <div className="mx-auto w-full max-w-[1440px] px-6 sm:px-10">
        <SectionHeader eyebrow={eyebrow} title={headline} body={body} tone={tone} />
        <ul className="grid gap-x-8 gap-y-14 lg:grid-cols-3">
          {offers.slice(0, 3).map((offer, index) => (
            <li key={offer.id} data-reveal style={revealDelay(index)}>
              <article className="flex h-full flex-col">
                <Link href={offer.bookHref} className="w-zoom block">
                  <UrlImage
                    url={offer.imageUrl}
                    alt={offer.title}
                    ratio="4/5"
                    scene="water"
                    seed={seedFrom(offer.slug)}
                    fallbackLabel={offer.title}
                  />
                </Link>
                <div className="mt-6 flex flex-1 flex-col">
                  {offer.badge ? <p className="w-eyebrow text-[var(--w-accent)]">{offer.badge}</p> : null}
                  <h3 className="website-heading mt-3 text-xl">{offer.title}</h3>
                  {offer.minNights ? (
                    <p className="mt-2 text-[0.6875rem] uppercase tracking-[0.16em] text-[var(--w-faint)]">
                      {formatText(dict.offers.minNights, { count: offer.minNights })}
                    </p>
                  ) : null}
                  {offer.description ? (
                    <p className="mt-4 text-sm leading-relaxed text-[var(--w-muted)]">{offer.description}</p>
                  ) : null}
                  <p className="mt-6 border-t border-[var(--w-hairline)] pt-5">
                    <Link
                      href={offer.bookHref}
                      className="inline-flex items-center gap-2 text-[0.6875rem] uppercase tracking-[0.18em]"
                    >
                      {dict.offers.book}
                      <Arrow />
                    </Link>
                  </p>
                </div>
              </article>
            </li>
          ))}
        </ul>
        {allHref && offers.length > 3 ? (
          <div data-reveal className="mt-16">
            <BookButton href={allHref} label={dict.home.allOffers} variant="outline" />
          </div>
        ) : null}
      </div>
    </section>
  );
}
