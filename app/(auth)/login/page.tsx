import { loginAction, signUpAction } from "@/server/actions/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getTranslations } from "@/lib/i18n";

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

          <div className="grid gap-3 sm:grid-cols-2">
            <Button formAction={loginAction} type="submit">{t.auth.login}</Button>
            <Button formAction={signUpAction} type="submit" variant="secondary">{t.auth.createAccount}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
