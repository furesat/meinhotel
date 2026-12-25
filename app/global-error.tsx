"use client";

import { useEffect } from "react";
import { errorScreenStrings, languageFromCookie } from "@/lib/system/error-screen-i18n";
import { logSystemError } from "@/lib/system-error-logging";
import { reloadIfStaleDeployment } from "@/lib/system/stale-deployment";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const language = languageFromCookie(typeof document === "undefined" ? "" : document.cookie);
  const t = errorScreenStrings[language];
  useEffect(() => {
    // An outdated tab after a deploy: a fresh page load fixes it, no error UI.
    if (reloadIfStaleDeployment(error)) return;
    console.error(error);
    logSystemError({
      error_type: "GLOBAL_RENDER_ERROR",
      message: error.message || "Unexpected root application render error.",
      stack_trace: [error.stack, error.digest ? `Digest: ${error.digest}` : null].filter(Boolean).join("\n"),
      component_context: "Global Error Boundary",
    });
  }, [error]);

  return (
    <html lang={language}>
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc" }}>
        <div style={{ maxWidth: "32rem", padding: "2rem", borderRadius: "1rem", border: "1px solid #e2e8f0", background: "#fff" }}>
          <h1 style={{ fontSize: "1.25rem", fontWeight: 600, marginTop: 0 }}>{t.crashed}</h1>
          <p style={{ color: "#475569", fontSize: "0.875rem" }}>{t.crashedBody}</p>
          <button
            type="button"
            onClick={() => reset()}
            style={{ marginTop: "1rem", borderRadius: "0.75rem", border: "none", background: "#0f172a", color: "#fff", padding: "0.5rem 1rem", fontSize: "0.875rem", cursor: "pointer" }}
          >
            {t.retry}
          </button>
        </div>
      </body>
    </html>
  );
}
