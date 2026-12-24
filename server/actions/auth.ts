"use server";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { accountErrorKey, getAccountStrings, type AccountErrorKey } from "@/lib/account/i18n";
import { isAccountLinkType, MIN_PASSWORD_LENGTH, openedByMailLink, safeNextPath } from "@/lib/account/session";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { clientKey, createRateLimiter } from "@/lib/website/rate-limit";
import { accountMailReady, sendAccountLink, siteUrl } from "@/server/account/links";

// Speed bumps per server instance on top of Supabase's own limits.
const signInLimiter = createRateLimiter({ limit: 20, windowMs: 10 * 60_000 });
const mailLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60_000 });

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function back(path: string, params: Record<string, string | undefined>): never {
  const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])));
  redirect(`${path}?${query.toString()}`);
}

/** Passwords are taken as typed; only an empty field counts as missing. */
function getPassword(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function loginAction(formData: FormData) {
  const email = getString(formData, "email").toLowerCase();
  const password = getPassword(formData, "password");
  const nextPath = safeNextPath(getString(formData, "next"));
  const next = nextPath === "/dashboard" ? undefined : nextPath;
  if (!email || !password) back("/login", { error: "required", next });
  if (!signInLimiter.check(clientKey(await headers(), "sign-in")).allowed) back("/login", { error: "tooMany", next });

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) back("/login", { error: accountErrorKey(error), next });

  redirect(nextPath);
}

export async function signUpAction(formData: FormData) {
  const email = getString(formData, "email").toLowerCase();
  const password = getPassword(formData, "password");
  if (!email || !password) back("/register", { error: "required" });
  if (password.length < MIN_PASSWORD_LENGTH) back("/register", { error: "passwordShort" });
  const requestHeaders = await headers();
  if (!mailLimiter.check(clientKey(requestHeaders, "sign-up")).allowed) back("/register", { error: "tooMany" });

  const language = await getAppLanguage();
  if (accountMailReady()) {
    const result = await sendAccountLink({ type: "signup", email, password, metadata: { language }, strings: getAccountStrings(language) });
    // An address that already has an account gets the same answer as a new one,
    // otherwise this form would tell strangers who is a customer.
    if (!result.ok && result.code !== "email_exists" && result.code !== "user_already_exists") back("/register", { error: result.error });
    if (result.ok && !result.mailed) back("/register", { error: "mailFailed" });
    back("/login", { message: "registered" });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { language }, emailRedirectTo: `${siteUrl()}/auth/confirm` } });
  if (error && error.code !== "user_already_exists" && error.code !== "email_exists") back("/register", { error: accountErrorKey(error) });
  if (data.session) redirect("/dashboard");
  back("/login", { message: "registered" });
}

export async function requestPasswordResetAction(formData: FormData) {
  const email = getString(formData, "email").toLowerCase();
  if (!email) back("/login/forgot", { error: "emailInvalid" });
  const requestHeaders = await headers();
  const allowed = mailLimiter.check(clientKey(requestHeaders, "reset")).allowed && mailLimiter.check(`reset:${email}`).allowed;
  if (!allowed) back("/login/forgot", { error: "tooMany" });

  if (accountMailReady()) {
    await sendAccountLink({ type: "recovery", email, strings: getAccountStrings(await getAppLanguage()) });
  } else {
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl()}/auth/confirm?next=/account/password` });
    if (error) console.error(`Password reset mail failed: ${error.code ?? error.status}`);
  }
  // Same answer whether or not the account exists.
  back("/login/forgot", { message: "forgotSent" });
}

/** Confirms the link from an account mail. A click, not the page load, uses it up: mail scanners open links. */
export async function openAccountLinkAction(formData: FormData) {
  const type = getString(formData, "type");
  const tokenHash = getString(formData, "token_hash");
  if (!isAccountLinkType(type) || !tokenHash) back("/login", { error: "linkInvalid" });
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) back("/login", { error: "linkInvalid" });
  redirect(type === "signup" ? "/dashboard" : "/account/password");
}

async function checkCurrentPassword(email: string, password: string): Promise<AccountErrorKey | null> {
  if (!signInLimiter.check(`password-check:${email}`).allowed) return "tooMany";
  // A separate client without cookies: checking must not replace the session.
  const probe = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) return error.code === "invalid_credentials" ? "currentWrong" : accountErrorKey(error);
  await probe.auth.signOut({ scope: "local" });
  return null;
}

export async function changePasswordAction(formData: FormData) {
  const user = await requireUser();
  const page = getString(formData, "page") === "account" ? "/account" : "/account/password";
  const password = getPassword(formData, "password");
  // The shared demo account belongs to everybody who tries the product.
  if (user.email && user.email.toLowerCase() === process.env.DEMO_USER_EMAIL?.trim().toLowerCase()) back(page, { error: "unknown" });
  if (password.length < MIN_PASSWORD_LENGTH) back(page, { error: "passwordShort" });
  if (password !== getPassword(formData, "repeat")) back(page, { error: "passwordMismatch" });

  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  if (!openedByMailLink(data.session?.access_token)) {
    const problem = await checkCurrentPassword(user.email ?? "", getPassword(formData, "current"));
    if (problem) back(page, { error: problem });
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) back(page, { error: accountErrorKey(error) });
  await supabase.auth.signOut({ scope: "others" });
  if (page === "/account/password") redirect("/dashboard");
  back("/account", { message: "passwordSaved" });
}

export async function logoutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
