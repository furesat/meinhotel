// Demo fallback data for the Bar POS terminal. Used ONLY where the hotel has
// no own PMS data yet (no products / no pos_tables) or where backend tables do
// not exist at all (stock, recipes, shifts, devices). Demo products are still
// orderable: they post as manual check lines, so nothing here is static UI.

import type { AppLanguage } from "@/lib/i18n";
import type { BarPosStrings } from "@/lib/pos/bar-i18n";
import type {
  BarPosCategoryKey,
  BarPosModifierGroup,
  BarPosProduct,
  BarPosTable,
} from "@/lib/pos/bar-types";
import { categoryIcon } from "@/lib/pos/bar-types";
import { barListPriceCents } from "@/lib/pos/bar-prices";

type Localized = { tr: string; de: string; en: string };

const CATALOG_NAME_TRANSLATIONS: Record<string, Localized> = {
  "Kadeh Şarap (Kırmızı)": { tr: "Kadeh Şarap (Kırmızı)", de: "Rotwein im Glas", en: "Red Wine by the Glass" },
  "Kadeh Şarap (Beyaz)": { tr: "Kadeh Şarap (Beyaz)", de: "Weißwein im Glas", en: "White Wine by the Glass" },
  "Kadeh Şarap (Roze)": { tr: "Kadeh Şarap (Roze)", de: "Roséwein im Glas", en: "Rosé Wine by the Glass" },
  "Prosecco Kadeh": { tr: "Prosecco Kadeh", de: "Prosecco im Glas", en: "Prosecco by the Glass" },
  "Premium Bira": { tr: "Premium Bira", de: "Premium-Bier", en: "Premium Beer" },
  "Yerli Bira": { tr: "Yerli Bira", de: "Hausbier", en: "Local Beer" },
  "El Yapımı IPA": { tr: "El Yapımı IPA", de: "Craft IPA", en: "Craft IPA" },
  "Türk Kahvesi": { tr: "Türk Kahvesi", de: "Türkischer Kaffee", en: "Turkish Coffee" },
  "Cheesecake (Frambuazlı)": { tr: "Cheesecake (Frambuazlı)", de: "Cheesecake mit Himbeere", en: "Raspberry Cheesecake" },
  "Çikolatalı Sufle": { tr: "Çikolatalı Sufle", de: "Schokoladensoufflé", en: "Chocolate Soufflé" },
  "Karışık Kuruyemiş": { tr: "Karışık Kuruyemiş", de: "Nussmischung", en: "Mixed Nuts" },
  "Peynir Tabağı": { tr: "Peynir Tabağı", de: "Käseplatte", en: "Cheese Plate" },
  "Zeytin Tabağı": { tr: "Zeytin Tabağı", de: "Oliventeller", en: "Olive Plate" },
  "Single Malt Viski": { tr: "Single Malt Viski", de: "Single Malt Whisky", en: "Single Malt Whisky" },
  "Premium Cin Tonik": { tr: "Premium Cin Tonik", de: "Premium Gin Tonic", en: "Premium Gin & Tonic" },
  "Şampanya Kadeh": { tr: "Şampanya Kadeh", de: "Champagner im Glas", en: "Champagne by the Glass" },
  "Konyak": { tr: "Konyak", de: "Cognac", en: "Cognac" },
  "Mineral Su (750 ml)": { tr: "Mineral Su (750 ml)", de: "Mineralwasser (750 ml)", en: "Mineral Water (750 ml)" },
  "Taze Portakal Suyu": { tr: "Taze Portakal Suyu", de: "Frischer Orangensaft", en: "Fresh Orange Juice" },
  "Ev Yapımı Limonata": { tr: "Ev Yapımı Limonata", de: "Hausgemachte Limonade", en: "Homemade Lemonade" },
  "Kırmızı Şarap": { tr: "Kırmızı Şarap", de: "Rotwein", en: "Red Wine" },
  "Bira (Premium)": { tr: "Bira (Premium)", de: "Bier (Premium)", en: "Beer (Premium)" },
  "Kahve Çekirdeği": { tr: "Kahve Çekirdeği", de: "Kaffeebohnen", en: "Coffee Beans" },
  "Kola": { tr: "Kola", de: "Cola", en: "Cola" },
  "Votka": { tr: "Votka", de: "Wodka", en: "Vodka" },
  "Nane": { tr: "Nane", de: "Minze", en: "Mint" },
};

