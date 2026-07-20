// Shared natural-language reservation search. The Reservations Center's smart
// search box AND the server-side "Sunucuda ara" action both parse queries with
// THIS module, so a phrase like "bugün giriş yapan VIP" resolves identically on
// both sides — there is exactly one phrase dictionary.

import type { FilterableReservationRow } from "@/lib/front-office/reservation-filters";

export function reservationStatusLabel(status: string): string {
  switch (status) {
    case "inquiry": return "Bekleyen";
    case "confirmed": return "Onaylı";
    case "checked_in": return "Konaklayan";
    case "checked_out": return "Çıkış Yapıldı";
    case "cancelled": return "İptal";
    case "no_show": return "No-Show";
    default: return status;
  }
}

type Matcher = {
  ph: string[];
  label: string;
  test: (r: FilterableReservationRow, today: string) => boolean;
};

const MATCHERS: Matcher[] = [
  { ph: ["bekleyen giriş", "bekleyen giris"], label: "Bekleyen Giriş", test: (r, t) => r.status === "confirmed" && r.checkIn <= t },
  { ph: ["bekleyen çıkış", "bekleyen cikis"], label: "Bekleyen Çıkış", test: (r, t) => r.status === "checked_in" && r.checkOut === t },
  { ph: ["bugün giriş", "bugun giris", "bugün gelen", "bugun gelen"], label: "Bugün Giriş", test: (r, t) => r.checkIn === t },
  { ph: ["bugün çıkış", "bugun cikis", "bugün giden", "bugun giden"], label: "Bugün Çıkış", test: (r, t) => r.checkOut === t },
  { ph: ["açık bakiye", "acik bakiye", "bakiyeli", "bakiye", "borç", "borc"], label: "Açık Bakiye", test: (r) => r.balanceCents > 0 },
  { ph: ["konaklayan", "içeride", "iceride", "in house", "inhouse"], label: "Konaklayan", test: (r) => r.status === "checked_in" },
  { ph: ["no-show", "no show", "noshow", "gelmedi"], label: "No-Show", test: (r) => r.status === "no_show" },
  { ph: ["yaklaşan", "yaklasan", "gelecek"], label: "Yaklaşan", test: (r, t) => r.status === "confirmed" && r.checkIn > t },
  { ph: ["iptal", "storno"], label: "İptal", test: (r) => r.status === "cancelled" },
  { ph: ["onaylı", "onayli"], label: "Onaylı", test: (r) => r.status === "confirmed" },
  { ph: ["çıkış yapan", "cikis yapan", "çıkmış", "cikmis"], label: "Çıkış Yapıldı", test: (r) => r.status === "checked_out" },
  { ph: ["vip"], label: "VIP", test: (r) => r.vip },
  { ph: ["suite", "süit", "suit"], label: "Suite", test: (r) => /suİ?it|suite|süit/i.test(r.roomType ?? "") },
  { ph: ["deluxe", "dlx"], label: "Deluxe", test: (r) => /deluxe|dlx/i.test(r.roomType ?? "") },
  { ph: ["standart", "std"], label: "Standart", test: (r) => /standart|std/i.test(r.roomType ?? "") },
  { ph: ["aile"], label: "Aile", test: (r) => /aile/i.test(r.roomType ?? "") },
  { ph: ["booking"], label: "Booking", test: (r) => /booking/i.test(r.channel) },
  { ph: ["expedia"], label: "Expedia", test: (r) => /expedia/i.test(r.channel) },
  { ph: ["direkt"], label: "Direkt", test: (r) => /direkt/i.test(r.channel) },
  { ph: ["acente", "ajans"], label: "Acente", test: (r) => /acente|ajans/i.test(r.channel) },
  { ph: ["kara liste", "karaliste"], label: "Kara Liste", test: (r) => r.blacklist },
  { ph: ["çocuklu", "cocuklu", "çocuk", "cocuk"], label: "Çocuklu", test: (r) => r.children > 0 },
];

const STOP: Record<string, 1> = {
  açık: 1, acik: 1, olan: 1, olanlar: 1, ve: 1, ile: 1, için: 1, icin: 1, yapan: 1,
  misafir: 1, misafirler: 1, rezervasyon: 1, rezervasyonlar: 1, oda: 1, odası: 1,
  odasi: 1, tüm: 1, tum: 1, gelen: 1, bu: 1, kişi: 1, kisi: 1,
};

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type ParsedReservationQuery = {
  tokens: { label: string; phrase: string }[];
  free: string;
  predicate: (row: FilterableReservationRow, today: string) => boolean;
};

/** Parse a natural-language query into recognized phrase tokens + remaining
 *  free-text words. The predicate ANDs every recognized phrase and matches the
 *  free text against guest/room/id/email/phone/status label/room type/channel. */
export function parseReservationQuery(query: string): ParsedReservationQuery {
  let res = " " + (query || "").toLowerCase().replace(/\s+/g, " ").trim() + " ";
  const flat: { label: string; phrase: string; test: Matcher["test"] }[] = [];
  MATCHERS.forEach((m) => m.ph.forEach((p) => flat.push({ label: m.label, phrase: p, test: m.test })));
  flat.sort((a, b) => b.phrase.length - a.phrase.length);
  const tokens: { label: string; phrase: string }[] = [];
  const tests: Matcher["test"][] = [];
  const seen: Record<string, boolean> = {};
  for (const f of flat) {
    const re = new RegExp("(^|\\s)" + escapeRegExp(f.phrase) + "(?=\\s|$)", "i");
    if (re.test(res)) {
      res = res.replace(new RegExp("(^|\\s)" + escapeRegExp(f.phrase) + "(?=\\s|$)", "ig"), " ");
      if (!seen[f.label]) {
        seen[f.label] = true;
        tokens.push({ label: f.label, phrase: f.phrase });
      }
      tests.push(f.test);
    }
  }
  const free = res.replace(/\s+/g, " ").trim();
  const words = (free ? free.split(" ") : []).filter((w) => !STOP[w]);
  const predicate = (r: FilterableReservationRow, today: string) => {
    if (!tests.every((t) => t(r, today))) return false;
    if (words.length) {
      const hay = (
        r.guest + " " + (r.roomNumber ?? "") + " " + r.id + " " + r.email + " " + r.phone + " " +
        reservationStatusLabel(r.status) + " " + (r.roomType ?? "") + " " + r.channel
      ).toLowerCase();
      if (!words.every((w) => hay.indexOf(w) >= 0)) return false;
    }
    return true;
  };
  return { tokens, free: words.join(" "), predicate };
}
