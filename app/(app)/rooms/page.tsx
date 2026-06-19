import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createRoomAction, deleteRoomAction, updateRoomAction } from "@/server/actions/rooms";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { housekeepingStatuses } from "@/types/domain";

export default async function RoomsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <Card><CardHeader><CardTitle>Create a hotel first</CardTitle><CardDescription>Rooms need an active hotel.</CardDescription></CardHeader></Card>;
  const supabase = await createClient();
  const [{ data: categories }, { data: rooms }] = await Promise.all([
    supabase.from("room_categories").select("*").eq("hotel_id", hotel.id).order("name"),
    supabase.from("rooms").select("*, room_categories(name)").eq("hotel_id", hotel.id).order("number"),
  ]);

  return <div className="space-y-6"><div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-3xl font-bold">Rooms</h1><p className="text-muted-foreground">Create physical rooms and assign each room to a category.</p></div><Button asChild href="/rooms/categories" variant="secondary">Room categories</Button></div>{params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}
    <Card><CardHeader><CardTitle>New room</CardTitle>{!categories?.length ? <CardDescription><Link className="underline" href="/rooms/categories">Create a category</Link> before adding rooms.</CardDescription> : null}</CardHeader><CardContent><form action={createRoomAction} className="grid gap-4 md:grid-cols-5"><input type="hidden" name="hotel_id" value={hotel.id}/><Field name="number" label="Number" required/><Field name="floor" label="Floor"/><CategorySelect categories={categories ?? []}/><StatusSelect/><div className="md:col-span-5"><Label>Notes</Label><Input name="notes"/></div><Button type="submit" className="md:w-fit" disabled={!categories?.length}>Create room</Button></form></CardContent></Card>
    <div className="grid gap-4">{(rooms ?? []).map((room) => <Card key={room.id}><CardContent className="space-y-3 pt-6"><form id={`room-${room.id}`} action={updateRoomAction} className="grid gap-4 md:grid-cols-5"><input type="hidden" name="id" value={room.id}/><input type="hidden" name="hotel_id" value={hotel.id}/><Field name="number" label="Number" defaultValue={room.number}/><Field name="floor" label="Floor" defaultValue={room.floor ?? ""}/><CategorySelect categories={categories ?? []} defaultValue={room.category_id}/><StatusSelect defaultValue={room.housekeeping_status}/><div className="md:col-span-5"><Label>Notes</Label><Input name="notes" defaultValue={room.notes ?? ""}/></div></form><div className="flex gap-2"><Button type="submit" form={`room-${room.id}`}>Save</Button><form action={deleteRoomAction}><input type="hidden" name="id" value={room.id}/><input type="hidden" name="hotel_id" value={hotel.id}/><ConfirmSubmit variant="secondary" message={`Delete room ${room.number}? This is only possible if the room has no reservations.`}>Delete</ConfirmSubmit></form></div></CardContent></Card>)}{!rooms?.length ? <p className="text-sm text-muted-foreground">No rooms yet.</p> : null}</div></div>;
}
function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string | number }) { return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props}/></div>; }
function CategorySelect({ categories, defaultValue }: { categories: { id: string; name: string }[]; defaultValue?: string }) { return <div><Label>Category</Label><select name="category_id" defaultValue={defaultValue} required className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm"><option value="">Select category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>; }
function StatusSelect({ defaultValue = "clean" }: { defaultValue?: string }) { return <div><Label>Status</Label><select name="housekeeping_status" defaultValue={defaultValue} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm">{housekeepingStatuses.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}</select></div>; }