function localizeCatalogName(name: string, language: AppLanguage): string {
  return CATALOG_NAME_TRANSLATIONS[name]?.[language] ?? name;
}

function pick(value: Localized | null, language: AppLanguage): string | null {
  if (!value) return null;
  return value[language] ?? value.tr;
}

type DemoItem = {
  slug: string;
  name: string;
  category: BarPosCategoryKey;
  priceCents: number;
  icon?: string;
  popular?: boolean;
  prepMinutes?: number;
  portion?: string;
  pairing?: string;
  description?: Localized;
  ingredients?: Localized;
  allergens?: Localized;
};

const DEMO_ITEMS: DemoItem[] = [
  {
    slug: "espresso-martini",
    name: "Espresso Martini",
    category: "cocktails",
    priceCents: 42000,
    icon: "coupe",
    popular: true,
    prepMinutes: 5,
    portion: "150 ml",
    pairing: "Cheesecake (Frambuazlı)",
    description: {
      tr: "Zengin espresso, premium votka ve kahve likörü ile hazırlanan, yumuşak köpüklü modern klasik.",
      de: "Moderner Klassiker mit kräftigem Espresso, Premium-Wodka und Kaffeelikör, samtig aufgeschäumt.",
      en: "A modern classic with rich espresso, premium vodka and coffee liqueur, finished with a silky foam.",
    },
    ingredients: {
      tr: "Votka, Kahve Likörü, Espresso, Şeker Şurubu",
      de: "Wodka, Kaffeelikör, Espresso, Zuckersirup",
      en: "Vodka, coffee liqueur, espresso, sugar syrup",
    },
  },
  {
    slug: "negroni",
    name: "Negroni",
    category: "cocktails",
    priceCents: 39000,
    icon: "rocks",
    prepMinutes: 4,
    portion: "120 ml",
    pairing: "Karışık Kuruyemiş",
    description: {
      tr: "Cin, tatlı vermut ve bitter likörün eşit oranlı, yoğun aromalı İtalyan klasiği.",
      de: "Italienischer Klassiker aus Gin, süßem Wermut und Bitterlikör zu gleichen Teilen.",
      en: "The Italian classic: equal parts gin, sweet vermouth and bitter liqueur.",
    },
    ingredients: {
      tr: "Cin, Tatlı Vermut, Bitter Likör, Portakal Kabuğu",
      de: "Gin, süßer Wermut, Bitterlikör, Orangenschale",
      en: "Gin, sweet vermouth, bitter liqueur, orange peel",
    },
  },
  {
    slug: "mojito",
    name: "Mojito",
    category: "cocktails",
    priceCents: 36000,
    icon: "highball",
    prepMinutes: 5,
    portion: "300 ml",
    pairing: "Club Sandwich",
    description: {
      tr: "Taze nane, misket limonu ve beyaz rom ile ferahlatıcı Küba klasiği.",
      de: "Erfrischender kubanischer Klassiker mit frischer Minze, Limette und weißem Rum.",
      en: "The refreshing Cuban classic with fresh mint, lime and white rum.",
    },
    ingredients: {
      tr: "Beyaz Rom, Nane, Misket Limonu, Soda, Şeker",
      de: "Weißer Rum, Minze, Limette, Soda, Zucker",
      en: "White rum, mint, lime, soda, sugar",
    },
  },
  {
    slug: "aperol-spritz",
    name: "Aperol Spritz",
    category: "cocktails",
    priceCents: 38000,
    popular: true,
    prepMinutes: 3,
    portion: "250 ml",
    icon: "spritz",
    pairing: "Zeytin Tabağı",
    description: {
      tr: "Aperol, prosecco ve soda ile hafif, turuncu renkli aperatif kokteyl.",
      de: "Leichter Aperitif aus Aperol, Prosecco und Soda.",
      en: "A light aperitif of Aperol, prosecco and soda.",
    },
    ingredients: {
      tr: "Aperol, Prosecco, Soda, Portakal Dilimi",
      de: "Aperol, Prosecco, Soda, Orangenscheibe",
      en: "Aperol, prosecco, soda, orange slice",
    },
  },
  {
    slug: "margarita",
    name: "Margarita",
    category: "cocktails",
    priceCents: 34000,
    prepMinutes: 4,
    portion: "180 ml",
    icon: "martini",
    description: {
      tr: "Tekila, portakal likörü ve taze misket limonu; tuz kenarlı klasik.",
      de: "Tequila, Orangenlikör und frische Limette; Klassiker mit Salzrand.",
      en: "Tequila, orange liqueur and fresh lime with a salted rim.",
    },
    ingredients: {
      tr: "Tekila, Portakal Likörü, Misket Limonu, Tuz",
      de: "Tequila, Orangenlikör, Limette, Salz",
      en: "Tequila, orange liqueur, lime, salt",
    },
  },
  {
    slug: "whiskey-sour",
    name: "Whiskey Sour",
    category: "cocktails",
    priceCents: 37000,
    prepMinutes: 4,
    portion: "160 ml",
    icon: "rocks",
    allergens: { tr: "Yumurta", de: "Ei", en: "Egg" },
    description: {
      tr: "Burbon, taze limon ve şeker şurubu; ipeksi köpüğüyle dengeli ekşi klasik.",
      de: "Bourbon, frische Zitrone und Zuckersirup; ausgewogen mit seidigem Schaum.",
      en: "Bourbon, fresh lemon and sugar syrup, balanced with a silky foam.",
    },
    ingredients: {
      tr: "Burbon, Limon, Şeker Şurubu, Yumurta Akı",
      de: "Bourbon, Zitrone, Zuckersirup, Eiweiß",
      en: "Bourbon, lemon, sugar syrup, egg white",
    },
  },
  {
    slug: "red-wine-glass",
    name: "Kadeh Şarap (Kırmızı)",
    category: "wine",
    priceCents: 29000,
    portion: "150 ml",
    prepMinutes: 2,
    pairing: "Peynir Tabağı",
    allergens: { tr: "Sülfit", de: "Sulfite", en: "Sulphites" },
    description: {
      tr: "Günün seçkisi dolgun gövdeli kırmızı şarap, oda sıcaklığında servis.",
      de: "Vollmundiger Rotwein der Tagesauswahl, bei Zimmertemperatur serviert.",
      en: "Full-bodied red from today's selection, served at room temperature.",
    },
  },
  {
    slug: "white-wine-glass",
    name: "Kadeh Şarap (Beyaz)",
    category: "wine",
    priceCents: 29000,
    portion: "150 ml",
    prepMinutes: 2,
    icon: "wine",
    pairing: "Cheesecake (Frambuazlı)",
    allergens: { tr: "Sülfit", de: "Sulfite", en: "Sulphites" },
    description: {
      tr: "Soğuk servis edilen aromatik beyaz şarap; canlı asiditeli.",
      de: "Kalt servierter aromatischer Weißwein mit lebendiger Säure.",
      en: "Chilled aromatic white wine with vibrant acidity.",
    },
  },
  {
    slug: "rose-wine-glass",
    name: "Kadeh Şarap (Roze)",
    category: "wine",
    priceCents: 30000,
    portion: "150 ml",
    prepMinutes: 2,
    icon: "wine",
    allergens: { tr: "Sülfit", de: "Sulfite", en: "Sulphites" },
    description: {
      tr: "Ferah ve meyvemsi roze; yaz akşamları için ideal.",
      de: "Frischer, fruchtiger Rosé; ideal für Sommerabende.",
      en: "Fresh, fruity rosé — ideal for summer evenings.",
    },
  },
  {
    slug: "prosecco-glass",
    name: "Prosecco Kadeh",
    category: "wine",
    priceCents: 32000,
    portion: "125 ml",
    prepMinutes: 2,
    icon: "flute",
    allergens: { tr: "Sülfit", de: "Sulfite", en: "Sulphites" },
    description: {
      tr: "İnce baloncuklu, kuru İtalyan köpüklü şarabı.",
      de: "Trockener italienischer Schaumwein mit feiner Perlage.",
      en: "Dry Italian sparkling wine with a fine perlage.",
    },
  },
  {
    slug: "premium-beer",
    name: "Premium Bira",
    category: "beer",
    priceCents: 26000,
    icon: "bottle",
    portion: "330 ml",
    prepMinutes: 1,
    popular: true,
    allergens: { tr: "Gluten", de: "Gluten", en: "Gluten" },
    description: {
      tr: "İthal premium lager; buz gibi servis edilir.",
      de: "Importiertes Premium-Lager, eiskalt serviert.",
      en: "Imported premium lager, served ice cold.",
    },
  },
  {
    slug: "local-beer",
    name: "Yerli Bira",
    category: "beer",
    priceCents: 18000,
    portion: "500 ml",
    prepMinutes: 1,
    allergens: { tr: "Gluten", de: "Gluten", en: "Gluten" },
    description: {
      tr: "Fıçıdan taze, dengeli yerli lager.",
      de: "Frisch vom Fass, ausgewogenes heimisches Lager.",
      en: "Fresh from the tap, a balanced local lager.",
    },
  },
  {
    slug: "ipa",
    name: "El Yapımı IPA",
    category: "beer",
    priceCents: 28000,
    portion: "330 ml",
    prepMinutes: 1,
    icon: "beer",
    allergens: { tr: "Gluten", de: "Gluten", en: "Gluten" },
    description: {
      tr: "Yoğun şerbetçiotu aromalı, turunçgil notalı craft bira.",
      de: "Hopfenbetontes Craft-Bier mit Zitrusnoten.",
      en: "Hop-forward craft beer with citrus notes.",
    },
  },
  {
    slug: "espresso",
    name: "Espresso",
    category: "coffee",
    priceCents: 12000,
    portion: "30 ml",
    prepMinutes: 2,
    description: {
      tr: "Tek çekim yoğun espresso; taze öğütülmüş çekirdek.",
      de: "Intensiver Single-Shot-Espresso aus frisch gemahlenen Bohnen.",
      en: "An intense single shot from freshly ground beans.",
    },
  },
  {
    slug: "cappuccino",
    name: "Cappuccino",
    category: "coffee",
    priceCents: 16000,
    portion: "180 ml",
    prepMinutes: 3,
    icon: "coffee",
    allergens: { tr: "Süt", de: "Milch", en: "Milk" },
    description: {
      tr: "Espresso, buharda ısıtılmış süt ve kadifemsi süt köpüğü.",
      de: "Espresso, gedämpfte Milch und samtiger Milchschaum.",
      en: "Espresso, steamed milk and velvety foam.",
    },
  },
  {
    slug: "latte",
    name: "Caffè Latte",
    category: "coffee",
    priceCents: 17000,
    portion: "240 ml",
    prepMinutes: 3,
    icon: "coffee",
    allergens: { tr: "Süt", de: "Milch", en: "Milk" },
    description: {
      tr: "Bol sütlü yumuşak içimli espresso bazlı kahve.",
      de: "Milder Espresso-Kaffee mit viel Milch.",
      en: "A mild espresso-based coffee with plenty of milk.",
    },
  },
  {
    slug: "turkish-coffee",
    name: "Türk Kahvesi",
    category: "coffee",
    priceCents: 13000,
    portion: "70 ml",
    prepMinutes: 6,
    icon: "teacup",
    pairing: "Çikolatalı Sufle",
    description: {
      tr: "Közde pişirilmiş geleneksel Türk kahvesi; lokum ile servis.",
      de: "Traditioneller türkischer Kaffee, mit Lokum serviert.",
      en: "Traditional Turkish coffee served with lokum.",
    },
  },
  {
    slug: "cheesecake",
    name: "Cheesecake (Frambuazlı)",
    category: "dessert",
    priceCents: 32000,
    portion: "140 g",
    prepMinutes: 3,
    popular: true,
    icon: "dessert",
    pairing: "Espresso Martini",
    allergens: { tr: "Süt, Gluten, Yumurta", de: "Milch, Gluten, Ei", en: "Milk, gluten, egg" },
    description: {
      tr: "Ev yapımı frambuaz soslu New York usulü cheesecake.",
      de: "Hausgemachter New-York-Cheesecake mit Himbeersauce.",
      en: "House-made New York cheesecake with raspberry sauce.",
    },
  },
  {
    slug: "souffle",
    name: "Çikolatalı Sufle",
    category: "dessert",
    priceCents: 34000,
    portion: "120 g",
    prepMinutes: 12,
    icon: "dessert",
    allergens: { tr: "Süt, Gluten, Yumurta", de: "Milch, Gluten, Ei", en: "Milk, gluten, egg" },
    description: {
      tr: "Akışkan çikolata dolgulu sıcak sufle; vanilyalı dondurma ile.",
      de: "Warmes Soufflé mit flüssigem Schokoladenkern und Vanilleeis.",
      en: "Warm soufflé with a molten chocolate core, served with vanilla ice cream.",
    },
  },
  {
    slug: "tiramisu",
    name: "Tiramisu",
    category: "dessert",
    priceCents: 31000,
    portion: "150 g",
    prepMinutes: 3,
    icon: "dessert",
    allergens: { tr: "Süt, Gluten, Yumurta", de: "Milch, Gluten, Ei", en: "Milk, gluten, egg" },
    description: {
      tr: "Mascarpone ve espresso ile geleneksel İtalyan tatlısı.",
      de: "Traditionelles italienisches Dessert mit Mascarpone und Espresso.",
      en: "The traditional Italian dessert with mascarpone and espresso.",
    },
  },
  {
    slug: "club-sandwich",
    name: "Club Sandwich",
    category: "snack",
    priceCents: 35000,
    portion: "350 g",
    prepMinutes: 12,
    popular: true,
    icon: "sandwich",
    pairing: "Premium Bira",
    allergens: { tr: "Gluten, Yumurta", de: "Gluten, Ei", en: "Gluten, egg" },
    description: {
      tr: "Izgara tavuk, çıtır pastırma ve taze sebzelerle; patates kızartması ile servis.",
      de: "Mit Grillhähnchen, knusprigem Speck und frischem Gemüse; mit Pommes serviert.",
      en: "Grilled chicken, crispy bacon and fresh vegetables, served with fries.",
    },
  },
  {
    slug: "mixed-nuts",
    name: "Karışık Kuruyemiş",
    category: "snack",
    priceCents: 21000,
    portion: "120 g",
    prepMinutes: 1,
    icon: "bowl",
    allergens: { tr: "Sert Kabuklu Yemişler", de: "Schalenfrüchte", en: "Tree nuts" },
    description: {
      tr: "Kavrulmuş premium kuruyemiş karışımı.",
      de: "Geröstete Premium-Nussmischung.",
      en: "A roasted premium nut mix.",
    },
  },
  {
    slug: "cheese-plate",
    name: "Peynir Tabağı",
    category: "snack",
    priceCents: 42000,
    portion: "220 g",
    prepMinutes: 8,
    icon: "cheese",
    pairing: "Kadeh Şarap (Kırmızı)",
    allergens: { tr: "Süt, Gluten", de: "Milch, Gluten", en: "Milk, gluten" },
    description: {
      tr: "Yerli ve ithal peynir seçkisi; bal, ceviz ve üzüm ile.",
      de: "Auswahl heimischer und importierter Käse mit Honig, Walnüssen und Trauben.",
      en: "A selection of local and imported cheeses with honey, walnuts and grapes.",
    },
  },
  {
    slug: "olive-plate",
    name: "Zeytin Tabağı",
    category: "snack",
    priceCents: 16000,
    portion: "150 g",
    prepMinutes: 3,
    icon: "bowl",
    description: {
      tr: "Marine edilmiş Akdeniz zeytinleri; zeytinyağı ve kekik ile.",
      de: "Marinierte mediterrane Oliven mit Olivenöl und Thymian.",
      en: "Marinated Mediterranean olives with olive oil and thyme.",
    },
  },
  {
    slug: "single-malt",
    name: "Single Malt Viski",
    category: "premium",
    priceCents: 55000,
    portion: "50 ml",
    prepMinutes: 1,
    popular: true,
    description: {
      tr: "12 yıllık single malt; sade, buzlu veya az su ile.",
      de: "12-jähriger Single Malt; pur, auf Eis oder mit etwas Wasser.",
      en: "12-year single malt; neat, on the rocks or with a splash of water.",
    },
  },
  {
    slug: "premium-gin-tonic",
    name: "Premium Cin Tonik",
    category: "premium",
    priceCents: 48000,
    portion: "300 ml",
    prepMinutes: 3,
    icon: "balloon",
    description: {
      tr: "Botanik aromalı premium cin, özel tonik ve ardıç ile.",
      de: "Botanischer Premium-Gin mit Spezial-Tonic und Wacholder.",
      en: "Botanical premium gin with artisan tonic and juniper.",
    },
  },
  {
    slug: "champagne-glass",
    name: "Şampanya Kadeh",
    category: "premium",
    priceCents: 62000,
    portion: "125 ml",
    prepMinutes: 2,
    icon: "flute",
    allergens: { tr: "Sülfit", de: "Sulfite", en: "Sulphites" },
    description: {
      tr: "Fransız şampanyası; iyi soğutulmuş kadeh servisi.",
      de: "Französischer Champagner, gut gekühlt im Glas serviert.",
      en: "French champagne, well chilled, by the glass.",
    },
  },
  {
    slug: "cognac",
    name: "Konyak",
    category: "premium",
    priceCents: 58000,
    portion: "40 ml",
    prepMinutes: 1,
    icon: "balloon",
    description: {
      tr: "VSOP konyak; balon kadehte oda sıcaklığında.",
      de: "VSOP-Cognac im Schwenker bei Zimmertemperatur.",
      en: "VSOP cognac in a snifter at room temperature.",
    },
  },
  {
    slug: "mineral-water",
    name: "Mineral Su (750 ml)",
    category: "soft",
    priceCents: 9000,
    portion: "750 ml",
    prepMinutes: 1,
    icon: "water",
    description: {
      tr: "Doğal maden suyu; soğuk servis.",
      de: "Natürliches Mineralwasser, kalt serviert.",
      en: "Natural mineral water, served cold.",
    },
  },
  {
    slug: "cola",
    name: "Kola",
    category: "soft",
    priceCents: 11000,
    portion: "330 ml",
    prepMinutes: 1,
    description: {
      tr: "Soğuk kutu kola; limon dilimi ile.",
      de: "Kalte Cola mit Zitronenscheibe.",
      en: "Chilled cola with a slice of lemon.",
    },
  },
  {
    slug: "fresh-orange",
    name: "Taze Portakal Suyu",
    category: "soft",
    priceCents: 15000,
    portion: "250 ml",
    prepMinutes: 4,
    icon: "highball",
    description: {
      tr: "Sıkma taze portakal suyu.",
      de: "Frisch gepresster Orangensaft.",
      en: "Freshly squeezed orange juice.",
    },
  },
  {
    slug: "lemonade",
    name: "Ev Yapımı Limonata",
    category: "soft",
    priceCents: 14000,
    portion: "300 ml",
    prepMinutes: 3,
    icon: "highball",
    description: {
      tr: "Nane ile tazelenen ev yapımı limonata.",
      de: "Hausgemachte Limonade, mit Minze verfeinert.",
      en: "House-made lemonade freshened with mint.",
    },
  },
];

