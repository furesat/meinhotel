import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/ui/brand-logo";
import { getAppLanguage } from "@/lib/i18n";
import { PMS_PRIVACY } from "@/lib/legal/pms-privacy";

export async function generateMetadata(): Promise<Metadata> {
  const t = PMS_PRIVACY[await getAppLanguage()];
  return { title: `${t.title} | MeinHotel PMS`, description: t.description, alternates: { canonical: "/datenschutz" } };
}

export default async function PrivacyPage() {
  const t = PMS_PRIVACY[await getAppLanguage()];
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 py-12">
      <BrandLogo className="mb-8 block h-8 w-fit max-w-full self-start" />
      <h1 className="text-3xl font-bold tracking-tight">{t.title}</h1>
      <p className="mt-4 leading-relaxed text-muted-foreground">{t.intro}</p>
      {t.sections.map((section) => (
        <section key={section.heading} className="mt-8">
          <h2 className="text-lg font-semibold">{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="mt-2 leading-relaxed text-muted-foreground">{paragraph}</p>
          ))}
        </section>
      ))}
      <Link href="/login" className="mt-10 inline-block text-sm font-medium text-indigo-700 underline underline-offset-4 hover:text-indigo-600">
        ← {t.back}
      </Link>
    </main>
  );
}
