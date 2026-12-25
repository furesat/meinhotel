/* eslint-disable @next/next/no-img-element */
// Presentational building blocks for the tenant websites.
//
// The design language is editorial rather than "card UI": generous whitespace,
// one strong headline per section, photography that carries the story, and
// almost no chrome. Everything here is tenant-agnostic — colours, fonts and
// copy arrive from the hotel's configuration — so one component set serves
// every hotel.
//
// Plain <img> instead of next/image on purpose: hotel photos live on
// tenant-controlled hosts (Supabase storage, a CDN, their old website) that are
// unknown at build time, so the Image optimizer's allow-list cannot cover them.
// Lazy loading, async decoding and explicit aspect ratios keep it fast.

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { AlpineArtwork, seedFrom, type ArtworkScene } from "@/components/website/artwork";
import { pickLocalized, type LocalizedText, type WebsiteLocale } from "@/lib/website/locale";
import type { WebsiteImage } from "@/lib/website/config";

/* ────────────────────────────────────────────────────────────────────────────
   Layout
   ──────────────────────────────────────────────────────────────────────────── */

export type SectionTone = "paper" | "light" | "surface" | "cream" | "dark" | "forest";

const SECTION_TONES: Record<SectionTone, string> = {
  paper: "bg-[var(--w-paper)] text-[var(--w-ink)]",
  light: "bg-[var(--w-paper)] text-[var(--w-ink)]",
  surface: "bg-[var(--w-surface)] text-[var(--w-ink)]",
  cream: "bg-[var(--w-surface)] text-[var(--w-ink)]",
  dark: "bg-[var(--w-primary)] text-[var(--w-surface)]",
  forest: "bg-[var(--w-forest)] text-[var(--w-surface)]",
};

/** True for the tones whose text is light, so children can invert their muting. */
export function isDarkTone(tone: SectionTone): boolean {
  return tone === "dark" || tone === "forest";
}

/**
 * A page section. `width` follows the brief's grid: normal content sits on a
 * 1280px measure, `wide` opens to 1440px, and `full` lets a visual run edge to
 * edge. Vertical rhythm comes from the spacing tokens, never from ad-hoc values.
 */
export function Section({
  id,
  eyebrow,
  title,
  subtitle,
  pageTitle = false,
  children,
  tone = "paper",
  width = "normal",
  className = "",
  spacing = "normal",
}: {
  id?: string;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  /** The title names the whole page: every page has exactly one h1. */
  pageTitle?: boolean;
  children?: ReactNode;
  tone?: SectionTone;
  width?: "normal" | "wide" | "full";
  className?: string;
  spacing?: "normal" | "tight" | "none";
}) {
  const pad =
    spacing === "none" ? "" : spacing === "tight" ? "py-14 sm:py-20" : "py-20 sm:py-28 lg:py-32";
  const container =
    width === "full"
      ? "w-full min-w-0"
      : width === "wide"
        ? "mx-auto w-full min-w-0 max-w-[1440px] px-5 sm:px-10"
        : "mx-auto w-full min-w-0 max-w-[1280px] px-5 sm:px-10";

  return (
    <section id={id} className={`w-full min-w-0 ${SECTION_TONES[tone]} ${pad} ${className}`}>
      <div className={container}>
        {eyebrow || title || subtitle ? (
          <SectionHeader eyebrow={eyebrow} title={title} body={subtitle} tone={tone} pageTitle={pageTitle} />
        ) : null}
        {children}
      </div>
    </section>
  );
}

/**
 * The header of a section: a small label, one editorial headline, at most a
 * short paragraph. Deliberately narrow — long measures read as marketing copy.
 */
