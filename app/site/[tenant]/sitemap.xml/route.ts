import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { loadWebsiteOffers, loadWebsitePages, loadWebsiteRooms, loadWebsiteTenant } from "@/server/website/service";
import { websiteUrl, WEBSITE_ROUTES, type WebsiteRouting } from "@/lib/website/urls";

// Per-tenant sitemap: every published page in every published language, with
// hreflang alternates so search engines index one site per hotel, not a mixture.
export async function GET(_request: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const resolved = await loadWebsiteTenant(tenant);
  if (!resolved || !resolved.config.published) return new NextResponse("Not found", { status: 404 });
  const { config } = resolved;

  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  const mode = headerList.get("x-website-mode") === "domain" ? "domain" : "path";
  const routing: WebsiteRouting = {
    basePath: headerList.get("x-website-base") ?? (mode === "domain" ? "" : `/hotel/${tenant}`),
    origin: host ? `${proto}://${host}` : null,
    canonicalOrigin: config.primaryDomain ? `https://${config.primaryDomain}` : null,
    mode,
  };

  const [rooms, offers, pages] = await Promise.all([
    loadWebsiteRooms(config.hotelId, config.defaultLocale, config.defaultLocale),
    loadWebsiteOffers(config.hotelId, config.defaultLocale, config.defaultLocale, resolved.today),
    loadWebsitePages(config.hotelId, config.defaultLocale, config.defaultLocale),
  ]);

  const paths = [
    WEBSITE_ROUTES.home,
    WEBSITE_ROUTES.rooms,
    ...rooms.map((room) => WEBSITE_ROUTES.room(room.slug)),
    ...(offers.length ? [WEBSITE_ROUTES.offers] : []),
    WEBSITE_ROUTES.hotel,
    WEBSITE_ROUTES.facilities,
    WEBSITE_ROUTES.gallery,
    WEBSITE_ROUTES.contact,
    ...pages.map((page) => WEBSITE_ROUTES.page(page.slug)),
  ];

  const entries = paths.flatMap((path) =>
    config.locales
      .map((locale) => {
        const url = websiteUrl(routing, locale, path);
        if (!url) return null;
        const alternates = config.locales
          .map((alternate) => {
            const href = websiteUrl(routing, alternate, path);
            return href ? `    <xhtml:link rel="alternate" hreflang="${alternate}" href="${escapeXml(href)}"/>` : null;
          })
          .filter(Boolean)
          .join("\n");
        return `  <url>\n    <loc>${escapeXml(url)}</loc>\n${alternates}\n    <changefreq>weekly</changefreq>\n  </url>`;
      })
      .filter((entry): entry is string => entry !== null),
  );

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>`;

  return new NextResponse(xml, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=600" },
  });
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
