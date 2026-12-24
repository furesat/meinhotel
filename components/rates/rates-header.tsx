import Link from "next/link";
import type { AppLanguage } from "@/lib/i18n";
import { rateManagementStrings, type RateErrorCode, type RateNoticeCode } from "@/lib/rates/management-i18n";

export type RateSearchParams = Promise<{ message?: string; error?: string }>;

/** Title, way back and the result of the last action – the same on every rate screen. */
export function RatesHeader({ language, title, subtitle, params, children }: {
  language: AppLanguage;
  title: string;
  subtitle?: string;
  params: { message?: string; error?: string };
  children?: React.ReactNode;
}) {
  const t = rateManagementStrings[language];
  // Only known codes are shown; text from the URL never reaches the page.
  const message = Object.hasOwn(t.messages, params.message ?? "") ? t.messages[params.message as RateNoticeCode] : null;
  const error = Object.hasOwn(t.errors, params.error ?? "") ? t.errors[params.error as RateErrorCode] : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard/rates" className="text-sm text-muted-foreground hover:underline">← {t.hub.back}</Link>
          <h1 className="text-2xl font-semibold">{title}</h1>
          {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
        </div>
        {children}
      </div>
      {message ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p> : null}
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