export function SectionHeader({
  eyebrow,
  title,
  body,
  tone = "paper",
  align = "left",
  className = "",
  action,
  pageTitle = false,
}: {
  eyebrow?: string;
  title?: string;
  body?: string;
  tone?: SectionTone;
  align?: "left" | "center";
  className?: string;
  action?: ReactNode;
  pageTitle?: boolean;
}) {
  const Heading = pageTitle ? "h1" : "h2";
  // A header with nothing in it would still contribute its bottom margin and
  // push the section's content down for no reason.
  if (!eyebrow && !title && !body && !action) return null;
  const dark = isDarkTone(tone);
  const alignment = align === "center" ? "mx-auto text-center items-center" : "items-start";
  return (
    <header
      data-reveal
      className={`mb-12 flex flex-col gap-5 sm:mb-16 ${alignment} ${align === "center" ? "max-w-3xl" : ""} ${className}`}
    >
      {eyebrow ? <p className={`w-eyebrow ${dark ? "text-[var(--w-accent)]" : "text-[var(--w-accent)]"}`}>{eyebrow}</p> : null}
      {title ? <Heading className="website-heading w-h2 max-w-3xl">{title}</Heading> : null}
      {body ? (
        <p className={`w-lead max-w-2xl ${dark ? "text-[var(--w-surface)]/75" : "text-[var(--w-muted)]"}`}>{body}</p>
      ) : null}
      {action}
    </header>
  );
}

/** A hairline rule used to separate editorial blocks without drawing a box. */
export function Rule({ className = "" }: { className?: string }) {
  return <hr className={`border-0 border-t border-[var(--w-hairline)] ${className}`} />;
}

/* ────────────────────────────────────────────────────────────────────────────
   Imagery
   ──────────────────────────────────────────────────────────────────────────── */

