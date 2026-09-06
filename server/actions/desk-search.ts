'use server';
import { getCurrentHotel, requireUser } from '@/lib/auth';
import { requireHotelPermission } from '@/lib/auth/require-permission';
import { createClient } from '@/lib/supabase/server';
import type { FrontOfficeReservation } from '@/lib/front-office/metrics';
export async function searchDeskStays(query: string, offset = 0): Promise<{ok:true; rows:FrontOfficeReservation[]; hasMore:boolean}|{ok:false}> {
  if (typeof query !== 'string' || !query.trim() || query.length > 120 || !Number.isInteger(offset) || offset < 0 || offset > 1000000) return {ok:false};
  try {
    const user = await requireUser(); const hotel = await getCurrentHotel(user.id);
    if (!hotel) return {ok:false};
    await requireHotelPermission(hotel.id,'reservation.read');
    const db = await createClient();
    const {data,error} = await db.rpc('search_reception_stays' as never,{p_hotel_id:hotel.id,p_query:query.trim(),p_offset:offset} as never);
    if (error || !data) return {ok:false};
    const result = data as {rows:FrontOfficeReservation[];hasMore:boolean};
    return {ok:true,...result};
  } catch { return {ok:false}; }
}
