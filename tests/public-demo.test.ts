import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function source(path: string) {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}

test("only /demo is publicly routed; live PMS retains authenticated middleware", () => {
  const middleware = source("middleware.ts");
  const demoRoute = middleware.indexOf('if (pathname === "/demo") return NextResponse.next();');
  const session = middleware.indexOf("await updateSession(request)");
  assert.ok(demoRoute >= 0 && demoRoute < session);
  assert.match(middleware, /if \(!user && !isLogin && !isAuthCallback\)/);
  assert.doesNotMatch(middleware, /pathname\.startsWith\("\/demo"\)/);
});

test("demo entry creates a real Supabase auth session restricted to one demo hotel", () => {
  const action = source("server/actions/demo.ts");
  assert.match(action, /supabase\.auth\.signInWithPassword\(\{ email, password \}\)/);
  assert.match(action, /memberships\.length !== 1/);
  assert.match(action, /memberships\[0\]\.hotel_id !== demoHotelId/);
  assert.match(action, /const password = typeof submitted === "string" \? submitted : "";/);
  assert.doesNotMatch(action, /DEMO_USER_PASSWORD|DEMO_ACCESS_CODE|service_role/);
  assert.match(action, /redirect\("\/dashboard"\)/);
  assert.doesNotMatch(action, /service_role|SERVICE_ROLE|\.auth\.admin\./);
});

test("demo page requires code, links into the same application, and excludes indexing", () => {
  const page = source("app/demo/page.tsx");
  const login = source("app/(auth)/login/page.tsx");
  assert.match(page, /form action=\{enterRealDemo\}/);
  assert.match(page, /process.env.DEMO_HOTEL_ID/);
  assert.doesNotMatch(page, /DEMO_USER_PASSWORD|DEMO_ACCESS_CODE/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(login, /href="\/demo"/);
  assert.match(login, /action=\{loginAction\}/);
  assert.match(source("app/(auth)/register/page.tsx"), /action=\{signUpAction\}/);
  assert.doesNotMatch(page, /DemoTour|demo-tour/);
});
