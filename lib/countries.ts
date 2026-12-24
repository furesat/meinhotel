// ISO 3166-1 alpha-2 country codes and their display names. The names are
// CLDR names frozen into the source, already sorted per language: Node and the
// browser ship different ICU versions ("Hongkong" vs "Sonderverwaltungsregion
// Hongkong"), so building the list with Intl.DisplayNames in a client component
// made the server HTML differ from the client and React threw the page away.

export const ISO_COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AR", "AT", "AU", "AW", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BM", "BN", "BO", "BR",
  "BS", "BT", "BW", "BY", "BZ", "CA", "CD", "CF", "CG", "CH", "CI", "CL", "CM",
  "CN", "CO", "CR", "CU", "CV", "CY", "CZ", "DE", "DJ", "DK", "DM", "DO", "DZ",
  "EC", "EE", "EG", "ER", "ES", "ET", "FI", "FJ", "FM", "FR", "GA", "GB", "GD",
  "GE", "GH", "GI", "GM", "GN", "GQ", "GR", "GT", "GW", "GY", "HK", "HN", "HR",
  "HT", "HU", "ID", "IE", "IL", "IN", "IQ", "IR", "IS", "IT", "JM", "JO", "JP",
  "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ", "LA", "LB",
  "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY", "MA", "MC", "MD", "ME",
  "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MR", "MT", "MU", "MV", "MW", "MX",
  "MY", "MZ", "NA", "NE", "NG", "NI", "NL", "NO", "NP", "NR", "NZ", "OM", "PA",
  "PE", "PG", "PH", "PK", "PL", "PR", "PT", "PW", "PY", "QA", "RO", "RS", "RU",
  "RW", "SA", "SB", "SC", "SD", "SE", "SG", "SI", "SK", "SL", "SM", "SN", "SO",
  "SR", "SS", "ST", "SV", "SY", "SZ", "TD", "TG", "TH", "TJ", "TL", "TM", "TN",
  "TO", "TR", "TT", "TV", "TW", "TZ", "UA", "UG", "US", "UY", "UZ", "VA", "VC",
  "VE", "VN", "VU", "WS", "XK", "YE", "ZA", "ZM", "ZW",
] as const;

export type CountryCode = (typeof ISO_COUNTRY_CODES)[number];