const DEMO_TAX_RATE = 10;

export function getDemoProducts(language: AppLanguage, currency: string): BarPosProduct[] {
  return DEMO_ITEMS.map((item) => ({
    id: `demo-${item.slug}`,
    demo: true,
    code: null,
    name: localizeCatalogName(item.name, language),
    category: item.category,
    priceCents: barListPriceCents(item.priceCents, currency),
    taxRatePercent: DEMO_TAX_RATE,
    icon: item.icon ?? categoryIcon(item.category),
    description: pick(item.description ?? null, language),
    prepMinutes: item.prepMinutes ?? null,
    portion: item.portion ?? null,
    ingredients: pick(item.ingredients ?? null, language),
    allergens: pick(item.allergens ?? null, language),
    pairing: item.pairing ? localizeCatalogName(item.pairing, language) : null,
    popular: Boolean(item.popular),
  }));
}

/** Names of the three upsell items shown under the product detail. */
export function getDemoUpsellNames(language: AppLanguage): string[] {
  return ["Cheesecake (Frambuazlı)", "Karışık Kuruyemiş", "Premium Bira"].map((name) => localizeCatalogName(name, language));
}

export type BarCatalogEnrichment = {
  icon: string;
  description: string | null;
  prepMinutes: number | null;
  portion: string | null;
  ingredients: string | null;
  allergens: string | null;
  pairing: string | null;
  name: string;
  popular: boolean;
};

