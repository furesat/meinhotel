# AI_STATE

st: stable
phase: done
last: "POS Theme Studio added inside standalone Bar POS settings. Theme choices are hotel-scoped via hotels.settings.posTheme, guarded by manager/owner-style roles, and applied only to the /bar-pos shell through generated POS CSS variables."

chg:
- f: lib/pos/theme.ts
  a: add
  n: "POS theme presets, HEX normalization, contrast/color helpers, safe dark palette generation and hotel settings parsing"
- f: components/pos/bar/settings-screen.tsx
  a: edit
  n: "adds POS Theme Studio with preset cards, custom HEX/color input, live preview, unsaved/save/reset states and permission messaging"
- f: components/pos/bar/bar-pos-app.tsx
  a: edit
  n: "holds active POS theme state, applies generated CSS variables to POS-only root, saves through quick POS server action and shows existing toast feedback"
- f: server/actions/pos.ts
  a: edit
  n: "adds quickUpdatePosTheme; stores hotels.settings.posTheme per active hotel and gates editing to owner/admin/general_manager/manager roles"
- f: app/(pos)/bar-pos/page.tsx
  a: edit
  n: "loads hotel POS theme from settings and exposes current member role theme permission to the terminal bootstrap"
- f: lib/pos/bar-types.ts
  a: edit
  n: "adds posTheme bootstrap data and canManagePosTheme staff flag"
- f: lib/pos/bar-i18n.ts
  a: edit
  n: "adds DE/EN/TR POS Theme Studio labels, notices and preset descriptions"
- f: app/globals.css
  a: edit
  n: "adds default POS accent/semantic variables and primary button/receipt aliases for theme-driven rendering"
- f: components/pos/bar/primitives.tsx
  a: edit
  n: "primary POS button reads semantic POS theme variables instead of fixed gold gradients"
- f: tests/pos-theme.test.ts
  a: add
  n: "guards HEX validation, required presets and safe palette behavior for #FFFFFF, #000000 and #FF00FF"

vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: pass
- c: "sed -n '1,120p' app/sitemap.ts && sed -n '1,120p' app/robots.ts"
  r: pass

seo:
- "No public/indexable route changed; /bar-pos remains protected and noindex. Sitemap remains /login only and robots still references /sitemap.xml."

db:
- "No migration added; feature uses existing public.hotels.settings jsonb with posTheme object and preserves current settings keys."

next:
- "If requested, run a browser visual smoke against /bar-pos in a seeded Supabase environment; no local authenticated browser session was available in this pass."

avoid:
- "Do not add /bar-pos to sitemap; it is protected/noindex."
- "Do not apply POS theme variables outside .bar-pos/pos-theme-root."
- "Do not store service-role keys or bypass hotel_members role checks for theme saves."
