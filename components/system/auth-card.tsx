import Link from "next/link";
import { BrandLogo } from "@/components/ui/brand-logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccountStrings, isAccountErrorKey } from "@/lib/account/i18n";
import type { AppLanguage } from "@/lib/i18n";

export type AuthSearchParams = Promise<Record<string, string | string[] | undefined>>;

export function param(params: Record<string, string | string[] | undefined> | undefined, key: string) {
  const value = params?.[key];
  return typeof value === "string" ? value : undefined;
}

const MESSAGES = ["registered", "forgotSent", "passwordSaved"] as const;

/** Only our own sentences are shown; free text from the address bar never is. */
export function AuthNotice({ language, error, message }: { language: AppLanguage; error?: string; message?: string }) {
  const t = getAccountStrings(language);
  const known = MESSAGES.find((key) => key === message);
  return (
    <>
      {error ? (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {isAccountErrorKey(error) ? t.errors[error] : t.errors.unknown}
        </p>
      ) : null}
      {known ? (
        <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {t[known]}
        </p>
      ) : null}
    </>
  );
}

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <Card className="w-full max-w-md shadow-soft">
      <CardHeader>
        <BrandLogo className="mb-4 block h-8 w-fit max-w-full self-start" />
        <CardTitle>{title}</CardTitle>
        <CardDescription>{subtitle}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function AuthLegalLinks({ language }: { language: AppLanguage }) {
  const t = getAccountStrings(language);
  return (
    <p className="mt-6 flex justify-center gap-5 text-center text-xs">
      <Link href="/impressum" className="py-1 text-muted-foreground underline-offset-4 hover:underline">Impressum</Link>
      <Link href="/datenschutz" className="py-1 text-muted-foreground underline-offset-4 hover:underline">{t.privacy}</Link>
    </p>
  );
}

export const authLinkClass = "text-sm font-medium text-indigo-700 underline-offset-4 hover:underline";
