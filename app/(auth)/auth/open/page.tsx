import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, param, type AuthSearchParams } from "@/components/system/auth-card";
import { SubmitButton } from "@/components/ui/submit-button";
import { getAccountStrings } from "@/lib/account/i18n";
import { isAccountLinkType } from "@/lib/account/session";
import { getAppLanguage } from "@/lib/i18n";
import { openAccountLinkAction } from "@/server/actions/auth";

export const metadata: Metadata = { title: "MeinHotel PMS", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function OpenAccountLinkPage({ searchParams }: { searchParams?: AuthSearchParams }) {
  const params = await searchParams;
  const type = param(params, "type");
  const tokenHash = param(params, "token_hash");
  if (!isAccountLinkType(type) || !tokenHash) redirect("/login?error=linkInvalid");
  const t = getAccountStrings(await getAppLanguage());

  return (
    <AuthCard title={t.openTitle[type]} subtitle={t.openBody[type]}>
      <form action={openAccountLinkAction}>
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="token_hash" value={tokenHash} />
        <SubmitButton className="w-full">{t.openSubmit}</SubmitButton>
      </form>
    </AuthCard>
  );
}
