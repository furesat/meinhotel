// Host → tenant routing rules for the website platform. PURE functions, used by
// the edge middleware (which must not touch the database) and unit-tested, so
// the rule "a visitor never sees another tenant's data" is decided by one
// reviewed piece of logic instead of ad-hoc string handling in a request path.
//
// Three ways a tenant is addressed, in the order they are checked:
//   1. custom domain      → www.hotel-a.com
//   2. platform subdomain → hotel-a.fures.tech
//   3. path slug (dev / same-domain) → app.fures.tech/hotel/hotel-a
//
// The PMS itself keeps owning the app hosts; a request there is only a website
// request when it uses the /hotel/<slug> path form.

/** Hosts the PMS application answers on (never resolved as a tenant website). */
export const DEFAULT_APP_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0", "app.fures.tech"] as const;

/**
 * Subdomain labels that belong to the PLATFORM and can therefore never be a
 * tenant slug — `app.fures.tech` is the PMS, not a hotel called "app". This is
 * enforced in code rather than through configuration, so a missing env var can
 * never route the PMS host into the website renderer.
 */
export const RESERVED_SUBDOMAIN_LABELS = [
  "app",
  "www",
  "api",
  "admin",
  "dashboard",
  "pms",
  "static",
  "assets",
  "cdn",
  "mail",
  "smtp",
  "ftp",
  "ns1",
  "ns2",
] as const;

export type HostRoutingConfig = {
  /** Domains whose first label is a tenant slug, e.g. "meinhotel.app". */
  rootDomains: string[];
  /** Exact hostnames that serve the PMS (never a tenant website). */
  appHosts: string[];
  /**
   * Domain suffixes that always belong to the PMS deployment itself, e.g.
   * ".netlify.app" deploy previews. Tenant websites are reachable there through
   * the /hotel/<slug> path form.
   */
  appSuffixes?: string[];
};

/** Lowercase, drop the port and any trailing dot. Returns null when unusable. */
export function normalizeHostname(host: string | null | undefined): string | null {
  if (!host) return null;
  const withoutPort = host.trim().toLowerCase().split(",")[0].trim().replace(/:\d+$/, "");
  const cleaned = withoutPort.replace(/\.$/, "");
  if (!cleaned || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(cleaned)) return null;
  return cleaned;
}

/** Hostname variants a domain row may be stored as (with and without "www."). */
export function hostnameVariants(hostname: string): string[] {
  const variants = new Set<string>([hostname]);
  if (hostname.startsWith("www.")) variants.add(hostname.slice(4));
  else variants.add(`www.${hostname}`);
  return [...variants];
}

/** Parse a comma-separated env list into normalized hostnames. */
export function parseHostList(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => normalizeHostname(entry))
    .filter((entry): entry is string => Boolean(entry));
}

export function isAppHost(hostname: string, config: HostRoutingConfig): boolean {
  if (config.appHosts.includes(hostname)) return true;
  if ((config.appSuffixes ?? []).some((suffix) => hostname === suffix || hostname.endsWith(suffix))) return true;
  // The bare root domain is the platform itself, not a tenant.
  if (config.rootDomains.includes(hostname)) return true;
  // A reserved label under a root domain (app./www./api.…) is the platform too.
  return config.rootDomains.some((root) =>
    RESERVED_SUBDOMAIN_LABELS.some((label) => hostname === `${label}.${root}`),
  );
}

/**
 * The tenant slug encoded in a platform subdomain, or null when the hostname is
 * not a single-label subdomain of a configured root domain.
 */
export function subdomainSlug(hostname: string, config: HostRoutingConfig): string | null {
  for (const root of config.rootDomains) {
    if (!hostname.endsWith(`.${root}`)) continue;
    const label = hostname.slice(0, -(root.length + 1));
    if (!label || label.includes(".")) continue; // only one level deep
    if ((RESERVED_SUBDOMAIN_LABELS as readonly string[]).includes(label)) continue; // platform host
    if (/^[a-z0-9][a-z0-9-]{0,62}$/.test(label)) return label;
  }
  return null;
}

export type TenantRouteTarget =
  | { kind: "app" }
  | { kind: "website"; tenantKey: string; mode: "domain" | "path"; basePath: string; pathname: string };

/** A path slug is URL-safe and never a UUID-looking hostname. */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Decide what a request is: the PMS app, or a tenant website (and which tenant).
 * `pathname` is the incoming path; the returned `pathname` is the remainder that
 * the website routes should render, and `basePath` is the prefix every link on
 * that website must carry.
 */
export function resolveTenantRoute(
  { hostname, pathname }: { hostname: string | null; pathname: string },
  config: HostRoutingConfig,
): TenantRouteTarget {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;

  // 1) Explicit path form works everywhere (development, previews, same-domain).
  const pathMatch = path.match(/^\/hotel\/([^/]+)(\/.*)?$/);
  if (pathMatch) {
    const slug = decodeURIComponent(pathMatch[1]).toLowerCase();
    if (SLUG_RE.test(slug)) {
      return {
        kind: "website",
        tenantKey: slug,
        mode: "path",
        basePath: `/hotel/${slug}`,
        pathname: pathMatch[2] && pathMatch[2] !== "/" ? pathMatch[2] : "/",
      };
    }
    return { kind: "app" };
  }

  if (!hostname || isAppHost(hostname, config)) return { kind: "app" };

  // 2) Platform subdomain or custom domain — the whole host belongs to a tenant.
  const slug = subdomainSlug(hostname, config);
  return {
    kind: "website",
    tenantKey: slug ?? hostname,
    mode: "domain",
    basePath: "",
    pathname: path,
  };
}

/** The internal route a website request is rewritten to. */
export function internalWebsitePath(tenantKey: string, pathname: string): string {
  const suffix = pathname === "/" ? "" : pathname;
  return `/site/${encodeURIComponent(tenantKey)}${suffix}`;
}
