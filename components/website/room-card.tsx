import Link from "next/link";
import { SiteImage } from "@/components/website/ui";
import type { WebsiteRoom } from "@/lib/website/rooms";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import { formatText } from "@/lib/website/i18n";
import type { WebsiteLocale } from "@/lib/website/locale";

export function RoomCard({
  room,
  href,
  bookHref,
  dict,
  locale,
  defaultLocale,
}: {
  room: WebsiteRoom;
  href: string;
  bookHref: string;
  dict: WebsiteDictionary;
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
}) {
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <Link href={href} className="block">
        <SiteImage
          image={room.images[0] ?? null}
          locale={locale}
          defaultLocale={defaultLocale}
          fallbackLabel={room.name}
          ratio="4/3"
          seed={room.slug.length}
        />
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <h3 className="website-heading text-xl">
            <Link href={href} className="transition hover:text-[var(--w-primary)]">
              {room.name}
            </Link>
          </h3>
          <p className="mt-1 text-xs uppercase tracking-[0.14em] text-slate-500">
            {formatText(dict.rooms.upToGuests, { count: room.maxTotal })}
            {room.sizeSqm ? ` · ${room.sizeSqm} m²` : ""}
            {room.bedSetup ? ` · ${room.bedSetup}` : ""}
          </p>
        </div>
        {room.description ? <p className="line-clamp-3 text-sm leading-relaxed text-slate-600">{room.description}</p> : null}
        {room.amenities.length ? (
          <ul className="flex flex-wrap gap-2 text-xs text-slate-600">
            {room.amenities.slice(0, 4).map((amenity) => (
              <li key={amenity} className="rounded-full bg-slate-100 px-2.5 py-1">
                {amenity}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
          <Link
            href={bookHref}
            className="inline-flex h-11 items-center justify-center rounded-full bg-[var(--w-primary)] px-5 text-xs font-semibold uppercase tracking-[0.12em] text-white transition hover:opacity-90"
          >
            {dict.common.bookNow}
          </Link>
          <Link href={href} className="text-sm font-medium text-[var(--w-primary)] underline-offset-4 hover:underline">
            {dict.common.viewDetails}
          </Link>
        </div>
      </div>
    </article>
  );
}
