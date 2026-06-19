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
  const dictionary = getDictionary(language);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Hotel setup und Mandanten-Kontext.</p>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      ) : null}
      {message ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">{message}</div>
      ) : null}

      <Card><CardHeader><CardTitle>{dictionary.language}</CardTitle><CardDescription>Deutsch ist Standard; Türkisch und Englisch sind für die App-Navigation verfügbar.</CardDescription></CardHeader><CardContent><LanguageSwitcher language={language} label={dictionary.language} /></CardContent></Card>

      {hotel ? (
        <Card>
          <CardHeader>
            <CardTitle>{hotel.name}</CardTitle>
            <CardDescription>Dieses Hotel ist aktuell der aktive Mandant.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
            <p>Land: {hotel.country ?? "Nicht gesetzt"}</p>
            <p>Zeitzone: {hotel.timezone}</p>
            <p>Währung: {hotel.currency}</p>
            <p>Legal Name: {hotel.legal_name ?? "Nicht gesetzt"}</p>
          </CardContent>
        </Card>
      ) : (
        <CreateHotelForm />
      )}
    </div>
  );
}
