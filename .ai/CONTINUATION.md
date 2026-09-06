st: stable
phase: active
last: "Automatic production SQL release from latest main 58a0cd0. Separate branch from unmerged reception PR #155. Draft PR and CI verification pending; never merge."
prior_merged: "Branch RESTARTED off origin/main after PR #139 MERGED (occupant context persistence + primary GuestPicker convergence; migration 20260725130000_reservation_occupant_context.sql). The earlier commercial work — merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation', last additive migration 20260724120000_commercial_pricing_core.sql — is untouched."
chg:
- "CI test gate plus pinned release-tool check; serialized trusted-main production build, strict migration push, then Vercel prebuilt publish."
- "Disable independent Vercel Git deployment for main; keep previews. Guard production target, missing secrets and superseded commits."
- "Rename only ledger migration version to match read-only inspected live history 20260905191951; SQL unchanged."
- "Ten release behavior/entry-point tests; one-time setup and recovery guide."
vfy:
- "Final TypeScript, lint, local/full PostgreSQL CI results recorded in Draft PR."
risk:
- "GitHub environment/secrets administration is unavailable through this connection. Three secrets and three vars require one-time owner setup before merge."
- "No production SQL or deployment performed. First actual production release is unverified."
- "Migration changes must stay backward-compatible; no automatic history repair or rollback."
next:
- "Verify Draft PR CI, configure production environment, then owner may merge automation before #155."
avoid:
- "Do not merge, reapply historical SQL, reset production, expose credentials or bypass finance/RLS."
