import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard, AuthLegalLinks, AuthNotice, authLinkClass, param, type AuthSearchParams } from "@/components/system/auth-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { getAccountStrings } from "@/lib/account/i18n";
import { MIN_PASSWORD_LENGTH } from "@/lib/account/session";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { signUpAction } from "@/server/actions/auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = getAccountStrings(await getAppLanguage());
  return { title: `${t.registerTitle} | MeinHotel PMS`, description: t.registerSubtitle, alternates: { canonical: "/register" } };
}

export default async function RegisterPage({ searchParams }: { searchParams?: AuthSearchParams }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const { auth } = await getTranslations();
  const t = getAccountStrings(language);

  return (
    <AuthCard title={t.registerTitle} subtitle={t.registerSubtitle}>
      <AuthNotice language={language} error={param(params, "error")} />
      <form action={signUpAction} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">{auth.email}</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">{auth.password}</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} aria-describedby="password-hint" />
          <p id="password-hint" className="text-xs text-muted-foreground">{t.passwordHint}</p>
        </div>
        <SubmitButton className="w-full">{t.registerSubmit}</SubmitButton>
      </form>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        {t.privacyHint} <Link href="/datenschutz" className="underline underline-offset-4">{t.privacy}</Link>
      </p>
      <p className="mt-5 text-center"><Link href="/login" className={authLinkClass}>{t.haveAccount}</Link></p>
      <AuthLegalLinks language={language} />
    </AuthCard>
  );
}
