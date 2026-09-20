import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalSegment,
  canonicalizePath,
  localizePath,
  localizedSegment,
  WEBSITE_ROUTE_KEYS,
  WEBSITE_ROUTE_SLUGS,
} from "../lib/website/routes";
import {
  averageRating,
  resolveStory,
  storiesByMeta,
  storiesOfKind,
  storyBySlug,
  storyRating,
  toWebsiteStories,
} from "../lib/website/stories";
import { buildWebsiteConfig, sectionCopy, sectionText } from "../lib/website/config";
import { pickLocalizedStrings } from "../lib/website/locale";
import { buildAggregateRatingJsonLd, buildFaqJsonLd } from "../lib/website/seo";
import { mapsDirectionsUrl } from "../lib/website/urls";

// ─────────────────────────────────────────────────────────────────────────────
// Localized URL segments
// ─────────────────────────────────────────────────────────────────────────────

test("every route is spelled in every published language, and the spellings are unique", () => {
  for (const key of WEBSITE_ROUTE_KEYS) {
    for (const locale of ["de", "en", "tr"] as const) {
      const slug = WEBSITE_ROUTE_SLUGS[key][locale];
      assert.ok(slug, `${key}/${locale} has no slug`);
      assert.match(slug, /^[a-z0-9][a-z0-9-]*$/, `${key}/${locale} is not URL-safe: ${slug}`);
    }
  }
  // Within one language two routes must never share a segment, or the
  // middleware could not tell them apart.
  for (const locale of ["de", "en", "tr"] as const) {
    const slugs = WEBSITE_ROUTE_KEYS.map((key) => WEBSITE_ROUTE_SLUGS[key][locale]);
    assert.equal(new Set(slugs).size, slugs.length, `duplicate slug in ${locale}`);
  }
});

test("a path survives the round trip from canonical to localized and back", () => {
  for (const key of WEBSITE_ROUTE_KEYS) {
    for (const locale of ["de", "en", "tr"] as const) {
      const localized = localizePath(`/${key}`, locale);
      assert.equal(localized, `/${localizedSegment(key, locale)}`);
      assert.equal(canonicalizePath(localized, locale), `/${key}`);
    }
  }
});

test("sub-paths keep their tail: only the first segment is a route name", () => {
  assert.equal(localizePath("/rooms/panorama-suite", "de"), "/zimmer-suiten/panorama-suite");
  assert.equal(canonicalizePath("/zimmer-suiten/panorama-suite", "de"), "/rooms/panorama-suite");
  assert.equal(localizePath("/", "de"), "/");
  assert.equal(canonicalizePath("/", "de"), "/");
});

test("token and free-page URLs are never translated", () => {
  // A guest's saved confirmation link must keep working in any language.
  assert.equal(localizePath("/booking/abc-123", "de"), "/booking/abc-123");
  assert.equal(canonicalizePath("/booking/abc-123", "tr"), "/booking/abc-123");
  assert.equal(localizePath("/p/anfahrt", "en"), "/p/anfahrt");
});

test("a link shared from another language still resolves", () => {
  // A German link opened from the English site: the spelling is recognised
  // even though it belongs to another locale.
  assert.equal(canonicalSegment("zimmer-suiten", "en"), "rooms");
  assert.equal(canonicalizePath("/kulinarik", "en"), "/culinary");
  // The canonical (folder) spelling is always accepted.
  assert.equal(canonicalSegment("rooms", "de"), "rooms");
  // Anything unknown is left alone rather than guessed at.
  assert.equal(canonicalSegment("impressum", "de"), null);
  assert.equal(canonicalizePath("/impressum", "de"), "/impressum");
});

// ─────────────────────────────────────────────────────────────────────────────
// Editorial stories
// ─────────────────────────────────────────────────────────────────────────────

const STORY_ROWS = [
  {
    id: "s3",
    kind: "experience",
    sort_order: 2,
    title: { de: "Frühstück am Berg", en: "Breakfast on the mountain" },
    subtitle: { de: "3 Stunden" },
    meta: { season: "summer", price: "€ 45" },
  },
  {
    id: "s1",
    kind: "experience",
    sort_order: 1,
    title: { de: "Sonnenaufgang am Gipfel" },
    meta: { season: "winter" },
  },
  { id: "s4", kind: "unknown-kind", title: { de: "Nicht renderbar" } },
  { id: "s5", kind: "experience", published: false, title: { de: "Entwurf" } },
  { id: "s6", kind: "experience", title: {}, body: {}, bullets: {} },
  {
    id: "s7",
    kind: "season",
    slug: "winter",
    title: { de: "Winter" },
    bullets: { de: ["Skifahren", "Rodeln"], en: ["Skiing", "Tobogganing"] },
  },
  { id: "s8", kind: "testimonial", body: { de: "Ruhig und herzlich." }, meta: { rating: 5, source: "Google" } },
  { id: "s9", kind: "testimonial", body: { de: "Sehr gutes Frühstück." }, meta: { rating: 4 } },
] as const;

