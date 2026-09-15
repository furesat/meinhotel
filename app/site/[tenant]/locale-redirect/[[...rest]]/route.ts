import { NextResponse, type NextRequest } from "next/server";
import { headers } from "next/headers";
import { preferredLocale } from "@/server/website/page-context";

// A website URL without a locale prefix (e.g. https://hotel-a.example.com/rooms)
// is resolved here in ONE redirect: the tenant's published locales decide what
// is possible, the visitor's Accept-Language decides which of them they get.
// The middleware cannot do this itself — it must not query the database.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ tenant: string; rest?: string[] }> },
) {
  const { tenant, rest } = await params;
  const locale = await preferredLocale(tenant);
  if (!locale) return new NextResponse("Not found", { status: 404 });

  const headerList = await headers();
  const basePath = headerList.get("x-website-base") ?? `/hotel/${tenant}`;
  const suffix = (rest ?? []).map((segment) => encodeURIComponent(segment)).join("/");
  const target = `${basePath}/${locale}${suffix ? `/${suffix}` : ""}${request.nextUrl.search}`;
  return NextResponse.redirect(new URL(target, request.nextUrl.origin), 307);
}
