import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createGuestAction, deleteGuestAction, updateGuestAction } from "@/server/actions/guests";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Database } from "@/types/database";

export default async function GuestsPage({ searchParams }: { searchParams: Promise<{ error?: string; q?: string }> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <Card><CardHeader><CardTitle>Create a hotel first</CardTitle><CardDescription>Guest records need an active hotel.</CardDescription></CardHeader></Card>;
  const q = (params.q ?? "").trim();
  const supabase = await createClient();
  let query = supabase.from("guests").select("*").eq("hotel_id", hotel.id).order("last_name");
  if (q) query = query.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%`);
  const { data: guests } = await query;

  return <div className="space-y-6"><div><h1 className="text-3xl font-bold">Guests</h1><p className="text-muted-foreground">Guest Registry for search, profiles, stay history hooks, and reception-grade guest data.</p></div>{params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}
    <Card><CardHeader><CardTitle>Search guests</CardTitle></CardHeader><CardContent><form className="flex gap-2"><Input name="q" defaultValue={q} placeholder="Name, email, phone, or passport"/><Button type="submit">Search</Button>{q ? <Button asChild href="/guests" variant="secondary">Clear</Button> : null}</form></CardContent></Card>
    <Card><CardHeader><CardTitle>New guest</CardTitle></CardHeader><CardContent><GuestForm action={createGuestAction} hotelId={hotel.id} submit="Create guest" /></CardContent></Card>
    <Card className="overflow-hidden"><div className="overflow-auto"><table className="min-w-[980px] w-full text-sm"><thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>{["Guest ID", "Name", "Birthday", "Nationality", "Email", "Phone", "Last Stay", "Upcoming Stay", "Total Stays", "VIP Flag"].map((heading) => <th key={heading} className="border-b px-3 py-3 font-semibold">{heading}</th>)}</tr></thead><tbody>{(guests ?? []).map((guest) => <tr key={guest.id} className="border-b hover:bg-blue-50/40"><td className="px-3 py-3 font-mono text-xs">{guest.id.slice(0, 8)}</td><td className="px-3 py-3 font-semibold">{guest.first_name} {guest.last_name}</td><td className="px-3 py-3">{guest.date_of_birth ?? "—"}</td><td className="px-3 py-3">{guest.nationality ?? "—"}</td><td className="px-3 py-3">{guest.email ?? "—"}</td><td className="px-3 py-3">{guest.phone ?? "—"}</td><td className="px-3 py-3">Future</td><td className="px-3 py-3">Future</td><td className="px-3 py-3">Future</td><td className="px-3 py-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Prepared</span></td></tr>)}</tbody></table></div>{!guests?.length ? <p className="p-6 text-sm text-muted-foreground">No guests found.</p> : null}</Card><div className="grid gap-4">{(guests ?? []).map((guest) => <Card key={guest.id}><CardHeader><CardTitle>Guest profile · {guest.first_name} {guest.last_name}</CardTitle><CardDescription>Personal data, reservations, notes, and future invoices/payments/documents hooks.</CardDescription></CardHeader><CardContent className="space-y-3 pt-6"><GuestForm id={`guest-${guest.id}`} action={updateGuestAction} hotelId={hotel.id} guest={guest} submit="Save"/><div className="flex gap-2"><Button type="submit" form={`guest-${guest.id}`}>Save</Button><form action={deleteGuestAction}><input type="hidden" name="id" value={guest.id}/><input type="hidden" name="hotel_id" value={hotel.id}/><Button type="submit" variant="secondary">Delete</Button></form></div></CardContent></Card>)}</div></div>;
}

type Guest = Database["public"]["Tables"]["guests"]["Row"];

function GuestForm({ action, hotelId, guest, submit, id }: { action: (formData: FormData) => Promise<void>; hotelId: string; guest?: Guest; submit: string; id?: string }) {
  return <form id={id} action={action} className="grid gap-4 md:grid-cols-4"><input type="hidden" name="hotel_id" value={hotelId}/>{guest?.id ? <input type="hidden" name="id" value={guest.id}/> : null}<Field name="first_name" label="First name" defaultValue={guest?.first_name ?? ""}/><Field name="last_name" label="Last name" required defaultValue={guest?.last_name ?? ""}/><Field name="email" label="Email" type="email" defaultValue={guest?.email ?? ""}/><Field name="phone" label="Phone" defaultValue={guest?.phone ?? ""}/><Field name="address_line" label="Address" defaultValue={guest?.address_line ?? ""}/><Field name="city" label="City" defaultValue={guest?.city ?? ""}/><Field name="zip" label="Zip" defaultValue={guest?.zip ?? ""}/><Field name="country" label="Country" defaultValue={guest?.country ?? ""}/><Field name="date_of_birth" label="Date of birth" type="date" defaultValue={guest?.date_of_birth ?? ""}/><Field name="nationality" label="Nationality" defaultValue={guest?.nationality ?? ""}/><div className="md:col-span-4"><Label>Notes</Label><Input name="notes" defaultValue={guest?.notes ?? ""}/></div>{!id ? <Button type="submit" className="md:w-fit">{submit}</Button> : null}</form>;
}
function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string }) { return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props}/></div>; }
