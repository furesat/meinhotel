st: stable
phase: done
last: "Fixed POS Theme Studio review issues without redesigning POS flows."
chg:
- f: lib/pos/theme.ts
  a: fix
  n: "contrast repair now lightens low-contrast accents against dark POS text/background; primary button text chooses the best readable candidate and exposes solid contrast-check variables"
- f: app/globals.css
  a: fix
  n: "light-mode remap includes the generated primary button solid variable so inline dark variables cannot pin button contrast state"
- f: components/pos/bar/settings-screen.tsx
  a: fix
  n: "ThemePreview labels are localized through existing POS strings; reset is available for saved non-default themes and persists DEFAULT_POS_THEME"
- f: server/actions/settings.ts
  a: fix
  n: "operations settings save merges existing hotel.settings and preserves hotels.settings.posTheme"
- f: tests/pos-theme.test.ts
  a: edit
  n: "regression coverage for extreme custom colors, button contrast, light-mode remap, and operations settings posTheme preservation"
- f: AGENTS.md
  a: docs
  n: "records the POS Theme Studio review-fix pass"
vfy:
- c: "npm test"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run build"
  r: pass
- c: "git diff --check"
  r: pass
- c: "rg -n '#d6a852|#f2c76b|bg-\[[^\]]*gold|text-\[[^\]]*gold|border-\[[^\]]*gold' components/pos/bar 'app/(pos)' lib/pos app/globals.css"
  r: pass
  next: ["matches are the intentional default POS CSS tokens only; no component-level hardcoded gold active styling found"]
seo:
  route: "/bar-pos remains auth-protected; no public/indexable route changed"
map:
  route: "no route/entry-point structure change; .ai/MAP.md not required"
next:
- "If a browser is available later, smoke-test /bar-pos dark/light mode with saved custom #0000BB and reset-to-default."
avoid:
- "Do not redesign POS screens for this review-fix branch."
- "Do not change POS order/payment/table/room-charge business logic."
- "Do not replace hotels.settings wholesale from settings writers that share the JSON object."
- "Do not add protected POS routes to sitemap."
