import test from "node:test";
import assert from "node:assert/strict";
import { buildWebsiteRooms, findRoomBySlug, findRoomByTypeId, roomTypesWithRooms, slugify } from "../lib/website/rooms";
import { capacityText, getWebsiteDictionary } from "../lib/website/i18n";

const ROOM_TYPES = [
  { id: "rt-1", name: "Deluxe Doppelzimmer", standard_occupancy: 2, max_adults: 3, max_children: 2, max_total: 4, allows_extra_bed: true, active: true, description: "PMS description" },
  { id: "rt-2", name: "Deniz Manzaralı Süit", standard_occupancy: 2, max_adults: 2, max_children: 1, max_total: 3, active: true },
  { id: "rt-3", name: "Inaktiv", active: false },
];

test("slugs survive German and Turkish characters", () => {
  assert.equal(slugify("Deluxe Doppelzimmer"), "deluxe-doppelzimmer");
  assert.equal(slugify("Größe & Aussicht"), "groesse-aussicht");
  assert.equal(slugify("Deniz Manzaralı Süit"), "deniz-manzarali-sueit");
  assert.equal(slugify("  ---  "), "");
});

test("PMS room types drive the website; marketing content only enriches them", () => {
  const rooms = buildWebsiteRooms({
    roomTypes: ROOM_TYPES,
    content: [
      {
        room_type_id: "rt-1",
        slug: "deluxe-double",
        title: { de: "Deluxe Doppelzimmer", en: "Deluxe Double Room" },
        description: { en: "Marketing copy" },
        amenities: [{ en: "Balcony" }, "WiFi"],
        highlights: [{ en: "Sea view" }],
        images: [{ url: "https://cdn.example/a.jpg", alt: { en: "Room" } }],
        size_sqm: 32,
        bed_setup: "King",
        seo: { title: { en: "Deluxe Double | Hotel" }, description: { en: "Book the deluxe double" } },
        sort_order: 1,
      },
    ],
    media: [{ room_type_id: "rt-1", url: "https://cdn.example/b.jpg", sort_order: 2 }],
    locale: "en",
    defaultLocale: "de",
  });

  assert.deepEqual(rooms.map((room) => room.roomTypeId), ["rt-1", "rt-2"]); // inactive type excluded
  const deluxe = rooms[0];
  assert.equal(deluxe.slug, "deluxe-double");
  assert.equal(deluxe.name, "Deluxe Double Room");
  assert.equal(deluxe.description, "Marketing copy");
  assert.deepEqual(deluxe.amenities, ["Balcony", "WiFi"]);
  assert.deepEqual(deluxe.highlights, ["Sea view"]);
  assert.deepEqual(deluxe.images.map((image) => image.url), ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"]);
  assert.equal(deluxe.sizeSqm, 32);
  assert.equal(deluxe.maxTotal, 4); // operational capacity still comes from the PMS
  assert.equal(deluxe.allowsExtraBed, true);
  assert.equal(deluxe.seoTitle, "Deluxe Double | Hotel");

  // Without marketing content the PMS name and description are used as-is.
  assert.equal(rooms[1].name, "Deniz Manzaralı Süit");
  assert.equal(rooms[1].slug, "deniz-manzarali-sueit");
});

test("room slugs are unique within a website even when names collide", () => {
  const rooms = buildWebsiteRooms({
    roomTypes: [
      { id: "a", name: "Suite", active: true },
      { id: "b", name: "Suite", active: true },
      { id: "c", name: "Suite", active: true },
    ],
    locale: "de",
    defaultLocale: "de",
  });
  assert.deepEqual(rooms.map((room) => room.slug), ["suite", "suite-2", "suite-3"]);
  assert.equal(findRoomBySlug(rooms, "suite-2")?.roomTypeId, "b");
  assert.equal(findRoomBySlug(rooms, "missing"), null);
  assert.equal(findRoomByTypeId(rooms, "c")?.slug, "suite-3");
});

test("unpublished marketing content hides a room from the website only", () => {
  const rooms = buildWebsiteRooms({
    roomTypes: ROOM_TYPES,
    content: [{ room_type_id: "rt-1", published: false }],
    locale: "de",
    defaultLocale: "de",
  });
  assert.deepEqual(rooms.map((room) => room.roomTypeId), ["rt-2"]);
});

test("localized bed setup stays readable in every published locale", () => {
  const create = (locale: "de" | "en" | "tr") =>
    buildWebsiteRooms({
      roomTypes: [{ id: "rt-1", name: "Alpin Doppelzimmer", active: true }],
      content: [{
        room_type_id: "rt-1",
        title: { de: "Alpin Doppelzimmer", en: "Alpine Double Room", tr: "Alpin Çift Kişilik Oda" },
        bed_setup: "Doppelbett 180 × 200",
      }],
      locale,
      defaultLocale: "de",
    })[0];
  assert.equal(create("de").bedSetup, "Doppelbett 180 × 200");
  assert.equal(create("en").bedSetup, "Double bed 180 × 200");
  assert.equal(create("tr").bedSetup, "Çift kişilik yatak 180 × 200");
});

test("the website only lists room types the hotel has rooms of", () => {
  const types = [{ id: "double" }, { id: "suite" }];
  const categories = [{ id: "c1", room_type_id: "double" }, { id: "c2", room_type_id: "suite" }];
  assert.deepEqual(roomTypesWithRooms(types, categories, [{ category_id: "c1" }]).map((type) => type.id), ["double"]);
  // Nothing linked yet: keep the list instead of showing an empty page.
  assert.equal(roomTypesWithRooms(types, categories, []).length, 2);
});

test("a single room is described for one guest", () => {
  assert.equal(capacityText(getWebsiteDictionary("de"), 1), "für 1 Gast");
  assert.equal(capacityText(getWebsiteDictionary("de"), 3), "bis zu 3 Gäste");
});

test("website texts make no price or cancellation promise the hotel did not give", () => {
  for (const locale of ["de", "en", "tr"] as const) {
    assert.doesNotMatch(JSON.stringify(getWebsiteDictionary(locale)), /Bestpreis|besten Preis|best (rate|price)|en iyi fiyat|Kostenlose Stornierung|Free cancellation|Ücretsiz iptal/i);
  }
});
