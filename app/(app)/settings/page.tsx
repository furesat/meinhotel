import { CreateHotelForm } from "@/components/create-hotel-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentHotel } from "@/lib/auth";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getAppLanguage, getDictionary } from "@/lib/i18n";

type SettingsPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getParam(params: Record<string, string | string[] | undefined> | undefined, key: string) {
  const value = params?.[key];
  return typeof value === "string" ? value : undefined;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const params = await searchParams;
  const error = getParam(params, "error");
  const message = getParam(params, "message");
  const hotel = await getCurrentHotel();
  const language = await getAppLanguage();
  const t = getDictionary(language);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t.settings.title}</h1>
        <p className="text-sm text-muted-foreground">{t.settings.subtitle}</p>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      ) : null}
      {message ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">{message}</div>
      ) : null}

      <Card><CardHeader><CardTitle>{t.shell.language}</CardTitle><CardDescription>{t.settings.languageDesc}</CardDescription></CardHeader><CardContent><LanguageSwitcher language={language} label={t.shell.language} /></CardContent></Card>

      {hotel ? (
        <Card>
          <CardHeader>
            <CardTitle>{hotel.name}</CardTitle>
            <CardDescription>{t.settings.activeTenant}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
            <p>{t.settings.country}: {hotel.country ?? t.settings.notSet}</p>
            <p>{t.settings.timezone}: {hotel.timezone}</p>
            <p>{t.settings.currency}: {hotel.currency}</p>
            <p>{t.settings.legalName}: {hotel.legal_name ?? t.settings.notSet}</p>
          </CardContent>
        </Card>
      ) : (
        <CreateHotelForm />
      )}
    </div>
  );
}
