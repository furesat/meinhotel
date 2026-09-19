import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function source(path: string) {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}

test("only the isolated demo route bypasses session lookup", () => {
  const middleware = source("middleware.ts");
  const publicDemo = middleware.indexOf('if (pathname === "/demo") return NextResponse.next();');
  const authLookup = middleware.indexOf("await updateSession(request)");
  assert.ok(publicDemo > -1 && publicDemo < authLookup);
  assert.match(middleware, /if \(!user && !isLogin && !isAuthCallback\)/);
  assert.doesNotMatch(middleware, /pathname\.startsWith\("\/demo"\)/);
});

test("public tour is marked noindex and never fetches tenant data", () => {
  const page = source("app/demo/page.tsx");
  const tour = source("components/demo/demo-tour.tsx");
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(tour, /const RESERVATIONS: DemoReservation\[\] = \[/);
  assert.match(tour, /const ROOMS = \[/);
  assert.doesNotMatch(tour, /@\/lib\/supabase|createClient\(|getCurrentHotel\(|fetch\(|server\/actions|formAction|\/api\//);
});

test("passwordless preview is linked from normal login without changing normal authentication", () => {
  const login = source("app/(auth)/login/page.tsx");
  assert.match(login, /href="\/demo"/);
  assert.match(login, /loginAction=\{loginAction\}/);
  assert.match(login, /signUpAction=\{signUpAction\}/);
});
