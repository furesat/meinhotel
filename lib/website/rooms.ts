// Website room view models.
//
// Operational room data stays in the PMS (room_types: capacity, extra beds,
// active flag — the same rows the rate engine and availability use). The website
// only ADDS marketing content from website_room_content / website_media:
// marketing title, description, amenities, photos, SEO slug + metadata.
//
// No room data is duplicated: a hotel that adds a room type in the PMS gets a
// website room page immediately, with or without marketing content.

import { pickLocalized, pickLocalizedList, type LocalizedText, type WebsiteLocale } from "@/lib/website/locale";
import { toWebsiteImages, type WebsiteImage } from "@/lib/website/config";
import { localizeHotelTerm } from "@/lib/website/marketing-terms";

export type RoomTypeRow = {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  standard_occupancy?: number | null;
  max_adults?: number | null;
  max_children?: number | null;
  max_total?: number | null;
  allows_extra_bed?: boolean | null;
  extra_bed_price_cents?: number | null;
  active?: boolean | null;
};

export type RoomContentRow = {
  room_type_id: string;
  slug?: string | null;
  title?: unknown;
  description?: unknown;
  highlights?: unknown;
  amenities?: unknown;
  images?: unknown;
  size_sqm?: number | null;
  bed_setup?: string | null;
  view_label?: unknown;
  seo?: unknown;
  sort_order?: number | null;
  published?: boolean | null;
};

export type RoomMediaRow = {
  room_type_id?: string | null;
  url: string;
  alt?: unknown;
  caption?: unknown;
  width?: number | null;
  height?: number | null;
  sort_order?: number | null;
};

export type WebsiteRoom = {
  roomTypeId: string;
  slug: string;
  name: string;
  description: string;
  highlights: string[];
  amenities: string[];
  images: WebsiteImage[];
  sizeSqm: number | null;
  bedSetup: string | null;
  viewLabel: string | null;
  standardOccupancy: number;
  maxAdults: number;
  maxChildren: number;
  maxTotal: number;
  allowsExtraBed: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  sortOrder: number;
};

/** Sort key for room types without marketing content — they list last. */
const UNSORTED_ROOM_ORDER = 1_000_000;

const TRANSLITERATION: Record<string, string> = {
  ä: "ae", ö: "oe", ü: "ue", ß: "ss", ı: "i", ş: "s", ğ: "g", ç: "c", å: "a", ø: "o", æ: "ae",
};

/** URL-safe slug that survives German and Turkish characters. */
export function slugify(value: string): string {
  const mapped = value
    .toLowerCase()
    .replace(/[äöüßışğçåøæ]/g, (char) => TRANSLITERATION[char] ?? char)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  const slug = mapped
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug;
}

/** Make a slug unique inside one website (never across tenants — rooms are per hotel). */
function uniqueSlug(candidate: string, taken: Set<string>, fallback: string): string {
  const base = candidate || slugify(fallback) || "room";
  let slug = base;
  let counter = 2;
  while (taken.has(slug)) {
    slug = `${base}-${counter}`;
    counter += 1;
  }
  taken.add(slug);
  return slug;
}

/**
 * Room types the hotel really has rooms of. New hotels start with a full list of
 * room types; a guest must not be shown a suite that does not exist. While no
 * room is linked at all, the list stays as it is.
 */
export function roomTypesWithRooms<T extends Record<string, unknown>>(
  roomTypes: T[],
  categories: Record<string, unknown>[],
  rooms: Record<string, unknown>[],
): T[] {
  const typeOfCategory = new Map(categories.map((category) => [category.id, category.room_type_id]));
  const withRooms = new Set(rooms.map((room) => typeOfCategory.get(room.category_id)).filter(Boolean));
  return withRooms.size ? roomTypes.filter((type) => withRooms.has(type.id)) : roomTypes;
}

export function buildWebsiteRooms({
  roomTypes,
  content = [],
  media = [],
  locale,
  defaultLocale,
}: {
  roomTypes: RoomTypeRow[];
  content?: RoomContentRow[];
  media?: RoomMediaRow[];
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
}): WebsiteRoom[] {
  const options = { defaultLocale };
  const contentByRoom = new Map(content.map((row) => [row.room_type_id, row]));
  const mediaByRoom = new Map<string, RoomMediaRow[]>();
  for (const row of media) {
    if (!row.room_type_id || !row.url) continue;
    const list = mediaByRoom.get(row.room_type_id) ?? [];
    list.push(row);
    mediaByRoom.set(row.room_type_id, list);
  }

  const taken = new Set<string>();
  const rooms = roomTypes
    .filter((roomType) => roomType.active !== false)
    .filter((roomType) => contentByRoom.get(roomType.id)?.published !== false)
    .map((roomType): WebsiteRoom => {
      const marketing = contentByRoom.get(roomType.id);
      const name = pickLocalized(marketing?.title as LocalizedText, locale, { ...options, fallback: roomType.name });
      const seo = (marketing?.seo ?? {}) as Record<string, unknown>;
      const roomMedia = (mediaByRoom.get(roomType.id) ?? [])
        .slice()
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((row) => ({
          url: row.url,
          alt: (row.alt ?? null) as LocalizedText,
          caption: (row.caption ?? null) as LocalizedText,
          width: row.width ?? null,
          height: row.height ?? null,
        }));
      return {
        roomTypeId: roomType.id,
        slug: uniqueSlug(slugify(marketing?.slug ?? "") || slugify(name), taken, roomType.name),
        name,
        description: pickLocalized(marketing?.description as LocalizedText, locale, {
          ...options,
          fallback: roomType.description ?? "",
        }),
        highlights: pickLocalizedList(marketing?.highlights, locale, options),
        amenities: pickLocalizedList(marketing?.amenities, locale, options),
        images: [...toWebsiteImages(marketing?.images), ...roomMedia],
        sizeSqm: marketing?.size_sqm ?? null,
        bedSetup: marketing?.bed_setup ? localizeHotelTerm(marketing.bed_setup, locale) : null,
        viewLabel: pickLocalized(marketing?.view_label as LocalizedText, locale, options) || null,
        standardOccupancy: Math.max(1, Number(roomType.standard_occupancy ?? 2)),
        maxAdults: Math.max(1, Number(roomType.max_adults ?? 2)),
        maxChildren: Math.max(0, Number(roomType.max_children ?? 0)),
        maxTotal: Math.max(1, Number(roomType.max_total ?? 2)),
        allowsExtraBed: roomType.allows_extra_bed === true,
        seoTitle: pickLocalized(seo.title as LocalizedText, locale, options) || null,
        seoDescription: pickLocalized(seo.description as LocalizedText, locale, options) || null,
        // Rooms the hotel has curated (any website_room_content row) keep their
        // configured order; everything else follows, alphabetically.
        sortOrder: marketing?.sort_order ?? UNSORTED_ROOM_ORDER,
      };
    });

  return rooms.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export function findRoomBySlug(rooms: WebsiteRoom[], slug: string): WebsiteRoom | null {
  const wanted = slug.toLowerCase();
  return rooms.find((room) => room.slug === wanted) ?? null;
}

export function findRoomByTypeId(rooms: WebsiteRoom[], roomTypeId: string): WebsiteRoom | null {
  return rooms.find((room) => room.roomTypeId === roomTypeId) ?? null;
}
