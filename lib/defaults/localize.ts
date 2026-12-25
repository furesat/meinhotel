import type { CountryDefaults } from "@/lib/defaults/master-data";

// The country pack in lib/defaults/master-data.ts is written in English (codes
// and names). A hotel sees these names on every screen and on the guest's
// invoice, so they are stored in the hotel's own language when it is created.

export type DefaultsLanguage = "de" | "en" | "tr";

const GERMAN_SPEAKING = new Set(["AT", "DE", "CH", "LI"]);

export function defaultsLanguage(country?: string | null): DefaultsLanguage {
  const code = (country ?? "").trim().toUpperCase();
  if (!code || GERMAN_SPEAKING.has(code)) return "de";
  return code === "TR" ? "tr" : "en";
}

type Names = { de: string; tr: string };

const NAMES: Record<string, Names> = {
  // departments & revenue codes
  "Front Office": { de: "Rezeption", tr: "Resepsiyon" },
  Accommodation: { de: "Logis", tr: "Konaklama" },
  Breakfast: { de: "Frühstück", tr: "Kahvaltı" },
  Spa: { de: "Wellness", tr: "Spa" },
  "Mini Bar": { de: "Minibar", tr: "Minibar" },
  Laundry: { de: "Wäscherei", tr: "Çamaşırhane" },
  Parking: { de: "Parken", tr: "Otopark" },
  "Late Checkout": { de: "Späte Abreise", tr: "Geç çıkış" },
  Conference: { de: "Seminar", tr: "Toplantı" },
  Housekeeping: { de: "Housekeeping", tr: "Kat hizmetleri" },
  Other: { de: "Sonstiges", tr: "Diğer" },
  Room: { de: "Zimmer", tr: "Oda" },
  "City Tax": { de: "Ortstaxe", tr: "Şehir vergisi" },
  // products
  Water: { de: "Mineralwasser", tr: "Su" },
  Coffee: { de: "Kaffee", tr: "Kahve" },
  Tea: { de: "Tee", tr: "Çay" },
  "Soft Drink": { de: "Alkoholfreies Getränk", tr: "Alkolsüz içecek" },
  Beer: { de: "Bier", tr: "Bira" },
  Wine: { de: "Wein (Glas)", tr: "Şarap (kadeh)" },
  "Local Beer": { de: "Hausbier", tr: "Yerli Bira" },
  "Premium Beer": { de: "Premium-Bier", tr: "Premium Bira" },
  "Red Wine by the Glass": { de: "Rotwein im Glas", tr: "Kadeh Şarap (Kırmızı)" },
  "White Wine by the Glass": { de: "Weißwein im Glas", tr: "Kadeh Şarap (Beyaz)" },
  "Rosé Wine by the Glass": { de: "Roséwein im Glas", tr: "Kadeh Şarap (Roze)" },
  "Prosecco by the Glass": { de: "Prosecco im Glas", tr: "Prosecco Kadeh" },
  "Craft IPA": { de: "Craft IPA", tr: "El Yapımı IPA" },
  "Turkish Coffee": { de: "Türkischer Kaffee", tr: "Türk Kahvesi" },
  "Raspberry Cheesecake": { de: "Cheesecake mit Himbeere", tr: "Cheesecake (Frambuazlı)" },
  "Chocolate Soufflé": { de: "Schokoladensoufflé", tr: "Çikolatalı Sufle" },
  "Mixed Nuts": { de: "Nussmischung", tr: "Karışık Kuruyemiş" },
  "Cheese Plate": { de: "Käseplatte", tr: "Peynir Tabağı" },
  "Olive Plate": { de: "Oliventeller", tr: "Zeytin Tabağı" },
  "Single Malt Whisky": { de: "Single Malt Whisky", tr: "Single Malt Viski" },
  "Premium Gin & Tonic": { de: "Premium Gin Tonic", tr: "Premium Cin Tonik" },
  "Champagne by the Glass": { de: "Champagner im Glas", tr: "Şampanya Kadeh" },
  Cognac: { de: "Cognac", tr: "Konyak" },
  "Mineral Water (750 ml)": { de: "Mineralwasser (750 ml)", tr: "Mineral Su (750 ml)" },
  Cola: { de: "Cola", tr: "Kola" },
  "Fresh Orange Juice": { de: "Frischer Orangensaft", tr: "Taze Portakal Suyu" },
  "Homemade Lemonade": { de: "Hausgemachte Limonade", tr: "Ev Yapımı Limonata" },
  Lunch: { de: "Mittagessen", tr: "Öğle yemeği" },
  Dinner: { de: "Abendessen", tr: "Akşam yemeği" },
  "Room Service": { de: "Zimmerservice", tr: "Oda servisi" },
  Massage: { de: "Massage", tr: "Masaj" },
  "Parking Day": { de: "Parkplatz (Tag)", tr: "Otopark (gün)" },
  "Parking Night": { de: "Parkplatz (Nacht)", tr: "Otopark (gece)" },
  Shirt: { de: "Hemd", tr: "Gömlek" },
  Dress: { de: "Kleid", tr: "Elbise" },
  Suit: { de: "Anzug", tr: "Takım elbise" },
  "Extra Bed": { de: "Zustellbett", tr: "İlave yatak" },
  "Baby Bed": { de: "Babybett", tr: "Bebek yatağı" },
  "Airport Transfer": { de: "Flughafentransfer", tr: "Havalimanı transferi" },
  // board, rate types and plans
  "Room Only": { de: "Nur Übernachtung", tr: "Sadece oda" },
  "Bed & Breakfast": { de: "Übernachtung mit Frühstück", tr: "Oda kahvaltı" },
  "Half Board": { de: "Halbpension", tr: "Yarım pansiyon" },
  "Full Board": { de: "Vollpension", tr: "Tam pansiyon" },
  "Standard Rate": { de: "Standardpreis", tr: "Standart fiyat" },
  "Non-Refundable": { de: "Nicht erstattbar", tr: "İade edilmez" },
  "Corporate Rate": { de: "Firmenpreis", tr: "Kurumsal fiyat" },
  // payment methods
  Cash: { de: "Bar", tr: "Nakit" },
  "Debit Card": { de: "Bankomatkarte", tr: "Banka kartı" },
  "Bank Transfer": { de: "Überweisung", tr: "Havale" },
  "Online Payment": { de: "Online-Zahlung", tr: "Online ödeme" },
  Invoice: { de: "Rechnung", tr: "Fatura" },
  Voucher: { de: "Gutschein", tr: "Hediye çeki" },
  "Company Account": { de: "Firmenkonto", tr: "Şirket hesabı" },
  // room types and age bands
  Single: { de: "Einzelzimmer", tr: "Tek kişilik" },
  Double: { de: "Doppelzimmer", tr: "Çift kişilik" },
  Twin: { de: "Zweibettzimmer", tr: "İki yataklı" },
  Triple: { de: "Dreibettzimmer", tr: "Üç kişilik" },
  Suite: { de: "Suite", tr: "Süit" },
  "Family Room": { de: "Familienzimmer", tr: "Aile odası" },
  Infant: { de: "Kleinkind", tr: "Bebek" },
  Child: { de: "Kind", tr: "Çocuk" },
  Teen: { de: "Jugendlich", tr: "Genç" },
  Adult: { de: "Erwachsen", tr: "Yetişkin" },
  // reservation classification
  Domestic: { de: "Inland", tr: "Yurt içi" },
  Europe: { de: "Europa", tr: "Avrupa" },
  International: { de: "International", tr: "Uluslararası" },
  Leisure: { de: "Urlaub", tr: "Tatil" },
  Corporate: { de: "Firmen", tr: "Kurumsal" },
  Groups: { de: "Gruppen", tr: "Gruplar" },
  "Leisure FIT": { de: "Individualreisende", tr: "Bireysel tatil" },
  "Leisure Package": { de: "Pauschale", tr: "Paket tatil" },
  Government: { de: "Behörde", tr: "Kamu" },
  "Tour Group": { de: "Reisegruppe", tr: "Tur grubu" },
  MICE: { de: "Tagung & Event", tr: "Toplantı ve etkinlik" },
  Direct: { de: "Direkt", tr: "Doğrudan" },
  Phone: { de: "Telefon", tr: "Telefon" },
  Email: { de: "E-Mail", tr: "E-posta" },
  "Walk-in": { de: "Ohne Voranmeldung", tr: "Kapıdan gelen" },
  OTA: { de: "Buchungsportal (OTA)", tr: "Online acente (OTA)" },
  "Travel Agency": { de: "Reisebüro", tr: "Acente" },
  "Guest request": { de: "Gästewunsch", tr: "Misafir isteği" },
  "No-show": { de: "Nicht angereist (No-Show)", tr: "Gelmedi (No-Show)" },
  Overbooking: { de: "Überbuchung", tr: "Fazla rezervasyon" },
  Maintenance: { de: "Wartung", tr: "Bakım" },
  Complimentary: { de: "Aufmerksamkeit des Hauses", tr: "İkram" },
  Availability: { de: "Verfügbarkeit", tr: "Müsaitlik" },
  "Room not ready": { de: "Zimmer nicht fertig", tr: "Oda hazır değil" },
  Loyalty: { de: "Stammgast", tr: "Sadakat" },
  Flexible: { de: "Flexibel", tr: "Esnek" },
  "7 days before arrival": { de: "7 Tage vor Anreise", tr: "Varıştan 7 gün önce" },
  "Non-refundable": { de: "Nicht erstattbar", tr: "İade edilmez" },
};

