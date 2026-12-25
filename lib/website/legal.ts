// Legal notice + privacy notice of a hotel website. A hotel that takes bookings
// needs both from the first day, so they are written from what the PMS knows
// about the hotel and about its own booking engine. Pure and unit-tested.

import type { TenantWebsiteConfig } from "@/lib/website/config";
import type { WebsiteLocale } from "@/lib/website/locale";

export type LegalSection = { heading: string; paragraphs: string[] };
export type WebsiteLegalText = { title: string; imprint: string; phone: string; email: string; taxId: string; privacy: string; sections: LegalSection[] };

const AUTHORITY = "Österreichische Datenschutzbehörde, Barichgasse 40–42, 1030 Wien, dsb.gv.at";

export function websiteLegalText(config: Pick<TenantWebsiteConfig, "name" | "legalName" | "contact" | "analytics">, locale: WebsiteLocale): WebsiteLegalText {
  const controller = config.legalName ?? config.name;
  const contact = [config.contact.email, config.contact.phone].filter(Boolean).join(", ");
  const tracked = Object.keys(config.analytics ?? {}).length > 0;
  const authority = !config.contact.country || /^(AT|Österreich|Austria|Avusturya)$/i.test(config.contact.country.trim());

  if (locale === "en") {
    return {
      title: "Legal notice & privacy",
      imprint: "Legal notice",
      phone: "Phone",
      email: "Email",
      taxId: "VAT ID",
      privacy: "Privacy",
      sections: [
        { heading: "Who is responsible", paragraphs: [`${controller} is responsible for the processing of your data on this website.${contact ? ` Contact: ${contact}.` : ""}`] },
        {
          heading: "What we process when you book",
          paragraphs: [
            "Your name, email address, phone number, travel dates, number and age of guests, your requests and, where we ask for them, address and date of birth. We need this to handle your request and your stay (Art. 6(1)(b) GDPR).",
            "Accommodation providers must register their guests by law. We also keep booking and invoice records for as long as tax law requires (Art. 6(1)(c) GDPR). After that the data is deleted.",
          ],
        },
        {
          heading: "Who receives the data",
          paragraphs: [
            "The website, the booking engine and our hotel software are run for us by MeinHotel PMS (Fures Tech) and its hosting, database and email providers. They may use the data only on our behalf. Where the law requires it, we pass registration data on to authorities.",
          ],
        },
        {
          heading: "Visiting the website",
          paragraphs: [
            "When you open a page, technically necessary data such as your IP address, time and browser is processed to deliver the page and protect it from misuse (Art. 6(1)(f) GDPR).",
            tracked ? "We measure the use of our website. Analytics services are loaded only as far as they are set up by us; ask us for details at any time." : "We set no advertising or analytics cookies.",
            "The map on the contact page is loaded from OpenStreetMap only after you click on it.",
          ],
        },
        {
          heading: "Your rights",
          paragraphs: [
            "You have the right to access, rectification, erasure, restriction, data portability and objection. A message to us is enough.",
            authority ? `You can also lodge a complaint with the data protection authority: ${AUTHORITY}.` : "You can also lodge a complaint with your data protection authority.",
          ],
        },
      ],
    };
  }

  if (locale === "tr") {
    return {
      title: "Künye ve gizlilik",
      imprint: "Künye",
      phone: "Telefon",
      email: "E-posta",
      taxId: "Vergi no.",
      privacy: "Gizlilik",
      sections: [
        { heading: "Sorumlu", paragraphs: [`Bu web sitesinde verilerinizin işlenmesinden ${controller} sorumludur.${contact ? ` İletişim: ${contact}.` : ""}`] },
        {
          heading: "Rezervasyonda işlenen veriler",
          paragraphs: [
            "Adınız, e-posta adresiniz, telefon numaranız, seyahat tarihleriniz, misafir sayısı ve yaşları, istekleriniz ve istediğimiz durumlarda adres ve doğum tarihi. Bunlara talebinizi ve konaklamanızı yürütmek için ihtiyaç duyarız (GDPR md. 6/1-b).",
            "Konaklama işletmeleri misafirlerini yasal olarak kaydetmek zorundadır. Rezervasyon ve fatura kayıtlarını da vergi mevzuatının öngördüğü süre boyunca saklarız (GDPR md. 6/1-c). Süre dolunca veriler silinir.",
          ],
        },
        {
          heading: "Verileri alanlar",
          paragraphs: [
            "Web sitesini, rezervasyon motorunu ve otel yazılımımızı bizim adımıza MeinHotel PMS (Fures Tech) ile onun barındırma, veri tabanı ve e-posta sağlayıcıları çalıştırır. Verileri yalnızca bizim adımıza kullanabilirler. Yasa gerektirdiğinde kayıt verilerini yetkili makamlara iletiriz.",
          ],
        },
        {
          heading: "Web sitesini ziyaret",
          paragraphs: [
            "Bir sayfayı açtığınızda, sayfayı sunmak ve kötüye kullanımı önlemek için IP adresi, zaman ve tarayıcı gibi teknik olarak gerekli veriler işlenir (GDPR md. 6/1-f).",
            tracked ? "Web sitemizin kullanımını ölçüyoruz. Analiz hizmetleri yalnızca bizim kurduğumuz ölçüde yüklenir; ayrıntıları istediğiniz zaman bize sorabilirsiniz." : "Reklam veya analiz çerezi kullanmıyoruz.",
            "İletişim sayfasındaki harita, yalnızca tıkladığınızda OpenStreetMap'ten yüklenir.",
          ],
        },
        {
          heading: "Haklarınız",
          paragraphs: [
            "Bilgi alma, düzeltme, silme, kısıtlama, veri taşınabilirliği ve itiraz haklarına sahipsiniz. Bize yazmanız yeterlidir.",
            authority ? `Ayrıca veri koruma makamına şikâyette bulunabilirsiniz: ${AUTHORITY}.` : "Ayrıca bulunduğunuz yerdeki veri koruma makamına şikâyette bulunabilirsiniz.",
          ],
        },
      ],
    };
  }

  return {
    title: "Impressum & Datenschutz",
    imprint: "Impressum",
    phone: "Telefon",
    email: "E-Mail",
    taxId: "UID",
    privacy: "Datenschutz",
    sections: [
      { heading: "Verantwortlich", paragraphs: [`Für die Verarbeitung Ihrer Daten auf dieser Website ist ${controller} verantwortlich.${contact ? ` Kontakt: ${contact}.` : ""}`] },
      {
        heading: "Welche Daten wir bei einer Buchung verarbeiten",
        paragraphs: [
          "Name, E-Mail-Adresse, Telefonnummer, Reisedaten, Anzahl und Alter der Gäste, Ihre Wünsche und, soweit abgefragt, Adresse und Geburtsdatum. Wir brauchen diese Daten, um Ihre Anfrage und Ihren Aufenthalt abzuwickeln (Art. 6 Abs. 1 lit. b DSGVO).",
          "Beherbergungsbetriebe müssen ihre Gäste nach dem Meldegesetz erfassen. Buchungs- und Rechnungsunterlagen bewahren wir außerdem so lange auf, wie das Steuerrecht es verlangt (Art. 6 Abs. 1 lit. c DSGVO). Danach werden die Daten gelöscht.",
        ],
      },
      {
        heading: "Wer die Daten erhält",
        paragraphs: [
          "Website, Buchungsstrecke und Hotelsoftware betreibt für uns MeinHotel PMS (Fures Tech) mit seinen Anbietern für Hosting, Datenbank und E-Mail-Versand. Sie dürfen die Daten nur in unserem Auftrag verwenden. Wo das Gesetz es verlangt, geben wir Meldedaten an Behörden weiter.",
        ],
      },
      {
        heading: "Besuch der Website",
        paragraphs: [
          "Beim Aufruf einer Seite werden technisch notwendige Daten wie IP-Adresse, Zeitpunkt und Browser verarbeitet, um die Seite auszuliefern und vor Missbrauch zu schützen (Art. 6 Abs. 1 lit. f DSGVO).",
          tracked ? "Wir messen die Nutzung unserer Website. Analysedienste werden nur geladen, soweit wir sie eingerichtet haben; Einzelheiten nennen wir Ihnen jederzeit." : "Wir setzen keine Werbe- oder Analyse-Cookies.",
          "Die Karte auf der Kontaktseite wird erst nach Ihrem Klick von OpenStreetMap geladen.",
        ],
      },
      {
        heading: "Ihre Rechte",
        paragraphs: [
          "Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch. Eine Nachricht an uns genügt.",
          authority ? `Außerdem können Sie sich bei der Datenschutzbehörde beschweren: ${AUTHORITY}.` : "Außerdem können Sie sich bei Ihrer Datenschutzbehörde beschweren.",
        ],
      },
    ],
  };
}
