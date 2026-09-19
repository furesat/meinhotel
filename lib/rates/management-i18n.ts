import type { AppLanguage } from "@/lib/i18n";

const de = {
  plans: {
    title: "Ratencodes",
    subtitle: "Verkaufspläne mit Verpflegungs- und Preistypen. Die Pläne können später im Buchungssystem und bei Google Hotel veröffentlicht werden.",
    sync: (count: number) => `Zimmerkategorien synchronisieren${count ? ` (${count} nicht verknüpft)` : " ✓"}`,
    name: "Name", code: "Code", mealCodeGoogle: "Verpflegungscode (Google)",
    boardType: "Verpflegungsart", rateType: "Preistyp", agency: "Agentur",
    agencySpecial: "Agentur (agenturspezifischer Tarif)", allChannels: "Allgemein – alle Kanäle",
    adultMeal: "Verpflegungszuschlag Erwachsene (€/Nacht)", childMeal: "Verpflegungszuschlag Kinder (€/Nacht)",
    adultExtra: "Erwachsenenzuschlag (€)", childExtra: "Kinderzuschlag (€)",
    refundable: "Erstattbar", create: "Preisplan anlegen", general: "Allgemein",
    board: "Verpflegung", rate: "Preistyp", inactive: "Inaktiv", mealCode: "Verpflegungscode",
    refund: "Erstattung", active: "Aktiv", save: "Speichern",
    empty: "Noch keine Preispläne vorhanden. Erstellen Sie oben einen Plan (z. B. BAR).",
    mealLabels: {
      RO: "RO · Nur Zimmer", BB: "BB · Frühstück", HB: "HB · Halbpension",
      FB: "FB · Vollpension", AI: "AI · All-inclusive",
    } as Record<string, string>,
  },
  calendar: {
    title: "Ratenkalender",
    subtitle: "Saison- und Zeitraumpreise: Übernachtungspreise und Verkaufsbeschränkungen pro Zimmertyp und Preisplan. Diese Werte können später für Buchungssystem und Google Hotel verwendet werden.",
    createRoomTypes: "Erstellen Sie zuerst Zimmertypen über „Zimmerkategorien synchronisieren“ unter Preispläne. ",
    createPlan: "Erstellen Sie mindestens einen Preisplan (z. B. BAR).",
    roomType: "Zimmertyp", plan: "Ratencode", start: "Beginn", end: "Ende (einschließlich)",
    nightlyPrice: "Preis pro Nacht", minStay: "Mindestaufenthalt (Nächte)",
    maxStay: "Maximalaufenthalt (Nächte)", closedArrival: "Anreise gesperrt",
    closedDeparture: "Abreise gesperrt", stopSell: "Verkauf stoppen",
    saveRange: "Zeitraum speichern", date: "Datum", price: "Preis",
    minimumMaximum: "Min./Max.", restrictions: "Einschränkungen",
    salesClosed: "Verkauf gesperrt", empty: "Ab heute sind keine zukünftigen Preise hinterlegt.",
  },
  children: {
    title: "Kinderpreise", allRooms: "Alle Zimmertypen", all: "Alle",
    valueCents: "Wert (Cent)", percent: "Prozent", freeLimit: "Anzahl Kinder kostenlos",
    addRule: "Regel hinzufügen", labels: {
      FREE: "Kostenlos", FIXED: "Festpreis", PERCENTAGE_OF_ADULT_EXTRA: "Prozent des Erwachsenenzuschlags",
      PERCENTAGE_OF_BASE_RATE: "Prozent des Grundpreises", MEAL_ONLY: "Nur Verpflegung",
    } as Record<string, string>,
  },
  age: {
    title: "Altersregeln", name: "Name", min: "Mindestalter", max: "Höchstalter",
    occupant: "Belegungsrelevant", adult: "Als Erwachsener zählen",
    add: "Altersgruppe hinzufügen", types: {
      infant: "Baby", child: "Kind", teen: "Jugendliche/r", adult: "Erwachsene/r",
    } as Record<string, string>,
  },
};
type RateManagementStrings = typeof de;
const en: RateManagementStrings = {
  plans: {
    title: "Rate Codes", subtitle: "Sellable plans linked to meal plans and rate types. The plans can later be published in the booking engine and Google Hotel.",
    sync: (count) => `Sync room categories${count ? ` (${count} unlinked)` : " ✓"}`,
    name: "Name", code: "Code", mealCodeGoogle: "Meal plan code (Google)",
    boardType: "Board type", rateType: "Rate type", agency: "Agency",
    agencySpecial: "Agency (agency-specific rates)", allChannels: "General – all channels",
    adultMeal: "Adult meal supplement (€/night)", childMeal: "Child meal supplement (€/night)",
    adultExtra: "Adult supplement (€)", childExtra: "Child supplement (€)",
    refundable: "Refundable", create: "Create rate plan", general: "General",
    board: "Board", rate: "Rate type", inactive: "Inactive", mealCode: "Meal plan code",
    refund: "Refundable", active: "Active", save: "Save",
    empty: "No rate plans yet. Create a plan above (e.g. BAR).",
    mealLabels: {
      RO: "RO · Room only", BB: "BB · Breakfast", HB: "HB · Half board",
      FB: "FB · Full board", AI: "AI · All-inclusive",
    },
  },
  calendar: {
    title: "Rate calendar",
    subtitle: "Seasonal and period pricing: nightly rates and sales restrictions by room type and rate plan. These values may later feed the booking engine and Google Hotel.",
    createRoomTypes: "First create room types using “Sync room categories” under Rate plans. ",
    createPlan: "Create at least one rate plan (e.g. BAR).",
    roomType: "Room type", plan: "Plan", start: "Start", end: "End (inclusive)",
    nightlyPrice: "Nightly rate", minStay: "Minimum stay (nights)",
    maxStay: "Maximum stay (nights)", closedArrival: "Closed to arrival",
    closedDeparture: "Closed to departure", stopSell: "Stop sell",
    saveRange: "Save period", date: "Date", price: "Rate",
    minimumMaximum: "Min./Max.", restrictions: "Restrictions",
    salesClosed: "Sales closed", empty: "No future rates recorded from today onward.",
  },
  children: {
    title: "Child pricing", allRooms: "All room types", all: "All",
    valueCents: "Value (cents)", percent: "Percent", freeLimit: "Free child limit",
    addRule: "Add rule", labels: {
      FREE: "Free", FIXED: "Fixed", PERCENTAGE_OF_ADULT_EXTRA: "Percentage of adult supplement",
      PERCENTAGE_OF_BASE_RATE: "Percentage of base rate", MEAL_ONLY: "Meal only",
    },
  },
  age: {
    title: "Age policy", name: "Name", min: "Min. age", max: "Max. age",
    occupant: "Counts toward occupancy", adult: "Counts as adult",
    add: "Add age band", types: {
      infant: "Infant", child: "Child", teen: "Teen", adult: "Adult",
    },
  },
};
const tr: RateManagementStrings = {
  plans: {
    title: "Fiyat Planları", subtitle: "Pansiyon ve fiyat tipi tanımlarına bağlı satış planları. Planlar ileride rezervasyon motorunda ve Google Hotel'de yayınlanabilir.",
    sync: (count) => `Oda kategorilerini eşitle${count ? ` (${count} bağlantısız)` : " ✓"}`,
    name: "Ad", code: "Kod", mealCodeGoogle: "Pansiyon kodu (Google)",
    boardType: "Pansiyon tanımı", rateType: "Fiyat tipi", agency: "Acente",
    agencySpecial: "Acente (acenteye özel fiyatlar)", allChannels: "Genel – tüm kanallar",
    adultMeal: "Yetişkin pansiyon eki (€/gece)", childMeal: "Çocuk pansiyon eki (€/gece)",
    adultExtra: "Yetişkin eki (€)", childExtra: "Çocuk eki (€)",
    refundable: "İade edilebilir", create: "Plan oluştur", general: "Genel",
    board: "Pansiyon", rate: "Fiyat tipi", inactive: "Pasif", mealCode: "Pansiyon kodu",
    refund: "İade", active: "Aktif", save: "Kaydet",
    empty: "Henüz fiyat planı yok. Yukarıdaki formdan ilk planı (ör. BAR) oluşturun.",
    mealLabels: {
      RO: "RO · Sadece oda", BB: "BB · Kahvaltı", HB: "HB · Yarım pansiyon",
      FB: "FB · Tam pansiyon", AI: "AI · Her şey dahil",
    },
  },
  calendar: {
    title: "Fiyat Takvimi",
    subtitle: "Sezon ve dönem fiyatları: oda tipi ve fiyat planı bazında gecelik fiyatlar ile satış kısıtlamaları. Bu değerler ileride rezervasyon motoru ve Google Hotel için kullanılabilir.",
    createRoomTypes: "Önce Fiyat Planları sayfasında “Oda kategorilerini eşitle” ile oda tiplerini oluşturun. ",
    createPlan: "Fiyat Planları sayfasından en az bir plan (ör. BAR) oluşturun.",
    roomType: "Oda tipi", plan: "Plan", start: "Başlangıç", end: "Bitiş (dahil)",
    nightlyPrice: "Gecelik fiyat", minStay: "Min. konaklama (gece)",
    maxStay: "Maks. konaklama (gece)", closedArrival: "Girişe kapalı",
    closedDeparture: "Çıkışa kapalı", stopSell: "Satışa kapat",
    saveRange: "Dönemi kaydet", date: "Tarih", price: "Fiyat",
    minimumMaximum: "Min./Maks.", restrictions: "Kısıt",
    salesClosed: "Satış kapalı", empty: "Bugünden ileriye kayıtlı fiyat yok.",
  },
  children: {
    title: "Çocuk Fiyatları", allRooms: "Tüm oda tipleri", all: "Tümü",
    valueCents: "Tutar (sent)", percent: "Yüzde", freeLimit: "Ücretsiz çocuk sınırı",
    addRule: "Kural ekle", labels: {
      FREE: "Ücretsiz", FIXED: "Sabit tutar", PERCENTAGE_OF_ADULT_EXTRA: "Yetişkin ek ücretinin yüzdesi",
      PERCENTAGE_OF_BASE_RATE: "Temel fiyatın yüzdesi", MEAL_ONLY: "Yalnızca pansiyon",
    },
  },
  age: {
    title: "Yaş Kuralları", name: "Ad", min: "En küçük yaş", max: "En büyük yaş",
    occupant: "Konaklayan sayısına dahil", adult: "Yetişkin say",
    add: "Yaş grubu ekle", types: {
      infant: "Bebek", child: "Çocuk", teen: "Genç", adult: "Yetişkin",
    },
  },
};

export const rateManagementStrings: Record<AppLanguage, RateManagementStrings> = { de, en, tr };
