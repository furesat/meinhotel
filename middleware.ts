import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import {
  DEFAULT_APP_HOSTS,
  internalWebsitePath,
  normalizeHostname,
  parseHostList,
  resolveTenantRoute,
  type HostRoutingConfig,
} from "@/lib/website/hostname";
import { isWebsiteLocale } from "@/lib/website/locale";
import { canonicalizePath } from "@/lib/website/routes";

// Multi-tenant routing for the public hotel websites.
//
//   www.hotel-a.com/rooms             → tenant by custom domain
//   hotel-a.fures.tech/rooms          → tenant by platform subdomain
//   app.fures.tech/hotel/hotel-a/rooms → tenant by slug (same domain / preview)
//
// All three are rewritten to the SAME internal route (/site/<key>/<locale>/…),
// so there is one website implementation for every tenant. The tenant is
// resolved from the request, never from anything the visitor can send in a body.
// The database is deliberately not touched here (middleware runs on every
// request): the resolved key is handed to the page, which does the lookup.
const ROUTING: HostRoutingConfig = {
  rootDomains: parseHostList(process.env.NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN ?? "fures.tech"),
  appHosts: [
    ...DEFAULT_APP_HOSTS,
    "app.fures.tech",
    ...parseHostList(process.env.NEXT_PUBLIC_APP_HOST),
    ...parseHostList(process.env.NEXT_PUBLIC_SITE_URL?.replace(/^https?:\/\//, "")),
  ],
  // Deploy previews and branch deploys serve the PMS itself; tenant websites
  // are reachable there through the /hotel/<slug> path form.
  appSuffixes: [".netlify.app", ".vercel.app"],
};

function websiteRewrite(request: NextRequest, target: Extract<ReturnType<typeof resolveTenantRoute>, { kind: "website" }>) {
  const [firstSegment] = target.pathname.split("/").filter(Boolean);

  // The guest's URL is written in their language (/de/zimmer-suiten); the app
  // router folders are not. Translate the segment back before rewriting, and
  // keep the canonical form in the header so page logic never has to know how a
  // route is spelled in fourteen places.
  const canonicalPath = isWebsiteLocale(firstSegment)
    ? canonicalizePath(target.pathname.slice(firstSegment.length + 1) || "/", firstSegment)
    : target.pathname;

  const internalPath =
    firstSegment === "sitemap.xml" || firstSegment === "robots.txt"
      ? internalWebsitePath(target.tenantKey, `/${firstSegment}`)
      : isWebsiteLocale(firstSegment)
        ? internalWebsitePath(target.tenantKey, `/${firstSegment}${canonicalPath === "/" ? "" : canonicalPath}`)
        : // No locale in the URL: one redirect decides it from the tenant's
          // published languages and the visitor's Accept-Language.
          internalWebsitePath(target.tenantKey, `/locale-redirect${target.pathname === "/" ? "" : target.pathname}`);

  const url = request.nextUrl.clone();
  url.pathname = internalPath;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-website-tenant", target.tenantKey);
  requestHeaders.set("x-website-base", target.basePath);
  requestHeaders.set("x-website-mode", target.mode);
  requestHeaders.set("x-website-path", canonicalPath);

  return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const hostname = normalizeHostname(request.headers.get("x-forwarded-host") ?? request.headers.get("host"));

  // Public tenant websites resolve before anything else and never touch auth.
  const target = resolveTenantRoute({ hostname, pathname }, ROUTING);
  if (target.kind === "website") return websiteRewrite(request, target);

  // Public entry page for the isolated demo hotel's normal Supabase sign-in.
  // Only this form is public; the resulting PMS session still uses the same
  // protected routes, tenant membership checks and RLS as every other hotel.
  if (pathname === "/demo") return NextResponse.next();
  // Legal pages must be reachable without signing in.
  if (pathname === "/impressum" || pathname === "/datenschutz") return NextResponse.next();
  // Search engines never sign in.
  if (pathname === "/robots.txt" || pathname === "/sitemap.xml") return NextResponse.next();

  const { supabaseResponse, user } = await updateSession(request);

  const isLogin = pathname.startsWith("/login") || pathname === "/register";
  // Links from account e-mails: confirm an address, reset a password, accept an invitation.
  const isAuthCallback = pathname.startsWith("/auth/confirm") || pathname === "/auth/open";
  // Guest-facing surfaces are public by design: the rewritten website routes,
  // the legacy booking link and the Google ARI feed.
  const isPublic =
    pathname.startsWith("/site") ||
    pathname.startsWith("/book") ||
    pathname.startsWith("/api/google/ari") ||
    // Ferienwohnungen: secret per-apartment calendar links for Airbnb / Booking.com.
    pathname.startsWith("/api/ical/") ||
    // Ferienwohnungen self check-in: secret per-reservation guest link.
    pathname.startsWith("/checkin/") ||
    // Ferienwohnungen owner portal: secret per-Objekt link, no guest data.
    pathname.startsWith("/owner/") ||
    // Scheduled jobs authenticate with their own bearer token.
    pathname.startsWith("/api/cron/");

  if (isPublic) return supabaseResponse;

  if (!user && !isLogin && !isAuthCallback) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(url);
  }

  if (user && isLogin) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
