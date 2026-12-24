import type { AppLanguage } from "@/lib/i18n";

export type RateNoticeCode = "saved" | "pricesCreated";
export type RateErrorCode =
  | "invalid" | "notAllowed" | "failed" | "duplicateCode" | "ageOverlap" | "dateOrder" | "rangeTooLong" | "noPrice";

const de = {
  hub: {
    title: "Preise",
    subtitle: "Tagespreise, Ratencodes, Altersgruppen und Kinderpreise des Hauses.",
    calendar: "Preise pro Nacht und Zeitraum, Mindestaufenthalt, Verkaufssperren",
    plans: "Verkaufspläne mit Verpflegung, z. B. Frühstück oder Halbpension",
    age: "Ab welchem Alter ein Gast als Kind oder Erwachsener zählt",
    children: "Ermäßigungen und Festpreise für Kinder",
    back: "Alle Preisbereiche",
  },
  messages: {
    saved: "Gespeichert.",
    pricesCreated: "Preise für die nächsten 12 Monate sind eingetragen. Saisonen können Sie unten anpassen.",
  } as Record<RateNoticeCode, string>,
  errors: {
    invalid: "Bitte die Angaben prüfen. Ein Feld fehlt oder ist ungültig.",
    notAllowed: "Preise können nur Inhaber und Manager ändern.",
    failed: "Das hat nicht geklappt. Bitte noch einmal versuchen.",
    duplicateCode: "Diesen Ratencode gibt es schon.",
    ageOverlap: "Diese Altersgruppe überschneidet sich mit einer vorhandenen.",
    dateOrder: "Das Ende liegt vor dem Beginn.",
    rangeTooLong: "Bitte höchstens zwei Jahre auf einmal eintragen.",
    noPrice: "Bitte mindestens einen Preis eintragen.",
  } as Record<RateErrorCode, string>,
  starting: {
    title: "Erste Preise eintragen",
    hint: "Ein Preis pro Nacht und Zimmerkategorie genügt. Er gilt ab heute für 12 Monate und erscheint sofort in Reservierungen und Online-Buchung.",
    submit: "Preise für 12 Monate eintragen",
    noCategories: "Legen Sie zuerst Zimmerkategorien und Zimmer an.",
    toRooms: "Zu den Zimmern",
  },
  plans: {
    title: "Ratencodes",
    subtitle: "Verkaufspläne mit Verpflegungs- und Preistypen. Aktive Pläne sind online buchbar, sobald Preise eingetragen sind.",
    sync: (count: number) => `Zimmertypen synchronisieren${count ? ` (${count} nicht verknüpft)` : " ✓"}`,
    name: "Name", code: "Code", mealCodeGoogle: "Verpflegungscode (Google)",
    boardType: "Verpflegungsart", rateType: "Preistyp", agency: "Agentur",
    agencySpecial: "Agentur (agenturspezifischer Tarif)", allChannels: "Allgemein – alle Kanäle",
    adultMeal: "Verpflegungszuschlag Erwachsene (€/Nacht)", childMeal: "Verpflegungszuschlag Kinder (€/Nacht)",
    adultExtra: "Erwachsenenzuschlag (€)", childExtra: "Kinderzuschlag (€)",
    refundable: "Erstattbar", create: "Ratencode anlegen", general: "Allgemein",
    board: "Verpflegung", rate: "Preistyp", inactive: "Inaktiv", mealCode: "Verpflegungscode",
    refund: "Erstattung", active: "Aktiv", save: "Speichern",
    empty: "Noch keine Ratencodes vorhanden. Erstellen Sie oben einen Plan (z. B. BAR).",
    mealLabels: {
      RO: "RO · Nur Zimmer", BB: "BB · Frühstück", HB: "HB · Halbpension",
      FB: "FB · Vollpension", AI: "AI · All-inclusive",
    } as Record<string, string>,
  },
  calendar: {
    title: "Ratenkalender",
    subtitle: "Saison- und Zeitraumpreise: Übernachtungspreise und Verkaufsbeschränkungen pro Zimmertyp und Ratencode. Reservierungen und Online-Buchung rechnen mit diesen Preisen.",
    createRoomTypes: "Erstellen Sie zuerst Zimmertypen über „Zimmertypen synchronisieren“ unter Ratencodes. ",
    createPlan: "Erstellen Sie mindestens einen Ratencode (z. B. BAR).",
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
  hub: {
    title: "Rates",
    subtitle: "The hotel's daily prices, rate codes, age groups and child prices.",
    calendar: "Prices per night and period, minimum stay, sales stops",
    plans: "Sellable plans with their board, e.g. breakfast or half board",
    age: "From which age a guest counts as a child or an adult",
    children: "Reductions and fixed prices for children",
    back: "All rate screens",
  },
  messages: {
    saved: "Saved.",
    pricesCreated: "Prices for the next 12 months are in. You can adjust seasons below.",
  },
  errors: {
    invalid: "Please check your entries. A field is missing or not valid.",
    notAllowed: "Only owners and managers can change prices.",
    failed: "That did not work. Please try again.",
    duplicateCode: "This rate code already exists.",
    ageOverlap: "This age group overlaps with an existing one.",
    dateOrder: "The end is before the start.",
    rangeTooLong: "Please enter at most two years at a time.",
    noPrice: "Please enter at least one price.",
  },
  starting: {
    title: "Enter your first prices",
    hint: "One price per night and room category is enough. It applies for 12 months from today and shows up at once in reservations and online booking.",
    submit: "Enter prices for 12 months",
    noCategories: "First add room categories and rooms.",
    toRooms: "Go to rooms",
  },
  plans: {
    title: "Rate Codes", subtitle: "Sellable plans linked to meal plans and rate types. Active plans can be booked online once prices are entered.",
    sync: (count) => `Sync room types${count ? ` (${count} unlinked)` : " ✓"}`,
    name: "Name", code: "Code", mealCodeGoogle: "Meal plan code (Google)",
    boardType: "Board type", rateType: "Rate type", agency: "Agency",
    agencySpecial: "Agency (agency-specific rates)", allChannels: "General – all channels",
    adultMeal: "Adult meal supplement (€/night)", childMeal: "Child meal supplement (€/night)",
    adultExtra: "Adult supplement (€)", childExtra: "Child supplement (€)",
    refundable: "Refundable", create: "Create rate code", general: "General",
    board: "Board", rate: "Rate type", inactive: "Inactive", mealCode: "Meal plan code",
    refund: "Refundable", active: "Active", save: "Save",
    empty: "No rate codes yet. Create a plan above (e.g. BAR).",
    mealLabels: {
      RO: "RO · Room only", BB: "BB · Breakfast", HB: "HB · Half board",
      FB: "FB · Full board", AI: "AI · All-inclusive",
    },
  },
  calendar: {
    title: "Rate calendar",
    subtitle: "Seasonal and period pricing: nightly rates and sales restrictions by room type and rate code. Reservations and online booking use these prices.",
    createRoomTypes: "First create room types using “Sync room types” under Rate Codes. ",
    createPlan: "Create at least one rate code (e.g. BAR).",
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
  hub: {
    title: "Fiyatlar",
    subtitle: "Otelin günlük fiyatları, fiyat kodları, yaş grupları ve çocuk fiyatları.",
    calendar: "Gecelik ve dönemlik fiyatlar, en az konaklama, satış kapatma",
    plans: "Pansiyonlu satış planları, ör. kahvaltı veya yarım pansiyon",
    age: "Misafirin hangi yaştan itibaren çocuk veya yetişkin sayılacağı",
    children: "Çocuklar için indirimler ve sabit fiyatlar",
    back: "Tüm fiyat ekranları",
  },
  messages: {
    saved: "Kaydedildi.",
    pricesCreated: "Önümüzdeki 12 ayın fiyatları girildi. Sezonları aşağıdan değiştirebilirsiniz.",
  },
  errors: {
    invalid: "Lütfen girişleri kontrol edin. Bir alan eksik veya geçersiz.",
    notAllowed: "Fiyatları yalnız işletme sahibi ve yöneticiler değiştirebilir.",
    failed: "İşlem tamamlanamadı. Lütfen tekrar deneyin.",
    duplicateCode: "Bu fiyat kodu zaten var.",
    ageOverlap: "Bu yaş grubu mevcut bir grupla çakışıyor.",
    dateOrder: "Bitiş, başlangıçtan önce.",
    rangeTooLong: "Lütfen bir seferde en fazla iki yıl girin.",
    noPrice: "Lütfen en az bir fiyat girin.",
  },
  starting: {
    title: "İlk fiyatları girin",
    hint: "Oda kategorisi başına gecelik tek fiyat yeterli. Bugünden itibaren 12 ay geçerli olur, rezervasyonlarda ve online rezervasyonda hemen görünür.",
    submit: "12 aylık fiyatları gir",
    noCategories: "Önce oda kategorilerini ve odaları ekleyin.",
    toRooms: "Odalara git",
  },
  plans: {
    title: "Fiyat Kodları", subtitle: "Pansiyon ve fiyat tipi tanımlarına bağlı satış planları. Aktif planlar, fiyat girilince online rezerve edilebilir.",
    sync: (count) => `Oda tiplerini eşitle${count ? ` (${count} bağlantısız)` : " ✓"}`,
    name: "Ad", code: "Kod", mealCodeGoogle: "Pansiyon kodu (Google)",
    boardType: "Pansiyon tanımı", rateType: "Fiyat tipi", agency: "Acente",
    agencySpecial: "Acente (acenteye özel fiyatlar)", allChannels: "Genel – tüm kanallar",
    adultMeal: "Yetişkin pansiyon eki (€/gece)", childMeal: "Çocuk pansiyon eki (€/gece)",
    adultExtra: "Yetişkin eki (€)", childExtra: "Çocuk eki (€)",
    refundable: "İade edilebilir", create: "Plan oluştur", general: "Genel",
    board: "Pansiyon", rate: "Fiyat tipi", inactive: "Pasif", mealCode: "Pansiyon kodu",
    refund: "İade", active: "Aktif", save: "Kaydet",
    empty: "Henüz fiyat kodu yok. Yukarıdaki formdan ilk planı (ör. BAR) oluşturun.",
    mealLabels: {
      RO: "RO · Sadece oda", BB: "BB · Kahvaltı", HB: "HB · Yarım pansiyon",
      FB: "FB · Tam pansiyon", AI: "AI · Her şey dahil",
    },
  },
  calendar: {
    title: "Fiyat Takvimi",
    subtitle: "Sezon ve dönem fiyatları: oda tipi ve fiyat kodu bazında gecelik fiyatlar ile satış kısıtlamaları. Rezervasyonlar ve online rezervasyon bu fiyatları kullanır.",
    createRoomTypes: "Önce Fiyat Kodları sayfasında “Oda tiplerini eşitle” ile oda tiplerini oluşturun. ",
    createPlan: "Fiyat Kodları sayfasından en az bir plan (ör. BAR) oluşturun.",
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