/**
 * Curated presentation data (icon, description, prep time, allergens, pairing)
 * for the pre-seeded bar menu, keyed by product name. Real DB products whose
 * name matches get the full premium product-detail experience; everything else
 * falls back to category icons. Presentation only — prices/taxes stay in DB.
 */
export function getBarCatalogEnrichment(language: AppLanguage): Map<string, BarCatalogEnrichment> {
  const map = new Map<string, BarCatalogEnrichment>();
  for (const item of DEMO_ITEMS) {
    const enrichment: BarCatalogEnrichment = {
      name: localizeCatalogName(item.name, language),
      icon: item.icon ?? categoryIcon(item.category),
      description: pick(item.description ?? null, language),
      prepMinutes: item.prepMinutes ?? null,
      portion: item.portion ?? null,
      ingredients: pick(item.ingredients ?? null, language),
      allergens: pick(item.allergens ?? null, language),
      pairing: item.pairing ? localizeCatalogName(item.pairing, language) : null,
      popular: Boolean(item.popular),
    };
    // Hotels store the menu in their own language; match every spelling.
    const names = CATALOG_NAME_TRANSLATIONS[item.name];
    for (const name of names ? [names.tr, names.de, names.en] : [item.name]) map.set(name, enrichment);
  }
  return map;
}

