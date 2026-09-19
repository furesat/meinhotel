// Editorial content blocks for a tenant website.
//
// One shape carries every narrative element the site tells a story with:
// signature experiences, guest voices, the two seasons, wellness and culinary
// chapters, journey legs and FAQ entries. They differ in PRESENTATION, not in
// structure — a title, a line of context, a paragraph, a list, a picture — so a
// single table and a single normalizer serve all of them. That keeps the CMS,
// the RLS policy and the loaders to one of each instead of eight.
//
// Pure: plain rows in, plain data out. No database, no React.

import {
  pickLocalized,
  pickLocalizedStrings,
  type LocalizedText,
  type WebsiteLocale,
} from "@/lib/website/locale";

export const WEBSITE_STORY_KINDS = [
  "experience",
  "testimonial",
  "season",
  "wellness",
  "culinary",
  "journey",
  "faq",
  "highlight",
] as const;

export type WebsiteStoryKind = (typeof WEBSITE_STORY_KINDS)[number];

export function isWebsiteStoryKind(value: unknown): value is WebsiteStoryKind {
  return typeof value === "string" && (WEBSITE_STORY_KINDS as readonly string[]).includes(value);
}

export type WebsiteStory = {
  id: string;
  kind: WebsiteStoryKind;
  slug: string | null;
  sortOrder: number;
  title: LocalizedText;
  subtitle: LocalizedText;
  body: LocalizedText;
  /** Localized list — the bullet points under a season, a spa area, a course. */
  bullets: unknown;
  imageUrl: string | null;
  imageAlt: LocalizedText;
  linkUrl: string | null;
  meta: Record<string, unknown>;
};

/** A story resolved into one language, ready for a component to render. */
export type ResolvedStory = {
  id: string;
  kind: WebsiteStoryKind;
  slug: string | null;
  title: string;
  subtitle: string;
  body: string;
  bullets: string[];
  imageUrl: string | null;
  imageAlt: string;
  linkUrl: string | null;
  meta: Record<string, unknown>;
};

export type WebsiteStoryRow = {
  id?: unknown;
  kind?: unknown;
  slug?: unknown;
  sort_order?: unknown;
  published?: unknown;
  title?: unknown;
  subtitle?: unknown;
  body?: unknown;
  bullets?: unknown;
  image_url?: unknown;
  image_alt?: unknown;
  link_url?: unknown;
  meta?: unknown;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function localized(value: unknown): LocalizedText {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, string>;
  return null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Turn raw rows into stories: unpublished rows and rows with an unknown kind are
 * dropped (a kind the deployed code cannot render must not reach a component),
 * and the result is ordered the way the hotel arranged it.
 */
export function toWebsiteStories(rows: unknown): WebsiteStory[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((raw): WebsiteStory | null => {
      const row = raw as WebsiteStoryRow;
      const id = text(row.id);
      if (!id || !isWebsiteStoryKind(row.kind)) return null;
      if (row.published === false) return null;
      const sortOrder = typeof row.sort_order === "number" && Number.isFinite(row.sort_order) ? row.sort_order : 0;
      return {
        id,
        kind: row.kind,
        slug: text(row.slug),
        sortOrder,
        title: localized(row.title),
        subtitle: localized(row.subtitle),
        body: localized(row.body),
        bullets: row.bullets ?? null,
        imageUrl: text(row.image_url),
        imageAlt: localized(row.image_alt),
        linkUrl: text(row.link_url),
        meta: record(row.meta),
      };
    })
    .filter((story): story is WebsiteStory => story !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

/** Resolve one story into the requested language. */
export function resolveStory(
  story: WebsiteStory,
  locale: WebsiteLocale,
  defaultLocale: WebsiteLocale,
): ResolvedStory {
  const options = { defaultLocale };
  const title = pickLocalized(story.title, locale, options);
  return {
    id: story.id,
    kind: story.kind,
    slug: story.slug,
    title,
    subtitle: pickLocalized(story.subtitle, locale, options),
    body: pickLocalized(story.body, locale, options),
    bullets: pickLocalizedStrings(story.bullets, locale, options),
    imageUrl: story.imageUrl,
    imageAlt: pickLocalized(story.imageAlt, locale, { ...options, fallback: title }),
    linkUrl: story.linkUrl,
    meta: story.meta,
  };
}

/**
 * Stories of one kind, in language, with empty ones removed: a row that carries
 * neither a title nor a body has nothing to show and would render as a hole in
 * the layout.
 */
export function storiesOfKind(
  stories: readonly WebsiteStory[],
  kind: WebsiteStoryKind,
  locale: WebsiteLocale,
  defaultLocale: WebsiteLocale,
  limit?: number,
): ResolvedStory[] {
  const resolved = stories
    .filter((story) => story.kind === kind)
    .map((story) => resolveStory(story, locale, defaultLocale))
    .filter((story) => story.title || story.body || story.bullets.length);
  return typeof limit === "number" ? resolved.slice(0, Math.max(0, limit)) : resolved;
}

/** The single story matching a slug (season "summer", journey "airport", …). */
export function storyBySlug(
  stories: readonly WebsiteStory[],
  kind: WebsiteStoryKind,
  slug: string,
  locale: WebsiteLocale,
  defaultLocale: WebsiteLocale,
): ResolvedStory | null {
  const match = stories.find((story) => story.kind === kind && story.slug === slug);
  return match ? resolveStory(match, locale, defaultLocale) : null;
}

/** A numeric rating from a testimonial's meta, clamped to the 1–5 scale. */
export function storyRating(story: Pick<ResolvedStory, "meta">): number | null {
  const raw = story.meta.rating;
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(value)) return null;
  return Math.min(5, Math.max(1, Math.round(value * 10) / 10));
}

/** Average guest rating across the testimonials, or null when none carry one. */
export function averageRating(stories: readonly Pick<ResolvedStory, "meta">[]): number | null {
  const values = stories.map((story) => storyRating(story)).filter((value): value is number => value !== null);
  if (!values.length) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

/**
 * Stories of one kind narrowed by a meta value — the season pages are built
 * from `meta.season`, so one list of highlights serves both of them without a
 * second table or a naming convention in the slug.
 */
export function storiesByMeta(
  stories: readonly WebsiteStory[],
  kind: WebsiteStoryKind,
  key: string,
  value: string,
  locale: WebsiteLocale,
  defaultLocale: WebsiteLocale,
  limit?: number,
): ResolvedStory[] {
  const matching = stories.filter((story) => story.kind === kind && String(story.meta[key] ?? "") === value);
  const resolved = matching
    .map((story) => resolveStory(story, locale, defaultLocale))
    .filter((story) => story.title || story.body || story.bullets.length);
  return typeof limit === "number" ? resolved.slice(0, Math.max(0, limit)) : resolved;
}
