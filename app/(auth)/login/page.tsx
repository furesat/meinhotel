import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard, AuthLegalLinks, AuthNotice, authLinkClass, param, type AuthSearchParams } from "@/components/system/auth-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { getAccountStrings } from "@/lib/account/i18n";
import { safeNextPath } from "@/lib/account/session";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { loginAction } from "@/server/actions/auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = getAccountStrings(await getAppLanguage());
  return { title: `${t.loginTitle} | MeinHotel PMS`, description: t.loginSubtitle, alternates: { canonical: "/login" } };
}

export default async function LoginPage({ searchParams }: { searchParams?: AuthSearchParams }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const { auth } = await getTranslations();
  const t = getAccountStrings(language);
  const demo = {
    de: { title: "Das echte PMS testen", detail: "Mit Demo-Code im separaten Musterhotel anmelden" },
    en: { title: "Try the real PMS", detail: "Enter the demo code to explore a separate sample hotel" },
    tr: { title: "Gerçek PMS demosuna gir", detail: "Demo şifresiyle ayrı bir örnek otelde sistemi dene" },
  }[language];

  return (
    <AuthCard title={t.loginTitle} subtitle={t.loginSubtitle}>
      <AuthNotice language={language} error={param(params, "error")} message={param(params, "message")} />
      <form action={loginAction} className="space-y-4">
        <input type="hidden" name="next" value={safeNextPath(param(params, "next"))} />
        <div className="space-y-2">
          <Label htmlFor="email">{auth.email}</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <Label htmlFor="password">{auth.password}</Label>
            <Link href="/login/forgot" className={authLinkClass}>{t.forgotLink}</Link>
          </div>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <SubmitButton className="w-full">{auth.login}</SubmitButton>
      </form>
      <p className="mt-5 text-center"><Link href="/register" className={authLinkClass}>{t.registerCta}</Link></p>
      <Link href="/demo" className="mt-5 flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border border-indigo-400/50 bg-indigo-500/10 px-4 py-3 text-center transition hover:bg-indigo-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500">
        <span className="text-sm font-bold text-indigo-600 dark:text-indigo-300">{demo.title} →</span>
        <span className="text-xs text-muted-foreground">{demo.detail}</span>
      </Link>
      <AuthLegalLinks language={language} />
    </AuthCard>
  );
}
