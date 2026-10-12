import type { Metadata } from "next";
import Link from "next/link";
import { enterRealDemo } from "@/server/actions/demo";
import { getAppLanguage } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "MeinHotel | Live PMS demo",
  description: "Explore MeinHotel's actual hotel management software with a dedicated fictional demo hotel.",
  robots: { index: false, follow: false },
};

const dictionary = {
  de: {
    heading: "Das echte MeinHotel PMS testen",
    body: "Dieser Zugang öffnet die echte Anwendung mit einem separaten Musterhotel. Die vollständigen PMS-Module stehen zum Ausprobieren bereit.",
    code: "Demo-Passwort",
    submit: "Echtes PMS öffnen",
    warning: "Nur Demo-Daten verwenden: Änderungen an diesem gemeinsamen Musterhotel können für andere Besucher sichtbar sein.",
    invalid: "Das Demo-Passwort ist nicht korrekt.",
    unavailable: "Der Demo-Zugang wird noch eingerichtet. Bitte versuchen Sie es später erneut.",
    back: "Zur Anmeldung",
    setup: "Der Zugang zum Musterhotel wird derzeit eingerichtet.",
  },
  en: {
    heading: "Try the real MeinHotel PMS",
    body: "This sign-in opens the actual application with a separate sample hotel. Explore the complete PMS modules.",
    code: "Demo password",
    submit: "Open the real PMS",
    warning: "Use sample data only: changes to this shared demo hotel may be visible to other visitors.",
    invalid: "The demo password is incorrect.",
    unavailable: "The demo account is being set up. Please try again later.",
    back: "Back to sign-in",
    setup: "The sample hotel access is currently being configured.",
  },
  tr: {
    heading: "Gerçek MeinHotel PMS'yi dene",
    body: "Bu giriş, ayrı bir örnek otel hesabıyla doğrudan gerçek uygulamayı açar. PMS'nin tüm modüllerini aynı sistem üzerinden inceleyebilirsin.",
    code: "Demo giriş şifresi",
    submit: "Gerçek PMS'ye gir",
    warning: "Yalnızca örnek bilgi kullan: paylaşılan demo otelde yaptığın değişiklikleri diğer ziyaretçiler de görebilir.",
    invalid: "Demo giriş şifresi yanlış.",
    unavailable: "Demo hesabının kurulumu henüz tamamlanmadı. Lütfen daha sonra tekrar dene.",
    back: "Giriş sayfasına dön",
    setup: "Örnek otel hesabı şu anda hazırlanıyor.",
  },
} as const;

type Props = { searchParams?: Promise<{ error?: string }> };

export default async function DemoPage({ searchParams }: Props) {
  const lang = await getAppLanguage();
  const t = dictionary[lang];
  const error = (await searchParams)?.error;
  const configured = Boolean(
    process.env.DEMO_USER_EMAIL && process.env.DEMO_HOTEL_ID,
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl items-center px-4 py-12">
      <section className="w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-8">
        <span className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
          MeinHotel · PMS DEMO
        </span>
        <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{t.heading}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{t.body}</p>
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {t.warning}
        </p>
        {error === "invalid" ? (
          <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{t.invalid}</p>
        ) : null}
        {error === "unavailable" ? (
          <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{t.unavailable}</p>
        ) : null}
        {configured ? (
          <form action={enterRealDemo} className="mt-6 space-y-4">
            <label htmlFor="demo_access_code" className="block text-sm font-semibold">{t.code}</label>
            <input
              id="demo_access_code"
              name="demo_access_code"
              type="password"
              autoComplete="off"
              required
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
            />
            <button type="submit" className="w-full rounded-xl bg-indigo-600 px-4 py-3 font-semibold text-white transition hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
              {t.submit} →
            </button>
          </form>
        ) : (
          <p className="mt-6 rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t.setup}</p>
        )}
        <Link href="/login" className="mt-5 inline-block text-sm font-medium text-indigo-700 underline underline-offset-4 hover:text-indigo-600 dark:text-indigo-300">
          ← {t.back}
        </Link>
        <Link href="/impressum" className="mt-5 ml-4 inline-block text-sm text-muted-foreground underline-offset-4 hover:underline">
          Impressum
        </Link>
      </section>
    </main>
  );
}
