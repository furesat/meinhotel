import { BrandLogo } from "@/components/ui/brand-logo";
import type { Metadata } from "next";
import Link from "next/link";
import { getAppLanguage } from "@/lib/i18n";
import { PMS_PRIVACY } from "@/lib/legal/pms-privacy";

export const metadata: Metadata = {
  title: "MeinHotel PMS | Impressum",
  description: "Impressum / legal notice of the MeinHotel PMS (app.fures.tech).",
};

// Operator details supplied by the owner; phone + location match fures.tech's published footer.
// The full postal address is still missing (§ 5 ECG) — add it when the owner provides it.
const OPERATOR = { name: "Furkan Yonat", email: "office@fures.tech", phone: "+43 664 99735268" };

const dictionary = {
  de: {
    title: "Impressum",
    operator: "Medieninhaber und verantwortlich für den Inhalt",
    location: "Maria Alm, Salzburgerland, Österreich",
    contact: "Kontakt",
    email: "E-Mail",
    phone: "Telefon",
    product: "MeinHotel PMS ist ein Produkt von Fures Tech, einem Projekt von Tourismus Förder Verband.",
    hotelSites: "Die Websites der einzelnen Hotels werden von den jeweiligen Hotels betrieben; deren Impressum steht auf der jeweiligen Hotel-Website.",
    back: "Zur Anmeldung",
  },
  en: {
    title: "Legal notice (Impressum)",
    operator: "Owner and responsible for the content",
    location: "Maria Alm, Salzburgerland, Austria",
    contact: "Contact",
    email: "Email",
    phone: "Phone",
    product: "MeinHotel PMS is a product of Fures Tech, a project of Tourismus Förder Verband.",
    hotelSites: "Each hotel's website is operated by that hotel; its own legal notice is shown on the hotel website.",
    back: "Back to sign-in",
  },
  tr: {
    title: "Künye (Impressum)",
    operator: "Site sahibi ve içerikten sorumlu",
    location: "Maria Alm, Salzburgerland, Avusturya",
    contact: "İletişim",
    email: "E-posta",
    phone: "Telefon",
    product: "MeinHotel PMS, Tourismus Förder Verband'ın bir projesi olan Fures Tech'in ürünüdür.",
    hotelSites: "Otellerin web siteleri ilgili oteller tarafından işletilir; kendi künyeleri otel sitesinde yer alır.",
    back: "Girişe dön",
  },
} as const;

export default async function ImpressumPage() {
  const language = await getAppLanguage();
  const t = dictionary[language as keyof typeof dictionary] ?? dictionary.de;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 py-12">
      <BrandLogo className="mb-8 block h-8 w-fit max-w-full self-start" />
      <h1 className="text-3xl font-bold tracking-tight">{t.title}</h1>

      <section className="mt-8 rounded-2xl border border-slate-200 p-6 dark:border-slate-700">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t.operator}</h2>
        <p className="mt-2 text-lg font-semibold">{OPERATOR.name}</p>
        <p className="text-sm text-muted-foreground">{t.location}</p>

        <h2 className="mt-6 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t.contact}</h2>
        <p className="mt-2 text-sm">
          {t.email}:{" "}
          <a href={`mailto:${OPERATOR.email}`} className="font-medium text-indigo-700 underline underline-offset-4 dark:text-indigo-300">
            {OPERATOR.email}
          </a>
        </p>
        <p className="mt-1 text-sm">
          {t.phone}:{" "}
          <a href={`tel:${OPERATOR.phone.replace(/\s/g, "")}`} className="font-medium text-indigo-700 underline underline-offset-4 dark:text-indigo-300">
            {OPERATOR.phone}
          </a>
        </p>
      </section>

      <p className="mt-6 text-sm leading-relaxed text-muted-foreground">{t.product}</p>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t.hotelSites}</p>

      <Link href="/login" className="mt-8 inline-block text-sm font-medium text-indigo-700 underline underline-offset-4 hover:text-indigo-600 dark:text-indigo-300">
        ← {t.back}
      </Link>
      <Link href="/datenschutz" className="mt-3 inline-block text-sm font-medium text-indigo-700 underline underline-offset-4 hover:text-indigo-600 dark:text-indigo-300">
        {PMS_PRIVACY[language].title}
      </Link>
    </main>
  );
}
