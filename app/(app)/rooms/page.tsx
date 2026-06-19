import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { createRoomAction, deleteRoomAction, updateRoomAction } from "@/server/actions/rooms";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { housekeepingStatuses } from "@/types/domain";
import type { Dictionary } from "@/lib/i18n";

export default async function RoomsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  const t = await getTranslations();
  if (!hotel) return <Card><CardHeader><CardTitle>{t.noHotel.needHotelTitle}</CardTitle><CardDescription>{t.noHotel.needHotelBody}</CardDescription></CardHeader></Card>;
  const supabase = await createClient();
  const [{ data: categories }, { data: rooms }] = await Promise.all([
    supabase.from("room_categories").select("*").eq("hotel_id", hotel.id).order("name"),
    supabase.from("rooms").select("*, room_categories(name)").eq("hotel_id", hotel.id).order("number"),
  ]);

  return <div className="space-y-6"><div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-2xl font-bold sm:text-3xl">{t.rooms.title}</h1><p className="text-muted-foreground">{t.rooms.subtitle}</p></div><Button asChild href="/rooms/categories" variant="secondary">{t.rooms.roomCategories}</Button></div>{params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}
    <Card><CardHeader><CardTitle>{t.rooms.newRoom}</CardTitle>{!categories?.length ? <CardDescription><Link className="underline" href="/rooms/categories">{t.rooms.createCategoryFirst}</Link>{t.rooms.beforeAddingRooms}</CardDescription> : null}</CardHeader><CardContent><form action={createRoomAction} className="grid gap-4 md:grid-cols-5"><input type="hidden" name="hotel_id" value={hotel.id}/><Field name="number" label={t.rooms.number} required/><Field name="floor" label={t.rooms.floor}/><CategorySelect categories={categories ?? []} t={t}/><StatusSelect t={t}/><div className="md:col-span-5"><Label htmlFor="notes">{t.rooms.notes}</Label><Input id="notes" name="notes"/></div><Button type="submit" className="md:w-fit" disabled={!categories?.length}>{t.rooms.create}</Button></form></CardContent></Card>
    <div className="grid gap-4">{(rooms ?? []).map((room) => <Card key={room.id}><CardContent className="space-y-3 pt-6"><form id={`room-${room.id}`} action={updateRoomAction} className="grid gap-4 md:grid-cols-5"><input type="hidden" name="id" value={room.id}/><input type="hidden" name="hotel_id" value={hotel.id}/><Field name="number" label={t.rooms.number} defaultValue={room.number}/><Field name="floor" label={t.rooms.floor} defaultValue={room.floor ?? ""}/><CategorySelect categories={categories ?? []} defaultValue={room.category_id} t={t}/><StatusSelect defaultValue={room.housekeeping_status} t={t}/><div className="md:col-span-5"><Label htmlFor={`notes-${room.id}`}>{t.rooms.notes}</Label><Input id={`notes-${room.id}`} name="notes" defaultValue={room.notes ?? ""}/></div></form><div className="flex gap-2"><Button type="submit" form={`room-${room.id}`}>{t.common.save}</Button><form action={deleteRoomAction}><input type="hidden" name="id" value={room.id}/><input type="hidden" name="hotel_id" value={hotel.id}/><ConfirmSubmit variant="secondary" message={t.rooms.deleteConfirm(room.number)}>{t.common.delete}</ConfirmSubmit></form></div></CardContent></Card>)}{!rooms?.length ? <p className="text-sm text-muted-foreground">{t.rooms.noRooms}</p> : null}</div></div>;
}
function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string | number }) { return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props}/></div>; }
function CategorySelect({ categories, defaultValue, t }: { categories: { id: string; name: string }[]; defaultValue?: string; t: Dictionary }) { return <div><Label htmlFor="category_id">{t.rooms.category}</Label><select id="category_id" name="category_id" defaultValue={defaultValue} required className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm"><option value="">{t.rooms.selectCategory}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>; }
function StatusSelect({ defaultValue = "clean", t }: { defaultValue?: string; t: Dictionary }) { return <div><Label htmlFor="housekeeping_status">{t.rooms.status}</Label><select id="housekeeping_status" name="housekeeping_status" defaultValue={defaultValue} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm">{housekeepingStatuses.map((s) => <option key={s} value={s}>{t.housekeepingStatus[s]}</option>)}</select></div>; }