test("stories are ordered as the hotel arranged them, and unrenderable rows are dropped", () => {
  const stories = toWebsiteStories(STORY_ROWS);
  // The unknown kind and the unpublished draft never reach a component.
  assert.deepEqual(
    stories.map((story) => story.id),
    ["s6", "s7", "s8", "s9", "s1", "s3"],
  );
  assert.equal(toWebsiteStories(null).length, 0);
  assert.equal(toWebsiteStories("nope").length, 0);
});

test("an empty story is not rendered as a hole in the layout", () => {
  const stories = toWebsiteStories(STORY_ROWS);
  const experiences = storiesOfKind(stories, "experience", "de", "de");
  assert.deepEqual(
    experiences.map((story) => story.title),
    ["Sonnenaufgang am Gipfel", "Frühstück am Berg"],
  );
});

test("a story falls back to the hotel's default language, never to an empty string", () => {
  const stories = toWebsiteStories(STORY_ROWS);
  const [first] = storiesOfKind(stories, "experience", "tr", "de");
  assert.equal(first.title, "Sonnenaufgang am Gipfel");

  const winter = storyBySlug(stories, "season", "winter", "en", "de");
  assert.deepEqual(winter?.bullets, ["Skiing", "Tobogganing"]);
  // The alt text falls back to the title so an image is never unlabelled.
  assert.equal(winter?.imageAlt, "Winter");
});

test("the season pages are built from meta, so one list serves both", () => {
  const stories = toWebsiteStories(STORY_ROWS);
  assert.deepEqual(
    storiesByMeta(stories, "experience", "season", "summer", "de", "de").map((story) => story.title),
    ["Frühstück am Berg"],
  );
  assert.equal(storiesByMeta(stories, "experience", "season", "autumn", "de", "de").length, 0);
});

test("a rating is clamped to the 1–5 scale and averaged only over real votes", () => {
  const stories = toWebsiteStories(STORY_ROWS);
  const testimonials = storiesOfKind(stories, "testimonial", "de", "de");
  assert.equal(averageRating(testimonials), 4.5);
  assert.equal(storyRating({ meta: { rating: 9 } }), 5);
  assert.equal(storyRating({ meta: { rating: "4.25" } }), 4.3);
  assert.equal(storyRating({ meta: {} }), null);
  assert.equal(averageRating([{ meta: {} }]), null);
});

test("a localized list is read from either shape it is stored in", () => {
  assert.deepEqual(pickLocalizedStrings({ de: ["A", "B"] }, "de", { defaultLocale: "de" }), ["A", "B"]);
  assert.deepEqual(pickLocalizedStrings([{ de: "A" }, { de: "B" }], "de", { defaultLocale: "de" }), ["A", "B"]);
  // Missing translation → the default language's list, not an empty section.
  assert.deepEqual(pickLocalizedStrings({ de: ["A"] }, "tr", { defaultLocale: "de" }), ["A"]);
  assert.deepEqual(pickLocalizedStrings("nonsense", "de"), []);
  assert.deepEqual(pickLocalizedStrings({ de: [] }, "de"), []);
});

test("resolveStory hands components plain strings only", () => {
  const [story] = toWebsiteStories([STORY_ROWS[0]]);
  const resolved = resolveStory(story, "de", "de");
  assert.equal(typeof resolved.title, "string");
  assert.equal(typeof resolved.subtitle, "string");
  assert.equal(resolved.meta.price, "€ 45");
});

// ─────────────────────────────────────────────────────────────────────────────
// Section copy
// ─────────────────────────────────────────────────────────────────────────────

const HOTEL = { id: "h1", name: "Alpin Panorama" };

