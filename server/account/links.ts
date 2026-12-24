import type { AccountErrorKey, AccountStrings } from "@/lib/account/i18n";
import { accountErrorKey } from "@/lib/account/i18n";
import { buildAccountMail } from "@/lib/account/mail";
import { accountLinkUrl, type AccountLinkType } from "@/lib/account/session";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { createServiceClient } from "@/lib/supabase/service";

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://app.fures.tech").replace(/\/$/, "");
}

/** Own account mails need the mail provider and the server-only service key. */
export function accountMailReady(): boolean {
  return mailConfigured() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

type LinkInput = { email: string; strings: AccountStrings; hotel?: string; role?: string } & (
  | { type: "signup"; password: string; metadata?: Record<string, string> }
  | { type: "recovery" }
  | { type: "invite" }
);

export type LinkResult = { ok: true; mailed: boolean } | { ok: false; error: AccountErrorKey; code?: string };

/**
 * Creates a one-time account link and mails it. The link itself never leaves
 * this function other than in the mail to its owner, so whoever sets the
 * password has proven access to the mailbox.
 */
export async function sendAccountLink(input: LinkInput): Promise<LinkResult> {
  const admin = createServiceClient();
  if (!admin || !mailConfigured()) return { ok: false, error: "mailFailed" };
  const { data, error } =
    input.type === "signup"
      ? await admin.auth.admin.generateLink({ type: "signup", email: input.email, password: input.password, options: { data: input.metadata } })
      : await admin.auth.admin.generateLink({ type: input.type, email: input.email });
  if (error || !data?.properties?.hashed_token) return { ok: false, error: accountErrorKey(error), code: error?.code };

  const type: AccountLinkType = input.type;
  const mail = buildAccountMail({ kind: type, url: accountLinkUrl(siteUrl(), type, data.properties.hashed_token), strings: input.strings, hotel: input.hotel, role: input.role });
  const result = await sendMail({ to: input.email, ...mail });
  if (!result.sent) console.error(`Account mail (${type}) failed: ${result.error ?? "not configured"}`);
  return { ok: true, mailed: result.sent };
}
