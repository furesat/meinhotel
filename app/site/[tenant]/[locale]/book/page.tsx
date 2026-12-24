import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { websiteMetadata, websitePageContext } from "@/server/website/page-context";
import { loadWebsiteGallery, loadWebsiteRooms } from "@/server/website/service";
import { BookingWizard } from "@/components/website/booking-wizard";
import { confirmWebsiteBooking, quoteWebsiteBooking, searchWebsiteRooms } from "@/server/actions/website-booking";
import { EmptyState } from "@/components/website/ui";
import { configText } from "@/lib/website/config";
import { defaultStay, MAX_ROOMS, parseStayQuery, type StayQuery } from "@/lib/website/stay";
import { websiteHref, WEBSITE_ROUTES } from "@/lib/website/urls";

type Params = { tenant: string; locale: string };
type Query = StayQuery & { room_type?: string; rate_plan?: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { tenant, locale } = await params;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.book);
  if (!ctx) return {};
  return websiteMetadata({
    ctx,
    path: WEBSITE_ROUTES.book,
    title: ctx.dict.booking.title,
    description: ctx.dict.booking.subtitle,
    // The booking funnel itself is not an index target; the content pages are.
    robots: { index: false, follow: true },
  });
}

export default async function WebsiteBookPage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Query>;
}) {
  const { tenant, locale } = await params;
  const query = await searchParams;
  const ctx = await websitePageContext(tenant, locale, WEBSITE_ROUTES.book);
  if (!ctx) notFound();
  const { config, online, today } = ctx.tenant;

  if (!online.enabled) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-20 sm:px-8">
        <EmptyState
          title={ctx.dict.errors.unavailable}
          hint={[config.contact.phone, config.contact.email].filter(Boolean).join(" · ") || undefined}
        />
      </div>
    );
  }

  const { stay } = parseStayQuery(query, { today });
  const roomTypeId = typeof query.room_type === "string" ? query.room_type : null;
  const ratePlanId = typeof query.rate_plan === "string" ? query.rate_plan : null;
  const [rooms, gallery] = await Promise.all([
    loadWebsiteRooms(config.hotelId, ctx.locale, config.defaultLocale),
    loadWebsiteGallery(config.hotelId),
  ]);

  return (
    <BookingWizard
      searchAction={searchWebsiteRooms}
      quoteAction={quoteWebsiteBooking}
      confirmAction={confirmWebsiteBooking}
      tenantKey={ctx.tenantKey}
      locale={ctx.locale}
      hotelId={config.hotelId}
      dict={ctx.dict}
      today={today}
      currency={config.currency}
      brandName={config.name}
      heroImageUrl={config.brand.heroImages[0]?.url ?? gallery[0]?.url ?? null}
      roomPreviews={rooms.map((room) => ({
        roomTypeId: room.roomTypeId,
        name: room.name,
        sizeSqm: room.sizeSqm,
        viewLabel: room.viewLabel,
        images: room.images.slice(0, 6).map((image) => image.url),
      }))}
      initialStay={stay}
      legalHref={ctx.nav.legalHref}
      fallbackStay={defaultStay(today)}
      limits={{
        maxAdults: online.maxAdults,
        maxChildren: online.maxChildren,
        couplesOnly: online.couplesOnly,
        maxRooms: MAX_ROOMS,
      }}
      confirmationBase={websiteHref(ctx.routing, ctx.locale, "/booking")}
      preselect={{ roomTypeId, ratePlanId }}
      askAddress={config.policies.askAddress}
      cancellationPolicy={configText(config.policies.cancellation, ctx.locale, config) || null}
    />
  );
}