export function getDemoTables(language: AppLanguage): BarPosTable[] {
  const table = language === "de" ? "Tisch" : language === "en" ? "Table" : "Masa";
  const terrace = language === "de" ? "Terrasse" : language === "en" ? "Terrace" : "Teras";
  const list: BarPosTable[] = [];
  for (let i = 1; i <= 8; i += 1) list.push({ id: `demo-salon-${i}`, demo: true, name: `${table} ${i}`, capacity: i % 3 === 0 ? 6 : 4, area: "salon" });
  for (let i = 1; i <= 4; i += 1) list.push({ id: `demo-terrace-${i}`, demo: true, name: `${terrace} ${i}`, capacity: 4, area: "terrace" });
  for (let i = 1; i <= 2; i += 1) list.push({ id: `demo-vip-${i}`, demo: true, name: `VIP ${i}`, capacity: 8, area: "vip" });
  for (let i = 1; i <= 4; i += 1) list.push({ id: `demo-bar-${i}`, demo: true, name: `Bar ${i}`, capacity: 2, area: "bar" });
  return list;
}

/**
 * Modifier groups for the product-detail screen. Pure client-side
 * customization; selected options are appended to the check-line description
 * (and price deltas to the unit price) when the item is sent.
 */
export function getModifierGroups(s: BarPosStrings, category: BarPosCategoryKey, currency: string): BarPosModifierGroup[] {
  const price = (listCents: number) => barListPriceCents(listCents, currency);
  const m = s.product.modifiers;
  const sugar: BarPosModifierGroup = {
    id: "sugar",
    label: m.sugar,
    defaultOptionId: "normal",
    options: [
      { id: "low", label: m.sugarLow, priceDeltaCents: 0 },
      { id: "normal", label: m.sugarNormal, priceDeltaCents: 0 },
      { id: "high", label: m.sugarHigh, priceDeltaCents: 0 },
    ],
  };
  const ice: BarPosModifierGroup = {
    id: "ice",
    label: m.ice,
    defaultOptionId: "normal",
    options: [
      { id: "low", label: m.iceLow, priceDeltaCents: 0 },
      { id: "normal", label: m.iceNormal, priceDeltaCents: 0 },
      { id: "high", label: m.iceHigh, priceDeltaCents: 0 },
      { id: "none", label: m.iceNone, priceDeltaCents: 0 },
    ],
  };
  const doubleShot: BarPosModifierGroup = {
    id: "double",
    label: m.doubleShot,
    defaultOptionId: "no",
    options: [
      { id: "no", label: m.no, priceDeltaCents: 0 },
      { id: "yes", label: m.yes, priceDeltaCents: price(5000) },
    ],
  };
  const liqueur: BarPosModifierGroup = {
    id: "liqueur",
    label: m.extraLiqueur,
    defaultOptionId: "none",
    options: [
      { id: "kahlua", label: "Kahlúa", priceDeltaCents: price(4500) },
      { id: "baileys", label: "Baileys", priceDeltaCents: price(5000) },
      { id: "amaretto", label: "Amaretto", priceDeltaCents: price(4500) },
      { id: "none", label: s.product.none, priceDeltaCents: 0 },
    ],
  };
  const garnish: BarPosModifierGroup = {
    id: "garnish",
    label: m.garnish,
    defaultOptionId: "none",
    options: [
      { id: "coffee", label: m.garnishCoffee, priceDeltaCents: 0 },
      { id: "orange", label: m.garnishOrange, priceDeltaCents: 0 },
      { id: "cocoa", label: m.garnishCocoa, priceDeltaCents: 0 },
      { id: "none", label: s.product.none, priceDeltaCents: 0 },
    ],
  };
  switch (category) {
    case "cocktails":
    case "premium":
      return [sugar, ice, doubleShot, liqueur, garnish];
    case "coffee":
      return [sugar, doubleShot, garnish];
    case "soft":
      return [ice];
    case "wine":
    case "beer":
      return [];
    case "dessert":
    case "snack":
      return [garnish];
  }
}

