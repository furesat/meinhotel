import type { Metadata } from "next";
import { AuthNotice, param, type AuthSearchParams } from "@/components/system/auth-card";
import { PasswordForm } from "@/components/system/password-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccountStrings } from "@/lib/account/i18n";
import { openedByMailLink } from "@/lib/account/session";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${getAccountStrings(await getAppLanguage()).accountTitle} | MeinHotel PMS` };
}

export default async function AccountPage({ searchParams }: { searchParams?: AuthSearchParams }) {
  const params = await searchParams;
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  const language = await getAppLanguage();
  const t = getAccountStrings(language);
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const facts: [string, string][] = [
    [t.email, user.email ?? "—"],
    [t.hotel, membership?.hotel.name ?? t.noHotel],
    ...(membership ? ([[t.role, t.roles[membership.role] ?? membership.role]] as [string, string][]) : []),
  ];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t.accountTitle}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.accountSubtitle}</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="mt-1 break-words font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t.passwordTitle}</CardTitle></CardHeader>
        <CardContent className="max-w-md">
          <AuthNotice language={language} error={param(params, "error")} message={param(params, "message")} />
          <PasswordForm t={t} page="account" askCurrent={!openedByMailLink(data.session?.access_token)} email={user.email ?? ""} />
        </CardContent>
      </Card>
    </div>
  );
}
