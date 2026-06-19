import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { createRoomCategoryAction, deleteRoomCategoryAction, updateRoomCategoryAction } from "@/server/actions/room-categories";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default async function RoomCategoriesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  const t = await getTranslations();
  if (!hotel) return <Card><CardHeader><CardTitle>{t.noHotel.needHotelTitle}</CardTitle><CardDescription>{t.noHotel.needHotelBody}</CardDescription></CardHeader></Card>;
  const supabase = await createClient();
  const { data: categories } = await supabase.from("room_categories").select("*").eq("hotel_id", hotel.id).order("name");

  return <div className="space-y-6">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-2xl font-bold sm:text-3xl">{t.categories.title}</h1><p className="text-muted-foreground">{t.categories.subtitle(hotel.name)}</p></div><Button asChild href="/rooms" variant="secondary">{t.categories.backToRooms}</Button></div>
    {params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}
    <Card><CardHeader><CardTitle>{t.categories.newCategory}</CardTitle></CardHeader><CardContent><form action={createRoomCategoryAction} className="grid gap-4 md:grid-cols-3"><input type="hidden" name="hotel_id" value={hotel.id}/><Field name="name" label={t.categories.name} required/><Field name="code" label={t.categories.code}/><Field name="max_occupancy" label={t.categories.maxOccupancy} type="number" defaultValue="2"/><Field name="base_price_cents" label={t.categories.basePriceCents} type="number"/><div className="md:col-span-3"><Label htmlFor="description">{t.categories.description}</Label><Input id="description" name="description"/></div><Button type="submit" className="md:w-fit">{t.categories.create}</Button></form></CardContent></Card>
    <div className="grid gap-4">{(categories ?? []).map((category) => <Card key={category.id}><CardContent className="space-y-3 pt-6"><form id={`category-${category.id}`} action={updateRoomCategoryAction} className="grid gap-4 md:grid-cols-6"><input type="hidden" name="id" value={category.id}/><input type="hidden" name="hotel_id" value={hotel.id}/><Field name="name" label={t.categories.name} defaultValue={category.name}/><Field name="code" label={t.categories.code} defaultValue={category.code ?? ""}/><Field name="max_occupancy" label={t.categories.occupancy} type="number" defaultValue={category.max_occupancy}/><Field name="base_price_cents" label={t.categories.priceCents} type="number" defaultValue={category.base_price_cents ?? ""}/><div className="md:col-span-2"><Label htmlFor={`description-${category.id}`}>{t.categories.description}</Label><Input id={`description-${category.id}`} name="description" defaultValue={category.description ?? ""}/></div></form><div className="flex gap-2"><Button type="submit" form={`category-${category.id}`}>{t.common.save}</Button><form action={deleteRoomCategoryAction}><input type="hidden" name="id" value={category.id}/><input type="hidden" name="hotel_id" value={hotel.id}/><ConfirmSubmit variant="secondary" message={t.categories.deleteConfirm(category.name)}>{t.common.delete}</ConfirmSubmit></form></div></CardContent></Card>)}{!categories?.length ? <p className="text-sm text-muted-foreground">{t.categories.noCategories}</p> : null}</div>
  </div>;
}

function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string | number }) { return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props}/></div>; }
