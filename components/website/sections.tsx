/* eslint-disable @next/next/no-img-element */
// The chapters a hotel website is told in.
//
// Each export answers one question the guest has at that point of the page:
// "where am I" (Hero), "who are you" (Intro), "where would I sleep" (Rooms),
// "what does it feel like" (Break, Seasons), "what would I do" (Experiences),
// "can I trust you" (Testimonials), "how do I get there" (Location). A section
// with nothing to say returns null — a hotel without a spa simply has no spa
// chapter instead of an empty one.
//
// Server components throughout: they only read data and emit markup, so nothing
// here ships JavaScript to the guest.

import Link from "next/link";
import type { ReactNode } from "react";
import {
  Arrow,
  BookButton,
  isDarkTone,
  LabelList,
  revealDelay,
  Section,
  SectionHeader,
  SiteImage,
  StatList,
  UrlImage,
  type SectionTone,
} from "@/components/website/ui";
import { AlpineArtwork, seedFrom, type ArtworkScene } from "@/components/website/artwork";
import type { ResolvedStory } from "@/lib/website/stories";
import { storyRating } from "@/lib/website/stories";
import type { WebsiteImage } from "@/lib/website/config";
import type { WebsiteLocale } from "@/lib/website/locale";

/* ────────────────────────────────────────────────────────────────────────────
   01 — Hero
   ──────────────────────────────────────────────────────────────────────────── */

/**
 * The full-screen opening. One photograph, one sentence, one place name, two
 * ways forward. The booking bar is passed in as `children` so it sits inside
 * the image instead of below it — the brief's "integrated, not Booking.com".
 */
