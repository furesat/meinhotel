# Localized operator errors

Operator-facing errors must resolve in the active PMS locale and must never expose raw PostgreSQL, PostgREST, Supabase or provider error text.

`lib/app-errors.ts` owns stable typed application-error messages. Every `SupportedLocale` must provide complete key parity.

`lib/payments/transactions.ts` classifies controlled payment tokens and SQLSTATEs into typed outcomes. Unknown driver text is discarded before it reaches UI code.

Server actions that render these errors must resolve `getAppLanguage()` and pass the active locale into the message resolver. New locales are not production-supported until all declared localization surfaces pass the localization architecture tests.
