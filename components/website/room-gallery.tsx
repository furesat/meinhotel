/* eslint-disable @next/next/no-img-element */
"use client";

import { useRef, useState } from "react";
import type { WebsiteImage } from "@/lib/website/config";
import type { WebsiteLocale } from "@/lib/website/locale";
import { pickLocalized } from "@/lib/website/locale";
import { SiteImage } from "@/components/website/ui";

type Props = {
  images: WebsiteImage[];
  name: string;
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
};

/** Touch-first room photography: one large swipeable image plus a clickable filmstrip.
 * Desktop keeps a calm editorial hero and selectable thumbnails for every photo. */
export function RoomGallery({ images, name, locale, defaultLocale }: Props) {
  const [active, setActive] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const photos = images.filter((image, index, all) => Boolean(image.url) && all.findIndex((candidate) => candidate.url === image.url) === index);
  const slideTo = (index: number) => {
    const next = Math.min(Math.max(index, 0), photos.length - 1);
    const holder = track.current;
    if (holder && holder.clientWidth > 0) {
      const slide = holder.children[next] as HTMLElement | undefined;
      holder.scrollTo({ left: slide?.offsetLeft ?? next * holder.clientWidth, behavior: "smooth" });
    }
    setActive(next);
  };

  if (!photos.length) {
    return <SiteImage image={null} locale={locale} defaultLocale={defaultLocale} ratio="16/10" fallbackLabel={name} />;
  }
  const onTrackScroll = () => {
    const holder = track.current;
    if (!holder) return;
    const position = holder.scrollLeft;
    const next = Array.from(holder.children).reduce(
      (best, child, index) =>
        Math.abs((child as HTMLElement).offsetLeft - position) <
        Math.abs((holder.children[best] as HTMLElement).offsetLeft - position) ? index : best,
      0,
    );
    setActive(next);
  };

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden">
      <div className="w-full min-w-0 sm:hidden">
        <div className="relative w-full min-w-0 max-w-full overflow-hidden">
          <div ref={track} onScroll={onTrackScroll}
            aria-label={name}
            className="relative flex w-full min-w-0 max-w-full snap-x snap-mandatory gap-3 overflow-x-auto overflow-y-hidden scroll-smooth rounded-2xl overscroll-x-contain [scrollbar-width:none] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden"
          >
            {photos.map((image, index) => (
              <div key={image.url + index} className="w-full min-w-0 max-w-full flex-[0_0_100%] snap-start">
                <SiteImage image={image} locale={locale} defaultLocale={defaultLocale}
                  ratio="3/2" className="rounded-2xl" priority={index === 0}
                  fallbackLabel={name} sizes="100vw" />
              </div>
            ))}
          </div>
          <span className="absolute bottom-4 right-4 rounded-full bg-black/65 px-3 py-1.5 text-xs font-semibold tracking-wider text-white">
            {active + 1} / {photos.length}
          </span>
          {photos.length > 1 ? (
            <>
              <button type="button" aria-label={locale === "de" ? "Vorheriges Foto" : locale === "tr" ? "Önceki fotoğraf" : "Previous photo"}
                onClick={() => slideTo(active - 1)} disabled={active === 0}
                className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-2xl text-[var(--w-primary)] shadow-md disabled:opacity-40">‹</button>
              <button type="button" aria-label={locale === "de" ? "Nächstes Foto" : locale === "tr" ? "Sonraki fotoğraf" : "Next photo"}
                onClick={() => slideTo(active + 1)} disabled={active === photos.length - 1}
                className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-2xl text-[var(--w-primary)] shadow-md disabled:opacity-40">›</button>
            </>
          ) : null}
        </div>
        {photos.length > 1 ? (
          <div className="mt-4 flex w-full min-w-0 max-w-full gap-2.5 overflow-x-auto overflow-y-hidden overscroll-x-contain px-0.5 py-1.5 [scrollbar-width:none] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden">
            {photos.map((image, index) => (
              <button type="button" key={image.url + index} onClick={() => slideTo(index)}
                aria-label={pickLocalized(image.alt, locale, { defaultLocale, fallback: name }) || name}
                aria-current={index === active ? "true" : undefined}
                aria-pressed={index === active}
                className={`relative w-[5.75rem] shrink-0 overflow-hidden rounded-xl bg-[var(--w-surface)] shadow-sm ring-2 ring-inset transition-[box-shadow] duration-200 ${index === active ? "ring-[var(--w-accent)]" : "ring-transparent"}`}>
                <img src={image.url} alt="" draggable={false} loading="lazy" decoding="async"
                  className="block aspect-[3/2] w-full object-cover object-center opacity-100" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="hidden min-w-0 sm:block">
        <SiteImage image={photos[Math.min(active, photos.length - 1)]} locale={locale} defaultLocale={defaultLocale} ratio="16/9"
          className="rounded-2xl" priority={active === 0} fallbackLabel={name} sizes="(max-width: 1024px) 100vw, 65vw" />
        {photos.length > 1 ? (
          <div className="mt-3 grid min-w-0 grid-cols-5 gap-3">
            {photos.map((image, index) => (
              <button type="button" key={image.url} onClick={() => slideTo(index)}
                aria-label={pickLocalized(image.alt, locale, { defaultLocale, fallback: name }) || name}
                aria-pressed={index === active}
                className={`relative min-w-0 overflow-hidden rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-accent)] ${index === active ? "ring-2 ring-[var(--w-accent)] ring-offset-2" : ""}`}>
                <SiteImage image={image} locale={locale} defaultLocale={defaultLocale}
                  ratio="4/3" fallbackLabel={name} sizes="(max-width: 1024px) 20vw, 12vw" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