test("a hotel's own headline wins over the dictionary, and its absence falls back", () => {
  const config = buildWebsiteConfig({
    hotel: HOTEL,
    site: {
      content: {
        sections: {
          wellness: { eyebrow: { de: "WELLNESS" }, headline: { de: "Wärme. Wasser. Weite." } },
          empty: { headline: "   " },
        },
        stats: [{ value: { de: "1.200 m" }, label: { de: "Höhe" } }, { junk: true }],
      },
    },
  });

  const written = sectionText(config, "wellness", "de", { headline: "Spa & Erholung", body: "fallback" });
  assert.equal(written.headline, "Wärme. Wasser. Weite.");
  assert.equal(written.eyebrow, "WELLNESS");
  // Only what the hotel left blank falls back.
  assert.equal(written.body, "fallback");

  const unwritten = sectionText(config, "culinary", "de", { headline: "Küche & Keller" });
  assert.equal(unwritten.headline, "Küche & Keller");
  assert.equal(unwritten.body, "");

  // A section whose every field is blank is not stored at all.
  assert.equal(sectionCopy(config, "empty").headline, null);
  assert.equal(config.content.stats.length, 1);
});

test("a hotel that never opened the website settings still gets the editorial theme", () => {
  const config = buildWebsiteConfig({ hotel: HOTEL });
  assert.equal(config.brand.primaryColor, "#1d2522");
  assert.equal(config.brand.accentColor, "#a37a52");
  assert.match(config.brand.headingFont, /Cormorant Garamond/);
  assert.deepEqual(config.content.sections, {});
  assert.deepEqual(config.content.stats, []);
});

// ─────────────────────────────────────────────────────────────────────────────
// Structured data + directions
// ─────────────────────────────────────────────────────────────────────────────

test("FAQ markup drops entries that would be invalid", () => {
  const data = buildFaqJsonLd([
    { question: "Ab wann kann ich einchecken?", answer: "Ab 15:00 Uhr." },
    { question: "Ohne Antwort", answer: "  " },
    { question: "   ", answer: "Ohne Frage" },
  ]) as { mainEntity: { name: string }[] };
  assert.equal(data.mainEntity.length, 1);
  assert.equal(data.mainEntity[0].name, "Ab wann kann ich einchecken?");
});

test("an aggregate rating is only claimed when more than one guest said it", () => {
  assert.equal(buildAggregateRatingJsonLd(4.8, 1), undefined);
  assert.equal(buildAggregateRatingJsonLd(null, 10), undefined);
  assert.deepEqual(buildAggregateRatingJsonLd(4.8, 3), {
    "@type": "AggregateRating",
    ratingValue: 4.8,
    reviewCount: 3,
    bestRating: 5,
    worstRating: 1,
  });
});

test("the route link prefers the hotel's own map, then coordinates, then the address", () => {
  assert.equal(mapsDirectionsUrl({ mapUrl: "https://maps.example/hotel" }), "https://maps.example/hotel");
  // A non-https value from a settings field must never become an href.
  assert.equal(
    mapsDirectionsUrl({ mapUrl: "javascript:alert(1)", latitude: 47.39, longitude: 12.89 }),
    "https://www.google.com/maps/dir/?api=1&destination=47.39,12.89",
  );
  assert.equal(
    mapsDirectionsUrl({ addressLine: "Dorfstraße 1", postalCode: "5761", city: "Maria Alm", country: "AT" }),
    "https://www.google.com/maps/dir/?api=1&destination=Dorfstra%C3%9Fe%201%2C%205761%20Maria%20Alm%2C%20AT",
  );
  // Nothing configured → no button at all, rather than a link to nowhere.
  assert.equal(mapsDirectionsUrl({}), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// The demo tenant's seed
// ─────────────────────────────────────────────────────────────────────────────

test("the editorial seed stays tenant-safe, idempotent and fully translated", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync("supabase/migrations/20260920100000_demo_hotel_editorial_content.sql", "utf8");

  // The hotel is resolved from the demo user's membership, never pinned to a
  // UUID that only exists in one environment.
  assert.match(sql, /lower\(u\.email\) = 'demo@fures\.tech'/);
  assert.equal(/'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'/.test(sql), false);

  // Re-running must update in place, not duplicate the site's content.
  assert.match(sql, /on conflict \(hotel_id, kind, slug\) do update set/);
  // Merged into the existing JSONB, so hotel edits survive a re-run.
  assert.match(sql, /content = coalesce\(content, '\{\}'::jsonb\)/);

  // Every story line that carries German must carry English next to it: the
  // demo site publishes de + en, and a page that falls back mid-sentence reads
  // worse than one that is not offered in that language at all.
  const german = sql.match(/"de":"[^"]+"/g) ?? [];
  assert.ok(german.length > 60, `expected substantial German copy, found ${german.length}`);
  for (const [index, line] of sql.split("\n").entries()) {
    if (!line.includes('"de":')) continue;
    assert.ok(line.includes('"en":'), `line ${index + 1} has German without English: ${line.trim().slice(0, 80)}`);
  }
});