export function localizeDefaultName(name: string, language: DefaultsLanguage): string {
  return language === "en" ? name : (NAMES[name]?.[language] ?? name);
}

const SPELLINGS = new Map<string, Set<string>>();
for (const [en, names] of Object.entries(NAMES)) {
  for (const spelling of [en, names.de, names.tr]) {
    const known = SPELLINGS.get(spelling) ?? new Set([spelling]);
    for (const other of [en, names.de, names.tr]) known.add(other);
    SPELLINGS.set(spelling, known);
  }
}

/**
 * Every spelling a default name may already be stored under, whatever language
 * it is given in. Tables without a code column are matched by name; without the
 * aliases, reloading the defaults into an older hotel would add "Kind" next to
 * its existing "Child".
 */
export function defaultNameAliases(name: string): string[] {
  return [...(SPELLINGS.get(name) ?? [name])];
}

/** The pack with every user-facing name in the given language; codes and links stay as they are. */
export function localizeDefaults(pack: CountryDefaults, language: DefaultsLanguage): CountryDefaults {
  const t = <T extends { name: string }>(rows: T[]): T[] => rows.map((row) => ({ ...row, name: localizeDefaultName(row.name, language) }));
  return {
    ...pack,
    departments: t(pack.departments),
    revenueCodes: t(pack.revenueCodes),
    products: t(pack.products),
    boardTypes: t(pack.boardTypes),
    rateTypes: t(pack.rateTypes),
    ratePlans: t(pack.ratePlans),
    roomTypes: t(pack.roomTypes),
    ageBands: t(pack.ageBands),
    paymentMethods: t(pack.paymentMethods),
    markets: t(pack.markets),
    segmentGroups: t(pack.segmentGroups),
    segments: t(pack.segments).map((segment) => ({ ...segment, groupName: localizeDefaultName(segment.groupName, language) })),
    sourceCodes: t(pack.sourceCodes),
    reasons: t(pack.reasons),
    cancellationRules: t(pack.cancellationRules),
  };
}
