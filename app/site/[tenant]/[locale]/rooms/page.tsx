import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteRooms } from "@/server/website/service";
import { RoomCard } from "@/components/website/room-card";
import { BookingBar } from "@/components/website/booking-bar";
import { EmptyState, Section } from "@/components/website/ui";
import { defaultStay, MAX_ROOMS } from "@/lib/website/stay";
import { bookingHref, websiteHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.rooms);
  if (!ctx) return {};
  return websiteMetadata({ ctx, path: WEBSITE_ROUTES.rooms, title: ctx.dict.rooms.title, description: ctx.dict.rooms.subtitle });
}

export default async function WebsiteRoomsPage({ params }: { params: Promise<Params> }) {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.rooms);
  if (!ctx) notFound();
  const { config, online, today } = ctx.tenant;
  const rooms = await loadWebsiteRooms(config.hotelId, ctx.locale, config.defaultLocale);

  return (
    <>
      <Section pageTitle eyebrow={config.name} title={ctx.dict.rooms.title} subtitle={ctx.dict.rooms.subtitle} tone="surface">
        <BookingBar
          bookHref={ctx.nav.bookHref}
          dict={ctx.dict}
          locale={ctx.locale}
          hotelId={config.hotelId}
          today={today}
          initial={defaultStay(today)}
          limits={{ maxAdults: online.maxAdults, maxChildren: online.maxChildren, couplesOnly: online.couplesOnly, maxRooms: MAX_ROOMS }}
        />
      </Section>

      <Section>
        {rooms.length ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => (
              <RoomCard
                key={room.roomTypeId}
                room={room}
                href={websiteHref(ctx.routing, ctx.locale, WEBSITE_ROUTES.room(room.slug))}
                bookHref={bookingHref(ctx.routing, ctx.locale, { roomTypeId: room.roomTypeId })}
                dict={ctx.dict}
                locale={ctx.locale}
                defaultLocale={config.defaultLocale}
              />
            ))}
          </div>
        ) : (
          <EmptyState title={ctx.dict.rooms.empty} />
        )}
      </Section>
    </>
  );
}
