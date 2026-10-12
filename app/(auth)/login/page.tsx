import Link from "next/link";
import { loginAction, signUpAction } from "@/server/actions/auth";
import { LoginActions } from "@/components/system/login-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getAppLanguage, getTranslations } from "@/lib/i18n";

type LoginPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getParam(params: Record<string, string | string[] | undefined> | undefined, key: string) {
  const value = params?.[key];
  return typeof value === "string" ? value : undefined;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const error = getParam(params, "error");
  const message = getParam(params, "message");
  const t = await getTranslations();
  const language = await getAppLanguage();
  const demo = {
    de: { title: "Das echte PMS testen", detail: "Mit Demo-Code im separaten Musterhotel anmelden" },
    en: { title: "Try the real PMS", detail: "Enter the demo code to explore a separate sample hotel" },
    tr: { title: "Gerçek PMS demosuna gir", detail: "Demo şifresiyle ayrı bir örnek otelde sistemi dene" },
  }[language];

  return (
    <Card className="w-full max-w-md shadow-soft">
      <CardHeader>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="MeinHotel — MyHotel PMS" className="mb-4 h-12 w-auto self-start object-contain" />
        <CardTitle>{t.auth.title}</CardTitle>
        <CardDescription>{t.auth.subtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}
        {message ? (
          <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            {message}
          </div>
        ) : null}

        <form className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">{t.auth.email}</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">{t.auth.password}</Label>
            <Input id="password" name="password" type="password" autoComplete="current-password" required minLength={6} />
          </div>

          <LoginActions loginAction={loginAction} signUpAction={signUpAction} loginLabel={t.auth.login} signUpLabel={t.auth.createAccount} />
        </form>
        <Link href="/demo" className="mt-5 flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border border-indigo-400/50 bg-indigo-500/10 px-4 py-3 text-center transition hover:bg-indigo-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500">
          <span className="text-sm font-bold text-indigo-600 dark:text-indigo-300">{demo.title} →</span>
          <span className="text-xs text-muted-foreground">{demo.detail}</span>
        </Link>
        <p className="mt-5 text-center text-xs">
          <Link href="/impressum" className="text-muted-foreground underline-offset-4 hover:underline">Impressum</Link>
        </p>
      </CardContent>
    </Card>
  );
}
