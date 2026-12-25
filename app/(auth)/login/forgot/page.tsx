import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard, AuthNotice, authLinkClass, param, type AuthSearchParams } from "@/components/system/auth-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { getAccountStrings } from "@/lib/account/i18n";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { requestPasswordResetAction } from "@/server/actions/auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = getAccountStrings(await getAppLanguage());
  return { title: `${t.forgotTitle} | MeinHotel PMS`, robots: { index: false } };
}

export default async function ForgotPasswordPage({ searchParams }: { searchParams?: AuthSearchParams }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const { auth } = await getTranslations();
  const t = getAccountStrings(language);
  const sent = param(params, "message") === "forgotSent";

  return (
    <AuthCard title={t.forgotTitle} subtitle={t.forgotSubtitle}>
      <AuthNotice language={language} error={param(params, "error")} message={param(params, "message")} />
      {sent ? null : (
        <form action={requestPasswordResetAction} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">{auth.email}</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </div>
          <SubmitButton className="w-full">{t.forgotSubmit}</SubmitButton>
        </form>
      )}
      <p className="mt-5 text-center"><Link href="/login" className={authLinkClass}>{t.backToLogin}</Link></p>
    </AuthCard>
  );
}
