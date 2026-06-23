"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { logSystemError } from "@/lib/system-error-logging";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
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
        <CardTitle>Something went wrong</CardTitle>
        <CardDescription>
          This screen could not be loaded. The rest of the PMS is unaffected — you can retry or go back to the dashboard.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error.message || "Unexpected error."}
          {error.digest ? <span className="mt-1 block text-xs text-red-500">Reference: {error.digest}</span> : null}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => reset()}>Try again</Button>
          <Button asChild variant="secondary" href="/dashboard">Back to dashboard</Button>
        </div>
      </CardContent>
    </Card>
  );
}
