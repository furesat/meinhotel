import { NextResponse } from "next/server";
import { searchPostal, trDistricts, trProvinces } from "@/lib/geo/postal";

// Lightweight geo lookup endpoint backed by the bundled offline datasets.
//   /api/geo?country=DE&q=10115        -> { matches: [{ zip, city, state }] }
//   /api/geo?country=TR&mode=provinces -> { provinces: [...] }
//   /api/geo?country=TR&province=Adana -> { districts: [{ ilce, zip }] }
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const country = (searchParams.get("country") ?? "DE").toUpperCase();

  if (country === "TR") {
    const province = searchParams.get("province");
    if (province) {
      return NextResponse.json({ districts: trDistricts(province) });
    }
    return NextResponse.json({ provinces: trProvinces() });
  }

  const query = searchParams.get("q") ?? "";
  return NextResponse.json({ matches: searchPostal(country, query) });
}
