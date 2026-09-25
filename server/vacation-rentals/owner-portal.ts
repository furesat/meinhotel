/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Owner portal I/O over the service-role client, scoped by the token's
// (hotel_id, property_id). Returns no guest data.

import { OWNER_TOKEN } from "@/lib/vacation-rentals/owner-portal";
import { addDays } from "@/lib/vacation-rentals/portfolio";
import { loadOwnerStatement } from "@/server/vacation-rentals/owner-statement";
import { loadOccupancy, type VrProperty } from "@/server/vacation-rentals/portfolio";

export async function loadOwnerPortal(service: any, token: string) {
  if (!OWNER_TOKEN.test(token)) return null;
  const { data: link } = await service.from("vr_owner_links").select("id, hotel_id, property_id, revoked_at").eq("token", token).maybeSingle();
  if (!link || link.revoked_at) return null;
  const [hotelRes, propertyRes, roomsRes] = await Promise.all([
    service.from("hotels").select("id, name, timezone, currency, default_language, contact_email, contact_phone").eq("id", link.hotel_id).maybeSingle(),
    service.from("vr_properties").select("*").eq("hotel_id", link.hotel_id).eq("id", link.property_id).maybeSingle(),
    service.from("rooms").select("id, number").eq("hotel_id", link.hotel_id).eq("vr_property_id", link.property_id).order("number"),
  ]);
  if (!hotelRes.data || !propertyRes.data) return null;
  await service.from("vr_owner_links").update({ last_viewed_at: new Date().toISOString() }).eq("id", link.id);
  return { hotel: hotelRes.data, property: propertyRes.data as VrProperty, units: (roomsRes.data ?? []) as { id: string; number: string }[] };
}

export async function loadPortalMonth(service: any, hotelId: string, property: VrProperty, month: string) {
  return loadOwnerStatement(service, hotelId, property, month);
}

export async function loadPortalOccupancy(service: any, hotelId: string, today: string) {
  return loadOccupancy(service, hotelId, today, addDays(today, 90));
}
