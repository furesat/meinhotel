import type { Metadata } from "next";
import { AuthCard, AuthNotice, param, type AuthSearchParams } from "@/components/system/auth-card";
import { PasswordForm } from "@/components/system/password-form";
import { getAccountStrings } from "@/lib/account/i18n";
import { openedByMailLink } from "@/lib/account/session";
import { requireUser } from "@/lib/auth";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "MeinHotel PMS", robots: { index: false } };

/** Where the links "forgot password" and "accept invitation" end. */
export default async function SetPasswordPage({ searchParams }: { searchParams?: AuthSearchParams }) {
  const params = await searchParams;
  const user = await requireUser();
  const language = await getAppLanguage();
  const t = getAccountStrings(language);
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();

  return (
    <AuthCard title={t.passwordSetTitle} subtitle={t.passwordSetSubtitle}>
      <AuthNotice language={language} error={param(params, "error")} />
      <PasswordForm t={t} page="password" askCurrent={!openedByMailLink(data.session?.access_token)} email={user.email ?? ""} />
    </AuthCard>
  );
}
