// One renderer for the chapter pages: Wellness, Kulinarik, Sommer, Winter.
//
// They are the same page with different content — an opening image, a short
// philosophy, then the individual parts (pools, saunas, courses, activities)
// told one after another with the picture alternating sides. Writing them as
// one component keeps the four pages consistent by construction; a change to
// the rhythm changes all of them.

import { ClosingCta, ExperienceGrid, Hero, SplitChapter } from "@/components/website/sections";
import { Section } from "@/components/website/ui";
import type { ArtworkScene } from "@/components/website/artwork";
import type { ResolvedStory } from "@/lib/website/stories";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import type { SectionTone } from "@/components/website/ui";
import type { WebsiteImage } from "@/lib/website/config";

export function ChapterPage({
  heroImage,
  heroKicker,
  heroHeadline,
  heroSubline,
  heroScene = "water",
  fallbackLabel,
  intro,
  chapters,
  extras,
  extrasHeadline,
  extrasEyebrow,
  dict,
  bookHref,
  closingHeadline,
  closingImage,
  roomsHref,
  tone = "paper",
}: {
  heroImage?: WebsiteImage | null;
  heroKicker?: string;
  heroHeadline: string;
  heroSubline?: string;
  heroScene?: ArtworkScene;
  fallbackLabel?: string;
  intro?: string;
  /** The parts of this chapter, rendered alternating left/right. */
  chapters: ResolvedStory[];
  /** Related experiences shown as a grid underneath (used by the seasons). */
  extras?: ResolvedStory[];
  extrasHeadline?: string;
  extrasEyebrow?: string;
  dict: WebsiteDictionary;
  bookHref: string;
  closingHeadline: string;
  closingImage?: WebsiteImage | null;
  roomsHref?: string;
  tone?: SectionTone;
}) {
  return (
    <>
      <Hero
        image={heroImage}
        kicker={heroKicker}
        headline={heroHeadline}
        subline={heroSubline}
        fallbackLabel={fallbackLabel}
        scene={heroScene}
        height="short"
      />

      {intro ? (
        <Section tone={tone} width="normal">
          <div data-reveal className="website-prose mx-auto max-w-2xl text-center text-[var(--w-muted)]">
            {intro.split(/\n{2,}/).map((paragraph, index) => (
              <p key={index} className="w-lead">
                {paragraph}
              </p>
            ))}
          </div>
        </Section>
      ) : null}

      {chapters.map((chapter, index) => (
        <SplitChapter
          key={chapter.id}
          eyebrow={chapter.subtitle}
          headline={chapter.title}
          body={chapter.body}
          labels={chapter.bullets}
          image={chapter.imageUrl}
          // Alternate sides and alternate surface, so five chapters in a row
          // read as a rhythm instead of a list.
          reverse={index % 2 === 1}
          tone={index % 2 === 1 ? "surface" : "paper"}
          scene={heroScene}
          fallbackLabel={chapter.title}
        />
      ))}

      {extras?.length ? (
        <ExperienceGrid
          eyebrow={extrasEyebrow}
          headline={extrasHeadline ?? dict.editorial.experiencesTitle}
          experiences={extras}
          tone="surface"
        />
      ) : null}

      <ClosingCta
        headline={closingHeadline}
        image={closingImage}
        primary={{ href: bookHref, label: dict.editorial.finalCta }}
        secondary={roomsHref ? { href: roomsHref, label: dict.editorial.discoverRooms } : undefined}
      />
    </>
  );
}