// ---- Demo panels for modules without backend tables ------------------------

export type DemoStockRow = {
  name: string;
  icon: string;
  onHand: string;
  unit: string;
  minimum: string;
  status: "low" | "critical" | "ok";
  suggested: string | null;
};

export function getDemoStock(language: AppLanguage): DemoStockRow[] {
  const l = { unitPiece: language === "de" ? "Stk." : language === "en" ? "pcs" : "Adet" };
  return [
    { name: "Gin", icon: "balloon", onHand: "4,20", unit: "L", minimum: "6 L", status: "low", suggested: "6 L" },
    { name: localizeCatalogName("Votka", language), icon: "bottle", onHand: "3,10", unit: "L", minimum: "5 L", status: "low", suggested: "6 L" },
    { name: "Aperol", icon: "spritz", onHand: "0,45", unit: "L", minimum: "1 L", status: "critical", suggested: "2 L" },
    { name: localizeCatalogName("Kırmızı Şarap", language), icon: "wine", onHand: "2,30", unit: "L", minimum: "4 L", status: "low", suggested: "6 L" },
    { name: localizeCatalogName("Bira (Premium)", language), icon: "beer", onHand: "9", unit: l.unitPiece, minimum: `20 ${l.unitPiece}`, status: "ok", suggested: null },
    { name: localizeCatalogName("Kahve Çekirdeği", language), icon: "coffee", onHand: "0,60", unit: "kg", minimum: "2 kg", status: "critical", suggested: "2 kg" },
    { name: "Lime", icon: "highball", onHand: "3", unit: l.unitPiece, minimum: `10 ${l.unitPiece}`, status: "low", suggested: "2 kg" },
    { name: localizeCatalogName("Nane", language), icon: "bowl", onHand: "10", unit: l.unitPiece, minimum: `20 ${l.unitPiece}`, status: "low", suggested: "100 g" },
    { name: "Cheesecake", icon: "dessert", onHand: "2", unit: l.unitPiece, minimum: `6 ${l.unitPiece}`, status: "low", suggested: `6 ${l.unitPiece}` },
  ];
}

