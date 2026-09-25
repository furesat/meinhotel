import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { RksvCheck, RksvSettings } from "@/lib/fiscalization/rksv";
import type { getRksvStrings } from "@/lib/fiscalization/rksv-i18n";
import { saveRksvSettingsAction } from "@/server/actions/settings";
import { signPendingReceipts } from "@/server/actions/payments";

/** Settings → Operations: RKSV readiness, Kassen-ID, write-only provider credentials. */
export function RksvPanel({
  t,
  settings,
  credentialsUpdatedAt,
  missing,
  pendingCount,
  unsignedCount,
  canEdit,
}: {
  t: ReturnType<typeof getRksvStrings>;
  settings: RksvSettings;
  credentialsUpdatedAt: string | null;
  missing: RksvCheck[];
  pendingCount: number;
  unsignedCount: number;
  canEdit: boolean;
}) {
  const ready = missing.length === 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.title}</CardTitle>
        <CardDescription>{t.intro}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className={`rounded-xl border p-3 text-sm ${ready ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          <p className="font-medium">{ready ? t.ready : t.notReady}</p>
          {!ready ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {missing.map((check) => (
                <li key={check}>{t.checks[check]}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">{t.pending}</p>
            <p className="text-xl font-semibold tabular-nums">{pendingCount}</p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">{t.unsigned}</p>
            <p className="text-xl font-semibold tabular-nums">{unsignedCount}</p>
          </div>
        </div>
        {canEdit ? (
          <form action={saveRksvSettingsAction} className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="rksv_cash_register_id">{t.cashRegisterId}</Label>
              <Input id="rksv_cash_register_id" name="rksv_cash_register_id" defaultValue={settings.cashRegisterId} maxLength={64} autoComplete="off" />
              <p className="mt-1 text-xs text-muted-foreground">{t.cashRegisterHelp}</p>
            </div>
            <div>
              <Label htmlFor="rksv_registered_on">{t.registeredOn}</Label>
              <Input id="rksv_registered_on" name="rksv_registered_on" type="date" defaultValue={settings.registeredOn} />
              <p className="mt-1 text-xs text-muted-foreground">{t.registeredHelp}</p>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="fiscal_provider_credentials">
                {t.credentials}{" "}
                <span className={settings.credentialsConfigured ? "text-emerald-700" : "text-muted-foreground"}>
                  ({settings.credentialsConfigured ? `${t.credentialsSet}${credentialsUpdatedAt ? ` · ${credentialsUpdatedAt.slice(0, 10)}` : ""}` : t.credentialsUnset})
                </span>
              </Label>
              {/* Write-only: the stored value is never sent back to the browser. */}
              <Input id="fiscal_provider_credentials" name="fiscal_provider_credentials" type="password" autoComplete="new-password" defaultValue="" />
              <p className="mt-1 text-xs text-muted-foreground">{t.credentialsHelp}</p>
              {settings.credentialsConfigured ? (
                <label className="mt-2 flex items-center gap-2 text-sm">
                  <input type="checkbox" name="clear_fiscal_provider_credentials" /> {t.clearCredentials}
                </label>
              ) : null}
            </div>
            <div className="sm:col-span-2">
              <Button>{t.save}</Button>
            </div>
          </form>
        ) : null}
        {canEdit && pendingCount > 0 ? (
          <form action={signPendingReceipts} className="space-y-1">
            <Button variant="secondary" disabled={!ready}>{t.signPending}</Button>
            <p className="text-xs text-muted-foreground">{t.signPendingHelp}</p>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