export function Hero({
  image,
  kicker,
  headline,
  subline,
  primary,
  secondary,
  fallbackLabel,
  scene = "peak",
  children,
  height = "full",
}: {
  image?: WebsiteImage | null;
  kicker?: string;
  headline: string;
  subline?: string;
  primary?: { href: string; label: string };
  secondary?: { href: string; label: string };
  fallbackLabel?: string;
  scene?: ArtworkScene;
  children?: ReactNode;
  height?: "full" | "short";
}) {
  // Heights live in CSS so older Safari gets a vh fallback — see globals.css.
  const minHeight = height === "full" ? "w-hero-full" : "w-hero-short";
  return (
    <section className={`relative isolate flex ${minHeight} flex-col justify-end overflow-hidden bg-[var(--w-primary)]`}>
      {image?.url ? (
        <img
          src={image.url}
          alt=""
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
      ) : (
        <div aria-hidden className="absolute inset-0 -z-10">
          <AlpineArtwork seed={seedFrom(fallbackLabel ?? headline)} scene={scene} />
        </div>
      )}
      {/* Two overlays: a wash for the headline, a top fade for the navigation. */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/25 to-black/5" />

      <div className="mx-auto w-full max-w-[1440px] px-6 pb-14 pt-32 text-white sm:px-10 sm:pb-20 sm:pt-40">
        <div data-reveal className="max-w-4xl">
          {kicker ? <p className="w-eyebrow text-white/75">{kicker}</p> : null}
          <h1 className={`website-heading mt-5 ${height === "full" ? "w-display" : "w-h1"}`}>{headline}</h1>
          {subline ? <p className="w-lead mt-6 max-w-xl text-white/85">{subline}</p> : null}
          {primary || secondary ? (
            <div className="mt-10 flex flex-wrap items-center gap-4">
              {primary ? <BookButton href={primary.href} label={primary.label} variant="light" /> : null}
              {secondary ? <BookButton href={secondary.href} label={secondary.label} variant="outline" /> : null}
            </div>
          ) : null}
        </div>
      </div>

      {children ? <div className="relative z-10 w-full">{children}</div> : null}
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   02 — Introduction
   ──────────────────────────────────────────────────────────────────────────── */

export function IntroSection({
  eyebrow,
  headline,
  body,
  stats,
  image,
  locale,
  defaultLocale,
  moreHref,
  moreLabel,
  fallbackLabel,
}: {
  eyebrow?: string;
  headline: string;
  body?: string;
  stats?: { value: string; label: string }[];
  image?: WebsiteImage | null;
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
  moreHref?: string;
  moreLabel?: string;
  fallbackLabel?: string;
}) {
  if (!headline && !body) return null;
  return (
    <Section tone="paper" width="wide">
      <div className="grid gap-14 lg:grid-cols-[1fr_0.85fr] lg:items-center lg:gap-24">
        <div data-reveal>
          {eyebrow ? <p className="w-eyebrow text-[var(--w-accent)]">{eyebrow}</p> : null}
          <h2 className="website-heading w-h1 mt-6 max-w-xl">{headline}</h2>
          {body ? (
            <div className="website-prose mt-8 text-[var(--w-muted)]">
              {body.split(/\n{2,}/).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          ) : null}
          {moreHref && moreLabel ? (
            <p className="mt-8">
              <BookButton href={moreHref} label={moreLabel} variant="link" />
            </p>
          ) : null}
        </div>

        <div data-reveal style={revealDelay(1)}>
          <SiteImage
            image={image}
            locale={locale}
            defaultLocale={defaultLocale}
            ratio="4/5"
            fallbackLabel={fallbackLabel}
            scene="valley"
            sizes="(max-width: 1024px) 100vw, 45vw"
          />
        </div>
      </div>

      {stats?.length ? (
        <div data-reveal className="mt-20 border-t border-[var(--w-hairline)] pt-12">
          <StatList stats={stats} />
        </div>
      ) : null}
    </Section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   04 — Panoramic break
   ──────────────────────────────────────────────────────────────────────────── */

/** Breathing space: one image across the full width and a single line on it. */
export function PanoramaBreak({ image, line, seed = 7 }: { image?: WebsiteImage | null; line: string; seed?: number }) {
  if (!line && !image?.url) return null;
  return (
    <section className="w-panel-break relative isolate flex items-center justify-center overflow-hidden bg-[var(--w-primary)]">
      {image?.url ? (
        <div
          aria-hidden
          className="w-parallax absolute inset-0 -z-10"
          style={{ backgroundImage: `url(${JSON.stringify(image.url)})` }}
        />
      ) : (
        <div aria-hidden className="absolute inset-0 -z-10">
          <AlpineArtwork seed={seed} scene="snow" />
        </div>
      )}
      <div aria-hidden className="absolute inset-0 -z-10 bg-black/35" />
      <p data-reveal className="website-heading w-h1 mx-auto max-w-4xl px-6 text-center text-white">
        {line}
      </p>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   05/06 — Split chapter (wellness, culinary, any story with a picture)
   ──────────────────────────────────────────────────────────────────────────── */

export function SplitChapter({
  eyebrow,
  headline,
  body,
  labels,
  image,
  secondaryImage,
  tone = "surface",
  reverse = false,
  cta,
  scene = "water",
  fallbackLabel,
}: {
  eyebrow?: string;
  headline: string;
  body?: string;
  labels?: string[];
  image?: string | null;
  secondaryImage?: string | null;
  tone?: SectionTone;
  reverse?: boolean;
  cta?: { href: string; label: string };
  scene?: ArtworkScene;
  fallbackLabel?: string;
}) {
  if (!headline) return null;
  const dark = isDarkTone(tone);
  return (
    <Section tone={tone} width="wide">
      <div className={`grid gap-14 lg:grid-cols-2 lg:items-center lg:gap-20 ${reverse ? "lg:[&>*:first-child]:order-2" : ""}`}>
        <div data-reveal className="space-y-6">
          <UrlImage
            url={image}
            alt={fallbackLabel ?? headline}
            ratio="4/5"
            scene={scene}
            seed={seedFrom(headline)}
            fallbackLabel={fallbackLabel ?? headline}
          />
          {secondaryImage ? (
            <div className="w-2/3 lg:w-3/5">
              <UrlImage url={secondaryImage} alt="" ratio="3/2" scene={scene} seed={seedFrom(`${headline}-2`)} />
            </div>
          ) : null}
        </div>

        <div data-reveal style={revealDelay(1)}>
          {eyebrow ? <p className="w-eyebrow text-[var(--w-accent)]">{eyebrow}</p> : null}
          <h2 className="website-heading w-h1 mt-6 max-w-lg">{headline}</h2>
          {body ? (
            <div className={`website-prose mt-8 ${dark ? "text-[var(--w-surface)]/75" : "text-[var(--w-muted)]"}`}>
              {body.split(/\n{2,}/).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          ) : null}
          {labels?.length ? (
            <LabelList
              items={labels}
              className={`mt-10 border-t pt-8 ${dark ? "border-white/15 text-[var(--w-surface)]/85" : "border-[var(--w-hairline)] text-[var(--w-ink)]"}`}
            />
          ) : null}
          {cta ? (
            <p className="mt-10">
              <BookButton href={cta.href} label={cta.label} variant={dark ? "light" : "solid"} />
            </p>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   07 — Seasons
   ──────────────────────────────────────────────────────────────────────────── */

export function SeasonsSection({
  eyebrow,
  headline,
  seasons,
  hrefFor,
  ctaLabel,
}: {
  eyebrow?: string;
  headline: string;
  seasons: ResolvedStory[];
  hrefFor: (story: ResolvedStory) => string | null;
  ctaLabel: string;
}) {
  if (!seasons.length) return null;
  return (
    <Section tone="paper" width="wide" eyebrow={eyebrow} title={headline}>
      <div className="grid gap-10 lg:grid-cols-2 lg:gap-8">
        {seasons.map((season, index) => {
          const href = hrefFor(season);
          const card = (
            <article className="w-zoom group relative isolate flex min-h-[520px] flex-col justify-end overflow-hidden bg-[var(--w-primary)] p-8 text-white sm:p-10">
              <div aria-hidden className="absolute inset-0 -z-10">
                {season.imageUrl ? (
                  <img src={season.imageUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : (
                  <AlpineArtwork seed={seedFrom(season.slug ?? season.title)} scene={season.slug === "winter" ? "snow" : "forest"} />
                )}
              </div>
              <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
              {season.subtitle ? <p className="w-eyebrow text-white/70">{season.subtitle}</p> : null}
              <h3 className="website-heading w-h2 mt-4">{season.title}</h3>
              {season.body ? <p className="mt-4 max-w-md text-sm leading-relaxed text-white/80">{season.body}</p> : null}
              {season.bullets.length ? (
                <LabelList items={season.bullets} className="mt-8 border-t border-white/20 pt-6 text-white/85" />
              ) : null}
              {href ? (
                <span className="mt-8 inline-flex items-center gap-2 text-[0.6875rem] uppercase tracking-[0.18em]">
                  {ctaLabel}
                  <Arrow />
                </span>
              ) : null}
            </article>
          );
          return (
            <div key={season.id} data-reveal style={revealDelay(index)}>
              {href ? (
                <Link href={href} className="block">
                  {card}
                </Link>
              ) : (
                card
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   08 — Signature experiences
   ──────────────────────────────────────────────────────────────────────────── */

export function ExperienceGrid({
  eyebrow,
  headline,
  body,
  experiences,
  tone = "surface",
  cta,
}: {
  eyebrow?: string;
  headline: string;
  body?: string;
  experiences: ResolvedStory[];
  tone?: SectionTone;
  cta?: { href: string; label: string };
}) {
  if (!experiences.length) return null;
  const dark = isDarkTone(tone);
  return (
    <Section tone={tone} width="wide">
      <SectionHeader eyebrow={eyebrow} title={headline} body={body} tone={tone} />
      <ul className="grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
        {experiences.map((experience, index) => (
          <li key={experience.id} data-reveal style={revealDelay(index)}>
            <ExperienceCard experience={experience} dark={dark} />
          </li>
        ))}
      </ul>
      {cta ? (
        <div data-reveal className="mt-16">
          <BookButton href={cta.href} label={cta.label} variant={dark ? "light" : "outline"} />
        </div>
      ) : null}
    </Section>
  );
}

export function ExperienceCard({ experience, dark = false }: { experience: ResolvedStory; dark?: boolean }) {
  const meta = [experience.subtitle, typeof experience.meta.price === "string" ? experience.meta.price : null]
    .filter(Boolean)
    .join(" · ");
  const body = (
    <article className="w-zoom group">
      <UrlImage
        url={experience.imageUrl}
        alt={experience.imageAlt || experience.title}
        ratio="4/5"
        scene="forest"
        seed={seedFrom(experience.title)}
        fallbackLabel={experience.title}
      />
      <h3 className="website-heading mt-6 text-xl">{experience.title}</h3>
      {meta ? (
        <p className={`mt-2 text-[0.6875rem] uppercase tracking-[0.16em] ${dark ? "text-[var(--w-surface)]/60" : "text-[var(--w-faint)]"}`}>
          {meta}
        </p>
      ) : null}
      {experience.body ? (
        <p className={`mt-3 text-sm leading-relaxed ${dark ? "text-[var(--w-surface)]/75" : "text-[var(--w-muted)]"}`}>
          {experience.body}
        </p>
      ) : null}
    </article>
  );
  return experience.linkUrl ? (
    <Link href={experience.linkUrl} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   09 — Location
   ──────────────────────────────────────────────────────────────────────────── */

export function LocationSection({
  eyebrow,
  headline,
  body,
  legs,
  address,
  coordinates,
  directionsHref,
  ctaLabel,
  tone = "surface",
}: {
  eyebrow?: string;
  headline: string;
  body?: string;
  legs: ResolvedStory[];
  address?: string[];
  coordinates?: { latitude: number; longitude: number } | null;
  directionsHref?: string | null;
  ctaLabel?: string;
  tone?: SectionTone;
}) {
  if (!headline) return null;
  return (
    <Section tone={tone} width="wide">
      <div className="grid gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-20">
        <div data-reveal>
          {eyebrow ? <p className="w-eyebrow text-[var(--w-accent)]">{eyebrow}</p> : null}
          <h2 className="website-heading w-h1 mt-6 max-w-md">{headline}</h2>
          {body ? <p className="w-lead mt-8 max-w-md text-[var(--w-muted)]">{body}</p> : null}

          {legs.length ? (
            <dl className="mt-10 divide-y divide-[var(--w-hairline)] border-y border-[var(--w-hairline)]">
              {legs.map((leg) => (
                <div key={leg.id} className="flex items-baseline justify-between gap-6 py-4">
                  <dt className="text-sm">{leg.title}</dt>
                  <dd className="text-sm tabular-nums text-[var(--w-muted)]">{leg.subtitle}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {address?.length ? (
            <address className="mt-8 not-italic text-sm leading-relaxed text-[var(--w-muted)]">
              {address.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </address>
          ) : null}

          {directionsHref && ctaLabel ? (
            <p className="mt-8">
              <BookButton href={directionsHref} label={ctaLabel} variant="solid" />
            </p>
          ) : null}
        </div>

        {/* A drawn plate rather than an embedded map: no third-party script on
            the page, and the "plan the route" link goes to the map app the guest
            already uses. */}
        <div data-reveal style={revealDelay(1)} className="relative aspect-[4/3] overflow-hidden bg-[var(--w-primary)]">
          <AlpineArtwork seed={seedFrom(headline)} scene="valley" />
          {coordinates ? (
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 bg-gradient-to-t from-black/70 to-transparent p-6 text-white sm:p-8">
              <p className="text-[0.6875rem] uppercase tracking-[0.18em] tabular-nums">
                {coordinates.latitude.toFixed(4)}° N · {coordinates.longitude.toFixed(4)}° E
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   11 — Guest voices
   ──────────────────────────────────────────────────────────────────────────── */

export function TestimonialsSection({
  eyebrow,
  headline,
  testimonials,
  average,
  averageLabel,
  tone = "paper",
}: {
  eyebrow?: string;
  headline: string;
  testimonials: ResolvedStory[];
  average?: number | null;
  averageLabel?: string;
  tone?: SectionTone;
}) {
  if (!testimonials.length) return null;
  const dark = isDarkTone(tone);
  return (
    <Section tone={tone} width="wide">
      <SectionHeader
        eyebrow={eyebrow}
        title={headline}
        tone={tone}
        action={
          average && averageLabel ? (
            <p className={`text-sm ${dark ? "text-[var(--w-surface)]/70" : "text-[var(--w-faint)]"}`}>{averageLabel}</p>
          ) : undefined
        }
      />
      <ul className="grid gap-12 lg:grid-cols-3 lg:gap-10">
        {testimonials.map((testimonial, index) => {
          const rating = storyRating(testimonial);
          const source = typeof testimonial.meta.source === "string" ? testimonial.meta.source : null;
          return (
            <li key={testimonial.id} data-reveal style={revealDelay(index)}>
              <figure className={`border-t pt-8 ${dark ? "border-white/20" : "border-[var(--w-hairline)]"}`}>
                {rating ? (
                  <p aria-label={`${rating} / 5`} className="text-[var(--w-accent)]">
                    {"★".repeat(Math.round(rating))}
                    <span className={dark ? "text-white/25" : "text-[var(--w-ink)]/20"}>
                      {"★".repeat(Math.max(0, 5 - Math.round(rating)))}
                    </span>
                  </p>
                ) : null}
                <blockquote className="website-heading mt-5 text-xl leading-snug sm:text-2xl">
                  “{testimonial.body || testimonial.title}”
                </blockquote>
                <figcaption className={`mt-6 text-[0.6875rem] uppercase tracking-[0.16em] ${dark ? "text-[var(--w-surface)]/60" : "text-[var(--w-faint)]"}`}>
                  {[testimonial.title, testimonial.subtitle, source].filter(Boolean).join(" · ")}
                </figcaption>
              </figure>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   12 — Moments
   ──────────────────────────────────────────────────────────────────────────── */

export function MomentsGallery({
  eyebrow,
  headline,
  images,
  locale,
  defaultLocale,
  fallbackLabel,
  moreHref,
  moreLabel,
}: {
  eyebrow?: string;
  headline: string;
  images: WebsiteImage[];
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
  fallbackLabel?: string;
  moreHref?: string;
  moreLabel?: string;
}) {
  // Six frames in an intentionally uneven rhythm — a flat 3×2 grid of squares
  // is the "Instagram plugin" look the brief asks to avoid.
  const frames: { ratio: string; span: string; scene: ArtworkScene }[] = [
    { ratio: "4/5", span: "sm:col-span-2 sm:row-span-2", scene: "peak" },
    { ratio: "3/2", span: "sm:col-span-2", scene: "interior" },
    { ratio: "1/1", span: "", scene: "table" },
    { ratio: "1/1", span: "", scene: "water" },
    { ratio: "3/2", span: "sm:col-span-2", scene: "forest" },
    { ratio: "1/1", span: "", scene: "snow" },
  ];
  const slots = frames.slice(0, Math.max(3, Math.min(frames.length, images.length || frames.length)));

  return (
    <Section tone="paper" width="wide">
      <SectionHeader eyebrow={eyebrow} title={headline} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {slots.map((frame, index) => (
          <div key={index} data-reveal style={revealDelay(index, 60)} className={`w-zoom ${frame.span}`}>
            <SiteImage
              image={images[index] ?? null}
              locale={locale}
              defaultLocale={defaultLocale}
              ratio={frame.ratio}
              scene={frame.scene}
              seed={seedFrom(`${fallbackLabel}-${index}`)}
              fallbackLabel={fallbackLabel}
              sizes="(max-width: 640px) 50vw, 25vw"
            />
          </div>
        ))}
      </div>
      {moreHref && moreLabel ? (
        <div data-reveal className="mt-12">
          <BookButton href={moreHref} label={moreLabel} variant="link" />
        </div>
      ) : null}
    </Section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   14 — Closing call to action
   ──────────────────────────────────────────────────────────────────────────── */

export function ClosingCta({
  headline,
  body,
  image,
  primary,
  secondary,
}: {
  headline: string;
  body?: string;
  image?: WebsiteImage | null;
  primary: { href: string; label: string };
  secondary?: { href: string; label: string };
}) {
  return (
    <section className="w-panel-closing relative isolate flex items-center overflow-hidden bg-[var(--w-primary)]">
      {image?.url ? (
        <img src={image.url} alt="" loading="lazy" decoding="async" className="absolute inset-0 -z-10 h-full w-full object-cover" />
      ) : (
        <div aria-hidden className="absolute inset-0 -z-10">
          <AlpineArtwork seed={seedFrom(headline)} scene="peak" />
        </div>
      )}
      <div aria-hidden className="absolute inset-0 -z-10 bg-black/45" />
      <div data-reveal className="mx-auto w-full max-w-[1280px] px-6 py-24 text-center text-white sm:px-10">
        <h2 className="website-heading w-h1 mx-auto max-w-3xl">{headline}</h2>
        {body ? <p className="w-lead mx-auto mt-6 max-w-xl text-white/80">{body}</p> : null}
        <div className="mt-10 flex flex-wrap justify-center gap-4">
          <BookButton href={primary.href} label={primary.label} variant="light" />
          {secondary ? <BookButton href={secondary.href} label={secondary.label} variant="outline" /> : null}
        </div>
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   FAQ
   ──────────────────────────────────────────────────────────────────────────── */

export function FaqSection({
  eyebrow,
  headline,
  entries,
  tone = "surface",
}: {
  eyebrow?: string;
  headline: string;
  entries: ResolvedStory[];
  tone?: SectionTone;
}) {
  if (!entries.length) return null;
  return (
    <Section tone={tone} eyebrow={eyebrow} title={headline}>
      <div className="divide-y divide-[var(--w-hairline)] border-y border-[var(--w-hairline)]">
        {entries.map((entry) => (
          <details key={entry.id} className="group py-5">
            <summary className="website-heading flex cursor-pointer list-none items-center justify-between gap-6 text-lg marker:hidden">
              {entry.title}
              <span aria-hidden className="text-[var(--w-accent)] transition-transform duration-300 group-open:rotate-45">
                +
              </span>
            </summary>
            {entry.body ? <p className="website-prose mt-4 text-sm text-[var(--w-muted)]">{entry.body}</p> : null}
          </details>
        ))}
      </div>
    </Section>
  );
}