export type DemoSupplyRow = { name: string; icon: string; qty: string; supplier: string; eta: string };

export function getDemoSupplies(language: AppLanguage): DemoSupplyRow[] {
  return [
    { name: "Aperol", icon: "spritz", qty: "2 L", supplier: "BarMarket", eta: "+2" },
    { name: localizeCatalogName("Kırmızı Şarap", language), icon: "wine", qty: "6 L", supplier: "Wine&Co", eta: "+3" },
    { name: localizeCatalogName("Premium Bira", language), icon: "bottle", qty: "30", supplier: "Beverage Ltd.", eta: "+2" },
    { name: "Lime", icon: "highball", qty: "2 kg", supplier: "FreshLine", eta: "+1" },
    { name: localizeCatalogName("Nane", language), icon: "bowl", qty: "100 g", supplier: "FreshLine", eta: "+1" },
  ];
}

export type DemoDeviceRow = { name: string; icon: string; status: "connected" | "paperLow" | "offline" };

export function getDemoDevices(language: AppLanguage): DemoDeviceRow[] {
  const kitchen = language === "de" ? "Küchendrucker" : language === "en" ? "Kitchen Printer" : "Mutfak Yazıcı";
  const receipt = language === "de" ? "Bondrucker" : language === "en" ? "Receipt Printer" : "Fiş Yazıcı";
  const main = language === "de" ? "Hauptdrucker (Bar)" : language === "en" ? "Main Printer (Bar)" : "Ana Yazıcı (Bar)";
  const barcode = language === "de" ? "Barcodescanner" : language === "en" ? "Barcode Scanner" : "Barkod Yazıcı";
  const terminal = language === "de" ? "Handterminal" : language === "en" ? "Handheld Terminal" : "El Terminali";
  return [
    { name: main, icon: "printer", status: "connected" },
    { name: kitchen, icon: "printer", status: "connected" },
    { name: receipt, icon: "receipt", status: "paperLow" },
    { name: barcode, icon: "barcode", status: "offline" },
    { name: `${terminal} 01`, icon: "tablet", status: "connected" },
    { name: `${terminal} 02`, icon: "tablet", status: "connected" },
  ];
}

export type DemoRoleRow = { name: string; role: string; maxDiscount: string; approval: boolean };

export function getDemoRoles(s: BarPosStrings): DemoRoleRow[] {
  return [
    { name: "Selin Demir", role: s.roles.staff, maxDiscount: "%20", approval: true },
    { name: "Ahmet Kılıç", role: s.roles.staff, maxDiscount: "%20", approval: true },
    { name: "Burak Şahin", role: s.roles.accounting, maxDiscount: "%10", approval: true },
    { name: "Elif Arslan", role: s.roles.staff, maxDiscount: "%0", approval: true },
  ];
}
