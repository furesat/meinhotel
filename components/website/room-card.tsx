// How a room is presented on a marketing page.
//
// A room card answers three questions in this order: what does it look like,
// who fits in it, what does it cost. No box, no border, no shadow — the
// photograph is the frame, and the type does the rest.

import Link from "next/link";
import { Arrow, BookButton, revealDelay, SectionHeader, SiteImage, type SectionTone } from "@/components/website/ui";
import { seedFrom } from "@/components/website/artwork";
import type { WebsiteRoom } from "@/lib/website/rooms";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import { formatText } from "@/lib/website/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { websiteIntlTag, type WebsiteLocale } from "@/lib/website/locale";

export type RoomPrice = { cents: number; currency: string };

/** "45 m² · bis zu 3 Gäste · Kingsize" — the facts, in one quiet line. */
function roomFacts(room: WebsiteRoom, dict: WebsiteDictionary): string {
  return [
    room.sizeSqm ? `${room.sizeSqm} m²` : null,
    formatText(dict.rooms.upToGuests, { count: room.maxTotal }),
    room.bedSetup,
    room.viewLabel,
  ]
    .filter(Boolean)
    .join(" · ");
}

function fromPriceLabel(price: RoomPrice | undefined, dict: WebsiteDictionary, locale: WebsiteLocale): string | null {
  if (!price) return null;
  return `${dict.common.from} ${formatMoneyCents(price.cents, price.currency, websiteIntlTag(locale))} ${dict.common.perNight}`;
}

export function RoomCard({
  room,
  href,
  bookHref,
  dict,
  locale,
  defaultLocale,
  price,
  featured = false,
  priority = false,
}: {
  room: WebsiteRoom;
  href: string;
  bookHref: string;
  dict: WebsiteDictionary;
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
  price?: RoomPrice;
  /** The one room that opens the section: bigger frame, longer description. */
  featured?: boolean;
  priority?: boolean;
}) {
  const facts = roomFacts(room, dict);
  const from = fromPriceLabel(price, dict, locale);

  return (
    <article className="group flex h-full flex-col">
      <Link href={href} className="w-zoom block">
        <SiteImage
          image={room.images[0] ?? null}
          locale={locale}
          defaultLocale={defaultLocale}
          fallbackLabel={room.name}
          ratio={featured ? "3/2" : "4/5"}
          scene="interior"
          seed={seedFrom(room.slug)}
          priority={priority}
          sizes={featured ? "(max-width: 1024px) 100vw, 55vw" : "(max-width: 640px) 100vw, 30vw"}
        />
      </Link>

      <div className={`flex flex-1 flex-col ${featured ? "mt-8" : "mt-6"}`}>
        <h3 className={`website-heading ${featured ? "w-h2" : "text-xl"}`}>
          <Link href={href} className="transition-opacity hover:opacity-70">
            {room.name}
          </Link>
        </h3>

        {facts ? <p className="mt-3 text-[0.6875rem] uppercase tracking-[0.16em] text-[var(--w-faint)]">{facts}</p> : null}

        {room.description ? (
          <p className={`mt-4 text-sm leading-relaxed text-[var(--w-muted)] ${featured ? "max-w-xl" : "line-clamp-3"}`}>
            {room.description}
          </p>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--w-hairline)] pt-5">
          {from ? <p className="text-sm">{from}</p> : <span />}
          <div className="flex items-center gap-6">
            <Link href={href} className="inline-flex items-center gap-2 text-[0.6875rem] uppercase tracking-[0.18em]">
              {dict.common.viewDetails}
              <Arrow />
            </Link>
            {featured ? <BookButton href={bookHref} label={dict.common.bookNow} variant="solid" /> : null}
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * The rooms chapter: one room carries the section, the rest follow in a row.
 * On a phone the row becomes a swipeable rail — a stack of full-width images
 * would push everything else off the first screen.
 */
export function RoomsEditorial({
  eyebrow,
  headline,
  body,
  rooms,
  hrefFor,
  bookHrefFor,
  prices = {},
  dict,
  locale,
  defaultLocale,
  tone = "paper",
  allHref,
  priority = false,
}: {
  eyebrow?: string;
  headline: string;
  body?: string;
  rooms: WebsiteRoom[];
  hrefFor: (room: WebsiteRoom) => string;
  bookHrefFor: (room: WebsiteRoom) => string;
  prices?: Record<string, RoomPrice>;
  dict: WebsiteDictionary;
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
  tone?: SectionTone;
  allHref?: string;
  priority?: boolean;
}) {
  if (!rooms.length) return null;
  const [featured, ...rest] = rooms;

  return (
    <section className={`${tone === "surface" ? "bg-[var(--w-surface)]" : "bg-[var(--w-paper)]"} py-20 text-[var(--w-ink)] sm:py-28 lg:py-32`}>
      <div className="mx-auto w-full max-w-[1440px] px-6 sm:px-10">
        <SectionHeader eyebrow={eyebrow} title={headline} body={body} tone={tone} />

        <div data-reveal>
          <RoomCard
            room={featured}
            href={hrefFor(featured)}
            bookHref={bookHrefFor(featured)}
            dict={dict}
            locale={locale}
            defaultLocale={defaultLocale}
            price={prices[featured.roomTypeId]}
            featured
            priority={priority}
          />
        </div>

        {rest.length ? (
          <ul className="w-rail mt-20 flex snap-x gap-6 overflow-x-auto pb-2 sm:grid sm:grid-cols-2 sm:gap-8 sm:overflow-visible lg:grid-cols-3">
            {rest.map((room, index) => (
              <li
                key={room.roomTypeId}
                data-reveal
                style={revealDelay(index)}
                className="w-[78vw] shrink-0 sm:w-auto sm:shrink"
              >
                <RoomCard
                  room={room}
                  href={hrefFor(room)}
                  bookHref={bookHrefFor(room)}
                  dict={dict}
                  locale={locale}
                  defaultLocale={defaultLocale}
                  price={prices[room.roomTypeId]}
                />
              </li>
            ))}
          </ul>
        ) : null}

        {allHref ? (
          <div data-reveal className="mt-16">
            <BookButton href={allHref} label={dict.home.allRooms} variant="outline" />
          </div>
        ) : null}
      </div>
    </section>
  );
}
