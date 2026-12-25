// Privacy notice of the PMS itself (app.fures.tech): the people who register and
// work in it. Written from what the application really does — change it together
// with the code. Guests' data is processed on behalf of each hotel; see
// lib/website/legal.ts for the hotels' own notice.

import type { SupportedLocale } from "@/lib/localization/registry";

export type PrivacySection = { heading: string; paragraphs: string[] };
export type PmsPrivacyText = { title: string; description: string; intro: string; sections: PrivacySection[]; back: string };

const AUTHORITY = "Österreichische Datenschutzbehörde, Barichgasse 40–42, 1030 Wien, dsb.gv.at";

export const PMS_PRIVACY: Record<SupportedLocale, PmsPrivacyText> = {
  de: {
    title: "Datenschutz",
    description: "Welche Daten MeinHotel PMS verarbeitet, wozu und welche Rechte Sie haben.",
    intro: "Diese Erklärung gilt für die Anmeldung und die Arbeit in MeinHotel PMS. Für die Website eines Hotels und für Buchungen gilt die Datenschutzerklärung des jeweiligen Hotels.",
    sections: [
      { heading: "Verantwortlich", paragraphs: ["Furkan Yonat (Fures Tech), Maria Alm, Österreich. E-Mail: office@fures.tech, Telefon: +43 664 99735268."] },
      {
        heading: "Ihr Konto",
        paragraphs: [
          "Wir speichern Ihre E-Mail-Adresse, Ihr Passwort in verschlüsselter Form, den Zeitpunkt Ihrer Anmeldungen und Ihre Rolle im Hotel. Ohne diese Daten können Sie das System nicht nutzen (Art. 6 Abs. 1 lit. b DSGVO). Sie bleiben gespeichert, solange Ihr Konto besteht.",
          "Wichtige Vorgänge wie Buchungen, Zahlungen und Rollenänderungen werden mit dem ausführenden Konto protokolliert, damit das Hotel sie nachvollziehen kann (Art. 6 Abs. 1 lit. f DSGVO).",
        ],
      },
      { heading: "Gästedaten", paragraphs: ["Gästedaten verarbeiten wir nur im Auftrag des jeweiligen Hotels (Art. 28 DSGVO). Verantwortlich ist das Hotel. Anfragen von Gästen richten Sie bitte direkt an das Hotel."] },
      {
        heading: "Dienstleister",
        paragraphs: [
          "Netlify (Betrieb der Anwendung), Supabase (Datenbank und Anmeldung) und, wenn eingerichtet, Resend (Versand von E-Mails). Soweit dabei Daten außerhalb der EU verarbeitet werden, geschieht das auf Grundlage der Garantien nach Art. 44 ff. DSGVO.",
          "Wechselkurse rufen wir bei exchangerate.host ab. Dabei werden keine personenbezogenen Daten übertragen.",
        ],
      },
      { heading: "Cookies und Speicher im Browser", paragraphs: ["Wir verwenden nur, was für den Betrieb nötig ist: ein Cookie für Ihre Anmeldung, eines für die gewählte Sprache und Einstellungen der Oberfläche wie Farbschema und Fensterpositionen. Es gibt keine Werbung und kein Tracking."] },
      { heading: "Zugriffsdaten", paragraphs: ["Beim Aufruf werden IP-Adresse, Zeitpunkt und Browser verarbeitet, um die Seite auszuliefern und Missbrauch zu verhindern, etwa durch das Begrenzen von Anmeldeversuchen (Art. 6 Abs. 1 lit. f DSGVO)."] },
      { heading: "Ihre Rechte", paragraphs: ["Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch. Eine Nachricht an office@fures.tech genügt.", `Außerdem können Sie sich bei der Datenschutzbehörde beschweren: ${AUTHORITY}.`] },
    ],
    back: "Zur Anmeldung",
  },
  en: {
    title: "Privacy",
    description: "Which data MeinHotel PMS processes, why, and which rights you have.",
    intro: "This notice covers signing in to and working in MeinHotel PMS. A hotel's own website and its bookings are covered by that hotel's privacy notice.",
    sections: [
      { heading: "Who is responsible", paragraphs: ["Furkan Yonat (Fures Tech), Maria Alm, Austria. Email: office@fures.tech, phone: +43 664 99735268."] },
      {
        heading: "Your account",
        paragraphs: [
          "We store your email address, your password in encrypted form, the time of your sign-ins and your role in the hotel. You cannot use the system without this data (Art. 6(1)(b) GDPR). It is kept for as long as your account exists.",
          "Important actions such as bookings, payments and role changes are logged with the account that made them, so that the hotel can trace them (Art. 6(1)(f) GDPR).",
        ],
      },
      { heading: "Guest data", paragraphs: ["We process guest data only on behalf of the hotel concerned (Art. 28 GDPR). The hotel is responsible. Guests should contact the hotel directly with requests."] },
      {
        heading: "Service providers",
        paragraphs: [
          "Netlify (running the application), Supabase (database and sign-in) and, where set up, Resend (sending emails). Where data is processed outside the EU, this happens on the basis of the safeguards in Art. 44 et seq. GDPR.",
          "Exchange rates are fetched from exchangerate.host. No personal data is sent.",
        ],
      },
      { heading: "Cookies and browser storage", paragraphs: ["We use only what the system needs: one cookie for your sign-in, one for your language, and interface settings such as colour theme and window positions. There is no advertising and no tracking."] },
      { heading: "Access data", paragraphs: ["When you open a page, your IP address, the time and your browser are processed to deliver the page and prevent misuse, for example by limiting sign-in attempts (Art. 6(1)(f) GDPR)."] },
      { heading: "Your rights", paragraphs: ["You have the right to access, rectification, erasure, restriction, data portability and objection. A message to office@fures.tech is enough.", `You can also lodge a complaint with the data protection authority: ${AUTHORITY}.`] },
    ],
    back: "Back to sign-in",
  },
  tr: {
    title: "Gizlilik",
    description: "MeinHotel PMS hangi verileri neden işler ve hangi haklara sahipsiniz.",
    intro: "Bu metin MeinHotel PMS'e giriş ve sistemde çalışma için geçerlidir. Bir otelin web sitesi ve rezervasyonları için o otelin kendi gizlilik metni geçerlidir.",
    sections: [
      { heading: "Sorumlu", paragraphs: ["Furkan Yonat (Fures Tech), Maria Alm, Avusturya. E-posta: office@fures.tech, telefon: +43 664 99735268."] },
      {
        heading: "Hesabınız",
        paragraphs: [
          "E-posta adresinizi, şifrelenmiş hâlde parolanızı, giriş zamanlarınızı ve oteldeki rolünüzü saklarız. Bu veriler olmadan sistemi kullanamazsınız (GDPR md. 6/1-b). Hesabınız var olduğu sürece saklanır.",
          "Rezervasyon, ödeme ve rol değişikliği gibi önemli işlemler, otel sonradan izleyebilsin diye işlemi yapan hesapla birlikte kaydedilir (GDPR md. 6/1-f).",
        ],
      },
      { heading: "Misafir verileri", paragraphs: ["Misafir verilerini yalnızca ilgili otel adına işleriz (GDPR md. 28). Sorumlu olan oteldir. Misafirler talepleri için doğrudan otele başvurmalıdır."] },
      {
        heading: "Hizmet sağlayıcılar",
        paragraphs: [
          "Netlify (uygulamanın çalıştırılması), Supabase (veri tabanı ve giriş) ve kuruluysa Resend (e-posta gönderimi). Veriler AB dışında işlendiğinde bu, GDPR md. 44 ve devamındaki güvencelere dayanır.",
          "Döviz kurlarını exchangerate.host'tan alırız. Bu sırada kişisel veri gönderilmez.",
        ],
      },
      { heading: "Çerezler ve tarayıcı belleği", paragraphs: ["Yalnızca sistemin çalışması için gerekenleri kullanırız: giriş için bir çerez, dil seçimi için bir çerez ve renk teması, pencere konumu gibi arayüz ayarları. Reklam ve izleme yoktur."] },
      { heading: "Erişim verileri", paragraphs: ["Bir sayfayı açtığınızda, sayfayı sunmak ve örneğin giriş denemelerini sınırlayarak kötüye kullanımı önlemek için IP adresi, zaman ve tarayıcı bilgisi işlenir (GDPR md. 6/1-f)."] },
      { heading: "Haklarınız", paragraphs: ["Bilgi alma, düzeltme, silme, kısıtlama, veri taşınabilirliği ve itiraz haklarına sahipsiniz. office@fures.tech adresine yazmanız yeterlidir.", `Ayrıca veri koruma makamına şikâyette bulunabilirsiniz: ${AUTHORITY}.`] },
    ],
    back: "Girişe dön",
  },
};
