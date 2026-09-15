import { redirect } from "next/navigation";
import { loadWebsiteTenant } from "@/server/website/service";
import { WEBSITE_DEFAULT_LOCALE } from "@/lib/website/locale";

// Legacy booking link (/book/<slug>) — kept alive because hotels have published
// it. There is only ONE booking engine now: this forwards to the tenant's
// website booking engine, carrying the requested stay so nothing is re-asked.
export const dynamic = "force-dynamic";

type Params = { slug: string };
type Query = Record<string, string | string[] | undefined>;

export default async function LegacyBookingRedirect({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Query>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const tenant = await loadWebsiteTenant(slug);
  const locale = tenant?.config.defaultLocale ?? WEBSITE_DEFAULT_LOCALE;

  const forwarded = new URLSearchParams();
  for (const key of ["check_in", "check_out", "adults", "children", "rooms"]) {
    const value = query[key];
    const single = Array.isArray(value) ? value[0] : value;
    if (single) forwarded.set(key, single);
  }
  const search = forwarded.toString();
  redirect(`/hotel/${encodeURIComponent(slug)}/${locale}/book${search ? `?${search}` : ""}`);
}