// Each entry is the two-letter code directly followed by its name.
const SORTED_NAMES: Record<string, string> = {
  de: "AFAfghanistan|EGÄgypten|ALAlbanien|DZAlgerien|ADAndorra|AOAngola|AIAnguilla|AGAntigua und Barbuda|GQÄquatorialguinea|ARArgentinien|AMArmenien|AWAruba|AZAserbaidschan|ETÄthiopien|AUAustralien|BSBahamas|BHBahrain|BDBangladesch|BBBarbados|BYBelarus|BEBelgien|BZBelize|BJBenin|BMBermuda|BTBhutan|BOBolivien|BABosnien und Herzegowina|BWBotsuana|BRBrasilien|BNBrunei Darussalam|BGBulgarien|BFBurkina Faso|BIBurundi|CVCabo Verde|CLChile|CNChina|CRCosta Rica|CICôte d’Ivoire|DKDänemark|DEDeutschland|DMDominica|DODominikanische Republik|DJDschibuti|ECEcuador|SVEl Salvador|EREritrea|EEEstland|SZEswatini|FJFidschi|FIFinnland|FRFrankreich|GAGabun|GMGambia|GEGeorgien|GHGhana|GIGibraltar|GDGrenada|GRGriechenland|GTGuatemala|GNGuinea|GWGuinea-Bissau|GYGuyana|HTHaiti|HNHonduras|INIndien|IDIndonesien|IQIrak|IRIran|IEIrland|ISIsland|ILIsrael|ITItalien|JMJamaika|JPJapan|YEJemen|JOJordanien|KYKaimaninseln|KHKambodscha|CMKamerun|CAKanada|KZKasachstan|QAKatar|KEKenia|KGKirgisistan|KIKiribati|COKolumbien|KMKomoren|CGKongo-Brazzaville|CDKongo-Kinshasa|XKKosovo|HRKroatien|CUKuba|KWKuwait|LALaos|LSLesotho|LVLettland|LBLibanon|LRLiberia|LYLibyen|LILiechtenstein|LTLitauen|LULuxemburg|MGMadagaskar|MWMalawi|MYMalaysia|MVMalediven|MLMali|MTMalta|MAMarokko|MHMarshallinseln|MRMauretanien|MUMauritius|MXMexiko|FMMikronesien|MCMonaco|MNMongolei|MEMontenegro|MZMosambik|MMMyanmar|NANamibia|NRNauru|NPNepal|NZNeuseeland|NINicaragua|NLNiederlande|NENiger|NGNigeria|KPNordkorea|MKNordmazedonien|NONorwegen|OMOman|ATÖsterreich|PKPakistan|PWPalau|PAPanama|PGPapua-Neuguinea|PYParaguay|PEPeru|PHPhilippinen|PLPolen|PTPortugal|PRPuerto Rico|MDRepublik Moldau|RWRuanda|RORumänien|RURussland|SBSalomonen|ZMSambia|WSSamoa|SMSan Marino|STSão Tomé und Príncipe|SASaudi-Arabien|SESchweden|CHSchweiz|SNSenegal|RSSerbien|SCSeychellen|SLSierra Leone|ZWSimbabwe|SGSingapur|SKSlowakei|SISlowenien|SOSomalia|HKSonderverwaltungsregion Hongkong|MOSonderverwaltungsregion Macau|ESSpanien|LKSri Lanka|KNSt. Kitts und Nevis|LCSt. Lucia|VCSt. Vincent und die Grenadinen|ZASüdafrika|SDSudan|KRSüdkorea|SSSüdsudan|SRSuriname|SYSyrien|TJTadschikistan|TWTaiwan|TZTansania|THThailand|TLTimor-Leste|TGTogo|TOTonga|TTTrinidad und Tobago|TDTschad|CZTschechien|TNTunesien|TRTürkei|TMTurkmenistan|TVTuvalu|UGUganda|UAUkraine|HUUngarn|UYUruguay|UZUsbekistan|VUVanuatu|VAVatikanstadt|VEVenezuela|AEVereinigte Arabische Emirate|USVereinigte Staaten|GBVereinigtes Königreich|VNVietnam|CFZentralafrikanische Republik|CYZypern",
  en: "AFAfghanistan|ALAlbania|DZAlgeria|ADAndorra|AOAngola|AIAnguilla|AGAntigua & Barbuda|ARArgentina|AMArmenia|AWAruba|AUAustralia|ATAustria|AZAzerbaijan|BSBahamas|BHBahrain|BDBangladesh|BBBarbados|BYBelarus|BEBelgium|BZBelize|BJBenin|BMBermuda|BTBhutan|BOBolivia|BABosnia & Herzegovina|BWBotswana|BRBrazil|BNBrunei|BGBulgaria|BFBurkina Faso|BIBurundi|KHCambodia|CMCameroon|CACanada|CVCape Verde|KYCayman Islands|CFCentral African Republic|TDChad|CLChile|CNChina|COColombia|KMComoros|CGCongo - Brazzaville|CDCongo - Kinshasa|CRCosta Rica|CICôte d’Ivoire|HRCroatia|CUCuba|CYCyprus|CZCzechia|DKDenmark|DJDjibouti|DMDominica|DODominican Republic|ECEcuador|EGEgypt|SVEl Salvador|GQEquatorial Guinea|EREritrea|EEEstonia|SZEswatini|ETEthiopia|FJFiji|FIFinland|FRFrance|GAGabon|GMGambia|GEGeorgia|DEGermany|GHGhana|GIGibraltar|GRGreece|GDGrenada|GTGuatemala|GNGuinea|GWGuinea-Bissau|GYGuyana|HTHaiti|HNHonduras|HKHong Kong SAR China|HUHungary|ISIceland|INIndia|IDIndonesia|IRIran|IQIraq|IEIreland|ILIsrael|ITItaly|JMJamaica|JPJapan|JOJordan|KZKazakhstan|KEKenya|KIKiribati|XKKosovo|KWKuwait|KGKyrgyzstan|LALaos|LVLatvia|LBLebanon|LSLesotho|LRLiberia|LYLibya|LILiechtenstein|LTLithuania|LULuxembourg|MOMacao SAR China|MGMadagascar|MWMalawi|MYMalaysia|MVMaldives|MLMali|MTMalta|MHMarshall Islands|MRMauritania|MUMauritius|MXMexico|FMMicronesia|MDMoldova|MCMonaco|MNMongolia|MEMontenegro|MAMorocco|MZMozambique|MMMyanmar (Burma)|NANamibia|NRNauru|NPNepal|NLNetherlands|NZNew Zealand|NINicaragua|NENiger|NGNigeria|KPNorth Korea|MKNorth Macedonia|NONorway|OMOman|PKPakistan|PWPalau|PAPanama|PGPapua New Guinea|PYParaguay|PEPeru|PHPhilippines|PLPoland|PTPortugal|PRPuerto Rico|QAQatar|RORomania|RURussia|RWRwanda|WSSamoa|SMSan Marino|STSão Tomé & Príncipe|SASaudi Arabia|SNSenegal|RSSerbia|SCSeychelles|SLSierra Leone|SGSingapore|SKSlovakia|SISlovenia|SBSolomon Islands|SOSomalia|ZASouth Africa|KRSouth Korea|SSSouth Sudan|ESSpain|LKSri Lanka|KNSt. Kitts & Nevis|LCSt. Lucia|VCSt. Vincent & Grenadines|SDSudan|SRSuriname|SESweden|CHSwitzerland|SYSyria|TWTaiwan|TJTajikistan|TZTanzania|THThailand|TLTimor-Leste|TGTogo|TOTonga|TTTrinidad & Tobago|TNTunisia|TRTürkiye|TMTurkmenistan|TVTuvalu|UGUganda|UAUkraine|AEUnited Arab Emirates|GBUnited Kingdom|USUnited States|UYUruguay|UZUzbekistan|VUVanuatu|VAVatican City|VEVenezuela|VNVietnam|YEYemen|ZMZambia|ZWZimbabwe",
  tr: "AFAfganistan|DEAlmanya|USAmerika Birleşik Devletleri|ADAndorra|AOAngola|AIAnguilla|AGAntigua ve Barbuda|ARArjantin|ALArnavutluk|AWAruba|AUAvustralya|ATAvusturya|AZAzerbaycan|BSBahamalar|BHBahreyn|BDBangladeş|BBBarbados|BYBelarus|BEBelçika|BZBelize|BJBenin|BMBermuda|AEBirleşik Arap Emirlikleri|GBBirleşik Krallık|BOBolivya|BABosna-Hersek|BWBotsvana|BRBrezilya|BNBrunei|BGBulgaristan|BFBurkina Faso|BIBurundi|BTButan|CVCabo Verde|KYCayman Adaları|GICebelitarık|DZCezayir|DJCibuti|CICôte d’Ivoire|TDÇad|CZÇekya|CNÇin|HKÇin Hong Kong ÖİB|MOÇin Makao ÖİB|DKDanimarka|DODominik Cumhuriyeti|DMDominika|ECEkvador|GQEkvator Ginesi|SVEl Salvador|IDEndonezya|EREritre|AMErmenistan|EEEstonya|SZEsvatini|ETEtiyopya|MAFas|FJFiji|PHFilipinler|FIFinlandiya|FRFransa|GAGabon|GMGambiya|GHGana|GNGine|GWGine-Bissau|GDGrenada|GTGuatemala|GYGuyana|ZAGüney Afrika|KRGüney Kore|SSGüney Sudan|GEGürcistan|HTHaiti|HRHırvatistan|INHindistan|NLHollanda|HNHonduras|IQIrak|IRİran|IEİrlanda|ESİspanya|ILİsrail|SEİsveç|CHİsviçre|ITİtalya|ISİzlanda|JMJamaika|JPJaponya|KHKamboçya|CMKamerun|CAKanada|MEKaradağ|QAKatar|KZKazakistan|KEKenya|CYKıbrıs|KGKırgızistan|KIKiribati|COKolombiya|KMKomorlar|CGKongo - Brazavil|CDKongo - Kinşasa|XKKosova|CRKosta Rika|KWKuveyt|KPKuzey Kore|MKKuzey Makedonya|CUKüba|LALaos|LSLesotho|LVLetonya|LRLiberya|LYLibya|LILiechtenstein|LTLitvanya|LBLübnan|LULüksemburg|HUMacaristan|MGMadagaskar|MWMalavi|MVMaldivler|MYMalezya|MLMali|MTMalta|MHMarshall Adaları|MUMauritius|MXMeksika|EGMısır|FMMikronezya|MNMoğolistan|MDMoldova|MCMonako|MRMoritanya|MZMozambik|MMMyanmar (Burma)|NANamibya|NRNauru|NPNepal|NENijer|NGNijerya|NINikaragua|NONorveç|CFOrta Afrika Cumhuriyeti|UZÖzbekistan|PKPakistan|PWPalau|PAPanama|PGPapua Yeni Gine|PYParaguay|PEPeru|PLPolonya|PTPortekiz|PRPorto Riko|RORomanya|RWRuanda|RURusya|KNSaint Kitts ve Nevis|LCSaint Lucia|VCSaint Vincent ve Grenadinler|WSSamoa|SMSan Marino|STSao Tome ve Principe|SNSenegal|SCSeyşeller|RSSırbistan|SLSierra Leone|SGSingapur|SKSlovakya|SISlovenya|SBSolomon Adaları|SOSomali|LKSri Lanka|SDSudan|SRSurinam|SYSuriye|SASuudi Arabistan|CLŞili|TJTacikistan|TZTanzanya|THTayland|TWTayvan|TLTimor-Leste|TGTogo|TOTonga|TTTrinidad ve Tobago|TNTunus|TVTuvalu|TRTürkiye|TMTürkmenistan|UGUganda|UAUkrayna|OMUmman|UYUruguay|JOÜrdün|VUVanuatu|VAVatikan|VEVenezuela|VNVietnam|YEYemen|NZYeni Zelanda|GRYunanistan|ZMZambiya|ZWZimbabve",
};

const cache = new Map<string, [string, string][]>();

/** Localized [code, "Name (CODE)"] pairs sorted by display name for <select> options. */
export function getCountryOptions(language: string): [string, string][] {
  const key = SORTED_NAMES[language] ? language : "de";
  let options = cache.get(key);
  if (!options) {
    options = SORTED_NAMES[key].split("|").map((entry): [string, string] => {
      const code = entry.slice(0, 2);
      return [code, `${entry.slice(2)} (${code})`];
    });
    cache.set(key, options);
  }
  return options;
}

/** Plain localized country name ("Österreich"); unknown codes are returned as they are. */
export function getCountryName(code: string | null | undefined, language: string): string {
  if (!code) return "";
  const match = getCountryOptions(language).find(([candidate]) => candidate === code.trim().toUpperCase());
  return match ? match[1].slice(0, -5) : code;
}
