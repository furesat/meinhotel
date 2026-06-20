# Fiscalization seam

Cash payments are usable now through `NullFiscalizationProvider`, which records them with `fiscal_status = not_fiscalized`. It does **not** generate or fake Austrian RKSV signatures, DEP chains, receipt chaining, QR codes, monthly/yearly closing receipts, or German TSE data.

A future certified integration plugs in by implementing `FiscalizationProvider` in one new class and selecting it from `getFiscalizationProvider()` when `hotels.settings.fiscalization_mode === "provider"` and external provider credentials are configured. Provider configuration must stay externalized in hotel settings; no service-role key or certified-signing logic belongs in user application paths.
