import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import type { AccountStrings } from "@/lib/account/i18n";
import { MIN_PASSWORD_LENGTH } from "@/lib/account/session";
import { changePasswordAction } from "@/server/actions/auth";

export function PasswordForm({ t, page, askCurrent, email }: { t: AccountStrings; page: "account" | "password"; askCurrent: boolean; email: string }) {
  return (
    <form action={changePasswordAction} className="space-y-4">
      <input type="hidden" name="page" value={page} />
      {/* Lets password managers store the new password for the right account. */}
      <input type="email" name="username" autoComplete="username" defaultValue={email} readOnly hidden />
      {askCurrent ? (
        <div className="space-y-2">
          <Label htmlFor="current">{t.currentPassword}</Label>
          <Input id="current" name="current" type="password" autoComplete="current-password" required />
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="password">{t.newPassword}</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} aria-describedby="password-hint" />
        <p id="password-hint" className="text-xs text-muted-foreground">{t.passwordHint}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="repeat">{t.repeatPassword}</Label>
        <Input id="repeat" name="repeat" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} />
      </div>
      <SubmitButton className={page === "password" ? "w-full" : undefined}>{t.savePassword}</SubmitButton>
    </form>
  );
}
