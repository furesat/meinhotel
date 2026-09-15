import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { loadWebsiteTenant } from "@/server/website/service";

// Per-tenant robots.txt. The booking funnel and confirmation pages are excluded
// from indexing; an unpublished or non-indexable website is excluded entirely.
export async function GET(_request: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const resolved = await loadWebsiteTenant(tenant);
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const proto = headerList.get("x-forwarded-proto") ?? "https";
  const basePath = headerList.get("x-website-base") ?? `/hotel/${tenant}`;

  if (!resolved || !resolved.config.published || !resolved.config.seo.indexable) {
    return new NextResponse("User-agent: *\nDisallow: /\n", {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const sitemap = host ? `${proto}://${host}${basePath}/sitemap.xml` : null;
  const body = [
    "User-agent: *",
    "Allow: /",
    `Disallow: ${basePath}/*/book`,
    `Disallow: ${basePath}/*/booking/`,
    ...(sitemap ? ["", `Sitemap: ${sitemap}`] : []),
    "",
  ].join("\n");

  return new NextResponse(body, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=600" },
  });
}
