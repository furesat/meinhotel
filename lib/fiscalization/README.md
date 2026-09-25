# Fiscalization seam (Austria: RKSV)

**Ready, waiting for a certified signer.** Everything the PMS itself owes the
RKSV exists; only the signing adapter is missing.

- Barumsätze: cash **and card** (`isBarumsatz`). Card used to be `not_required`
  — wrong under §131b BAO. Bank transfer / other online stays `not_required`.
- Receipt payload: `lib/fiscalization/rksv.ts` → `FiscalReceipt` (kind,
  Kassen-ID, reference, timestamp, gross per VAT bucket Normal 20 / Ermäßigt-1
  10 / Ermäßigt-2 13 / Null 0 / Besonders 19). The VAT mix comes from what the
  payment pays (`server/fiscalization/receipt-source.ts`: invoice lines, POS
  lines, or the accommodation rate for a deposit).
- Readiness: `rksvMissing()` (provider + name, credentials, Kassen-ID,
  FinanzOnline registration date, mappable tax rates). While anything is
  missing, cash/card payments stay `pending` (never finalised unsigned) and
  are signed later from Settings → Operations → "Sign waiting receipts".
- Credentials: `fiscal_provider_secrets` — no client role can read them;
  owner/manager write through `set_fiscal_provider_credentials`, the UI sees
  only `fiscal_provider_status` (configured + date). The adapter reads the
  secret server-side with the service role.
- Closing receipts: the night audit reminds the Monatsbeleg at every month
  end and the Jahresbeleg in December (`closingReceiptsDue`).

## Plugging in a provider

Implement `FiscalizationProvider.signReceipt(receipt)` in one class (e.g.
fiskaltrust.Middleware AT, or an A-Trust/GlobalTrust cloud signature with an
RKSV engine) and return it from `getFiscalizationProvider()` when
`fiscalization_mode === "provider"`. Signing, the receipt chain, the encrypted
turnover counter, DEP export and FinanzOnline registration are the provider's
job — never fake them in the PMS.
