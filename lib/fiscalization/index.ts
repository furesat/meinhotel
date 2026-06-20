import { NullFiscalizationProvider } from "@/lib/fiscalization/null-provider";
import type { FiscalizationProvider } from "@/lib/fiscalization/provider";

export type FiscalizationMode = "none" | "provider";
export function getFiscalizationProvider(_mode: FiscalizationMode): FiscalizationProvider {
  void _mode;
  // Future seam: return a certified provider class (for example fiskaltrust AT)
  // when mode === "provider" and validated external credentials exist. Do not
  // implement signatures, DEP, receipt chaining, or TSE/RKSV internals here.
  return new NullFiscalizationProvider();
}
export function fiscalSettings(settings: unknown) {
  const s = settings && typeof settings === "object" && !Array.isArray(settings) ? settings as Record<string, unknown> : {};
  return {
    cash_handling_enabled: s.cash_handling_enabled !== false,
    fiscalization_mode: s.fiscalization_mode === "provider" ? "provider" as const : "none" as const,
    fiscal_provider_name: typeof s.fiscal_provider_name === "string" ? s.fiscal_provider_name : "",
    fiscal_provider_credentials: typeof s.fiscal_provider_credentials === "string" ? s.fiscal_provider_credentials : "",
  };
}