/** Initials used by the photo placeholder, e.g. "Junior Suite" → "JS". */
export function monogram(label: string | undefined | null): string {
  const words = (label ?? "")
    .split(/[\s·|/-]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 1);
  if (!words.length) return "";
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * A hotel that has not uploaded photography yet gets a DRAWN scene in its own
 * brand colours instead of a broken frame — see components/website/artwork.tsx
 * for why nothing is invented from the network.
 */
export function ImagePlaceholder({
  label,
  seed = 0,
  scene = "peak",
  className = "",
}: {
  label?: string;
  seed?: number;
  scene?: ArtworkScene;
  className?: string;
}) {
  return (
    <div aria-hidden className={`relative h-full w-full overflow-hidden ${className}`}>
      <AlpineArtwork seed={seed || seedFrom(label)} scene={scene} />
      {label ? (
        <span className="website-heading absolute inset-0 flex items-center justify-center text-4xl tracking-[0.25em] text-white/20 sm:text-5xl">
          {monogram(label)}
        </span>
      ) : null}
    </div>
  );
}

/**
 * One photograph in a fixed aspect ratio. Ratios follow the brief (hero 16/9,
 * editorial 4/5, rooms 3/2, landscape 21/9) so the page keeps a rhythm even
 * when every hotel uploads differently cropped files.
 */
export function SiteImage({
  image,
  locale,
  defaultLocale,
  className = "",
  ratio = "4/3",
  priority = false,
  fallbackLabel,
  seed = 0,
  scene = "peak",
  sizes,
}: {
  image?: WebsiteImage | null;
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
  className?: string;
  ratio?: string;
  priority?: boolean;
  fallbackLabel?: string;
  seed?: number;
  scene?: ArtworkScene;
  sizes?: string;
}) {
  const alt = image ? pickLocalized(image.alt as LocalizedText, locale, { defaultLocale, fallback: fallbackLabel ?? "" }) : "";
  return (
    <div className={`relative overflow-hidden bg-[var(--w-primary)] ${className}`} style={{ aspectRatio: ratio }}>
      {image?.url ? (
        <img
          src={image.url}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          draggable={false}
          sizes={sizes}
          className="absolute inset-0 block h-full w-full object-cover object-center"
        />
      ) : (
        <ImagePlaceholder label={fallbackLabel} seed={seed} scene={scene} />
      )}
    </div>
  );
}

/** A plain image URL in a ratio frame — for sources that carry no alt object. */
export function UrlImage({
  url,
  alt,
  ratio = "4/3",
  className = "",
  fallbackLabel,
  seed = 0,
  scene = "peak",
  priority = false,
}: {
  url?: string | null;
  alt: string;
  ratio?: string;
  className?: string;
  fallbackLabel?: string;
  seed?: number;
  scene?: ArtworkScene;
  priority?: boolean;
}) {
  return (
    <div className={`relative overflow-hidden bg-[var(--w-primary)] ${className}`} style={{ aspectRatio: ratio }}>
      {url ? (
        <img
          src={url}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        <ImagePlaceholder label={fallbackLabel ?? alt} seed={seed} scene={scene} />
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Actions
   ──────────────────────────────────────────────────────────────────────────── */

export type ButtonVariant = "solid" | "accent" | "outline" | "light" | "link";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  solid: "bg-[var(--w-primary)] text-[var(--w-surface)] hover:bg-[var(--w-forest)]",
  accent: "bg-[var(--w-accent)] text-white hover:brightness-110",
  outline: "border border-current bg-transparent hover:bg-current/10",
  light: "bg-[var(--w-surface)] text-[var(--w-ink)] hover:bg-white",
  link: "px-0 underline-offset-[6px] hover:underline",
};

/**
 * The site's only button. Corners stay at 2px — the brief's "subtle, never
 * pill-shaped" — and the label is set in small caps so a CTA reads as a label,
 * not as a sentence.
 */
export function BookButton({
  href,
  label,
  variant = "solid",
  className = "",
  children,
}: {
  href: string;
  label?: string;
  variant?: ButtonVariant;
  className?: string;
  children?: ReactNode;
}) {
  const base =
    variant === "link"
      ? "inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] transition"
      : "inline-flex h-12 items-center justify-center rounded-[2px] px-7 text-xs font-medium uppercase tracking-[0.18em] transition duration-300";
  return (
    <Link href={href} className={`${base} ${BUTTON_VARIANTS[variant]} ${className}`}>
      {children ?? label}
      {variant === "link" ? <Arrow /> : null}
    </Link>
  );
}

/** The arrow that marks a text CTA. Decorative — the label carries the meaning. */
export function Arrow({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 12" className={`h-2.5 w-6 ${className}`} fill="none">
      <path d="M0 6h22M17 1l5 5-5 5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-[2px] border border-[var(--w-hairline)] px-3 py-1 text-[0.6875rem] uppercase tracking-[0.16em] text-[var(--w-muted)]">
      {children}
    </span>
  );
}

/** An inline label list — the brief's "elegant text labels rather than icons". */
export function LabelList({ items, className = "" }: { items: string[]; className?: string }) {
  if (!items.length) return null;
  return (
    <ul className={`flex flex-wrap gap-x-6 gap-y-2 ${className}`}>
      {items.map((item) => (
        <li key={item} className="text-sm tracking-wide">
          {item}
        </li>
      ))}
    </ul>
  );
}

/** Small proof points (height, number of rooms, spa size) under an intro. */
export function StatList({
  stats,
  tone = "paper",
  className = "",
}: {
  stats: { value: string; label: string }[];
  tone?: SectionTone;
  className?: string;
}) {
  if (!stats.length) return null;
  const dark = isDarkTone(tone);
  return (
    <dl className={`grid grid-cols-2 gap-x-8 gap-y-8 sm:grid-cols-4 ${className}`}>
      {stats.map((stat) => (
        <div key={`${stat.value}-${stat.label}`}>
          <dt className="website-heading text-2xl sm:text-3xl">{stat.value}</dt>
          <dd className={`mt-1 text-xs uppercase tracking-[0.16em] ${dark ? "text-[var(--w-surface)]/60" : "text-[var(--w-faint)]"}`}>
            {stat.label}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="border border-dashed border-[var(--w-hairline)] px-8 py-16 text-center">
      <p className="website-heading w-h3">{title}</p>
      {hint ? <p className="mt-3 text-sm text-[var(--w-muted)]">{hint}</p> : null}
    </div>
  );
}

/** Convenience for staggering a reveal across a row of items. */
export function revealDelay(index: number, step = 90): CSSProperties {
  return { "--w-reveal-delay": `${Math.min(index, 5) * step}ms` } as CSSProperties;
}

/** Structured data — rendered as a script tag Google can read. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return (
    <script
      type="application/ld+json"
      // Values come from the tenant's own configuration; JSON.stringify escapes
      // the payload and "<" is neutralised so it can never break out of the tag.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
