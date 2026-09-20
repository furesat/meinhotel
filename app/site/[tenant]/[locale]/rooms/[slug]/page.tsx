import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteRooms } from "@/server/website/service";
import { BookingBar } from "@/components/website/booking-bar";
import { RoomCard } from "@/components/website/room-card";
import { RoomViewTracker } from "@/components/website/room-view-tracker";
import { BookButton, JsonLd, Section, SiteImage } from "@/components/website/ui";
import { findRoomBySlug } from "@/lib/website/rooms";
import { buildBreadcrumbJsonLd, buildRoomJsonLd } from "@/lib/website/seo";
import { formatText } from "@/lib/website/i18n";
import { defaultStay, MAX_ROOMS } from "@/lib/website/stay";
import { bookingHref, websiteHref, websiteUrl, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string; slug: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale, slug } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.room(slug));
  if (!ctx) return {};
  const rooms = await loadWebsiteRooms(ctx.tenant.config.hotelId, ctx.locale, ctx.tenant.config.defaultLocale);
  const room = findRoomBySlug(rooms, slug);
  if (!room) return {};
  return websiteMetadata({
    ctx,
    path: WEBSITE_ROUTES.room(room.slug),
    title: room.seoTitle || room.name,
    description: room.seoDescription || room.description,
    images: room.images.slice(0, 1).map((image) => image.url),
  });
}

export default async function WebsiteRoomDetailPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale, slug } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.room(slug));
  if (!ctx) notFound();
  const { config, online, today } = ctx.tenant;
  const rooms = await loadWebsiteRooms(config.hotelId, ctx.locale, config.defaultLocale);
  const room = findRoomBySlug(rooms, slug);
  if (!room) notFound();

  const url = websiteUrl(ctx.routing, ctx.locale, WEBSITE_ROUTES.room(room.slug));
  const others = rooms.filter((candidate) => candidate.roomTypeId !== room.roomTypeId).slice(0, 3);
  const roomBookHref = bookingHref(ctx.routing, ctx.locale, { roomTypeId: room.roomTypeId });

  return (
    <>
      <RoomViewTracker hotelId={config.hotelId} locale={ctx.locale} roomTypeId={room.roomTypeId} roomName={room.name} />
      <JsonLd data={buildRoomJsonLd({ room, config, url })} />
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: config.name, url: websiteUrl(ctx.routing, ctx.locale, WEBSITE_ROUTES.home) },
          { name: ctx.dict.rooms.title, url: websiteUrl(ctx.routing, ctx.locale, WEBSITE_ROUTES.rooms) },
          { name: room.name, url },
        ])}
      />

      <Section tone="surface" className="pb-8">
        <nav className="mb-6 text-sm text-slate-500">
          <Link href={websiteHref(ctx.routing, ctx.locale, WEBSITE_ROUTES.rooms)} className="underline-offset-4 hover:underline">
            {ctx.dict.rooms.title}
          </Link>
          <span className="px-2">/</span>
          <span className="text-slate-700">{room.name}</span>
        </nav>

        <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-start">
          <div className="grid gap-3">
            <SiteImage
              image={room.images[0] ?? null}
              locale={ctx.locale}
              defaultLocale={config.defaultLocale}
              className="rounded-2xl"
              ratio="16/10"
              priority
              fallbackLabel={room.name}
              seed={room.slug.length}
            />
            {room.images.length > 1 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {room.images.slice(1, 6).map((image, index) => (
                  <SiteImage
                    key={`${image.url}-${index}`}
                    image={image}
                    locale={ctx.locale}
                    defaultLocale={config.defaultLocale}
                    className="rounded-xl"
                    ratio="4/3"
                    fallbackLabel={room.name}
                    seed={index + 1}
                  />
                ))}
              </div>
            ) : null}
          </div>

          <div>
            <h1 className="website-heading text-3xl sm:text-4xl">{room.name}</h1>
            <p className="mt-3 text-sm uppercase tracking-[0.14em] text-slate-500">
              {formatText(ctx.dict.rooms.upToGuests, { count: room.maxTotal })}
              {room.sizeSqm ? ` · ${room.sizeSqm} m²` : ""}
              {room.bedSetup ? ` · ${room.bedSetup}` : ""}
              {room.viewLabel ? ` · ${room.viewLabel}` : ""}
            </p>
            {room.description ? (
              <div className="website-prose mt-5 text-base leading-relaxed text-slate-600">
                {room.description.split(/\n{2,}/).map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            ) : null}

            {room.highlights.length ? (
              <ul className="mt-6 grid gap-2 text-sm text-slate-700">
                {room.highlights.map((highlight) => (
                  <li key={highlight} className="flex items-start gap-2">
                    <span aria-hidden className="mt-1 text-[var(--w-accent)]">◆</span>
                    {highlight}
                  </li>
                ))}
              </ul>
            ) : null}

            {room.amenities.length ? (
              <div className="mt-6">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">{ctx.dict.rooms.amenities}</p>
                <ul className="mt-3 flex flex-wrap gap-2 text-sm text-slate-600">
                  {room.amenities.map((amenity) => (
                    <li key={amenity} className="rounded-full bg-white px-3 py-1.5 shadow-sm">
                      {amenity}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {room.allowsExtraBed ? <p className="mt-4 text-sm text-slate-500">{ctx.dict.rooms.extraBed}</p> : null}

            <div className="mt-8">
              <BookButton href={roomBookHref} label={ctx.dict.rooms.bookThisRoom} variant="accent" />
            </div>
          </div>
        </div>
      </Section>

      <Section title={ctx.dict.bookingBar.title}>
        <BookingBar
          bookHref={roomBookHref}
          dict={ctx.dict}
          locale={ctx.locale}
          hotelId={config.hotelId}
          today={today}
          initial={defaultStay(today)}
          limits={{ maxAdults: online.maxAdults, maxChildren: online.maxChildren, couplesOnly: online.couplesOnly, maxRooms: MAX_ROOMS }}
        />
      </Section>

      {others.length ? (
        <Section title={ctx.dict.rooms.otherRooms} tone="surface">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {others.map((other) => (
              <RoomCard
                key={other.roomTypeId}
                room={other}
                href={websiteHref(ctx.routing, ctx.locale, WEBSITE_ROUTES.room(other.slug))}
                bookHref={bookingHref(ctx.routing, ctx.locale, { roomTypeId: other.roomTypeId })}
                dict={ctx.dict}
                locale={ctx.locale}
                defaultLocale={config.defaultLocale}
              />
            ))}
          </div>
        </Section>
      ) : null}
    </>
  );
}
