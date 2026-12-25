"use client";

import { useEffect } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { errorScreenStrings } from "@/lib/system/error-screen-i18n";
import { logSystemError } from "@/lib/system-error-logging";
import { reloadIfStaleDeployment } from "@/lib/system/stale-deployment";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = errorScreenStrings[useAppLanguage()];
  useEffect(() => {
    // An outdated tab after a deploy: a fresh page load fixes it, no error UI.
    if (reloadIfStaleDeployment(error)) return;
    // Surface the error to the browser console for support/debugging.
    console.error(error);
    logSystemError({
      error_type: "SERVER_RENDER_ERROR",
      message: error.message || "Unexpected protected route render error.",
      stack_trace: [error.stack, error.digest ? `Digest: ${error.digest}` : null].filter(Boolean).join("\n"),
      component_context: "Protected App Error Boundary",
    });
  }, [error]);

  return (
    <Card className="max-w-2xl shadow-soft">
      <CardHeader>
        <CardTitle>{t.title}</CardTitle>
        <CardDescription>{t.body}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* The technical message goes to the system messages, not to the person at the desk. */}
        {error.digest ? <p className="text-sm text-muted-foreground">{t.reference}: {error.digest}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => reset()}>{t.retry}</Button>
          <Button asChild variant="secondary" href="/dashboard">{t.dashboard}</Button>
        </div>
      </CardContent>
    </Card>
  );
}
