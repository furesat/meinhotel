import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createGuestAction, deleteGuestAction, updateGuestAction } from "@/server/actions/guests";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hotelToday } from "@/lib/front-office/metrics";
import type { Database } from "@/types/database";

type Guest = Database["public"]["Tables"]["guests"]["Row"];
type GuestStay = { primary_guest_id: string; status: string; check_in: string; check_out: string };
type Params = { error?: string; q?: string; filter?: string; sort?: string };

export default async function GuestsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  if (!hotel) return <Card><CardHeader><CardTitle>Create a hotel first</CardTitle><CardDescription>Guest records need an active hotel.</CardDescription></CardHeader></Card>;
  const q = (params.q ?? "").trim();
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  let guestQuery = supabase.from("guests").select("*").eq("hotel_id", hotel.id).order(params.sort === "created" ? "created_at" : "last_name");
  if (q) guestQuery = guestQuery.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%,notes.ilike.%${q}%`);
  const [guestsResult, staysResult] = await Promise.all([guestQuery, supabase.from("reservations").select("primary_guest_id, status, check_in, check_out").eq("hotel_id", hotel.id).order("check_in")]);
  const stays = (staysResult.data ?? []) as GuestStay[];
  const guests = (guestsResult.data ?? []).filter((guest) => matchesGuestFilter(guest, stays, params.filter, today));

  return <div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">Front Office</p><h1 className="text-3xl font-bold">Guest Registry</h1><p className="text-muted-foreground">Search guests by name, email, phone, or notes/passport references and review stay history.</p></div>{params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}<Card><CardHeader><CardTitle>Search guests</CardTitle></CardHeader><CardContent className="space-y-3"><form className="grid gap-3 md:grid-cols-[1fr_auto_auto]"><Input name="q" defaultValue={q} placeholder="Name, email, phone, passport/reference in notes" /><select name="sort" defaultValue={params.sort ?? "name"} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="name">Sort by name</option><option value="created">Sort by created</option></select><Button type="submit">Search</Button></form><div className="flex flex-wrap gap-2">{[{ value: "", label: "All" }, { value: "vip", label: "VIP" }, { value: "returning", label: "Returning Guest" }, { value: "current", label: "Current Guest" }, { value: "checked_out", label: "Checked Out" }].map((filter) => <Button key={filter.label} asChild href={`/guests${filter.value ? `?filter=${filter.value}` : ""}`} variant={params.filter === filter.value || (!params.filter && !filter.value) ? "default" : "secondary"} size="sm">{filter.label}</Button>)}</div></CardContent></Card><Card><CardHeader><CardTitle>New guest</CardTitle></CardHeader><CardContent><GuestForm action={createGuestAction} hotelId={hotel.id} submit="Create guest" /></CardContent></Card><Card className="overflow-hidden"><div className="overflow-auto"><table className="min-w-[1120px] w-full text-sm"><thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>{["Guest ID", "Name", "Birthday", "Nationality", "Email", "Phone", "Last Stay", "Upcoming Stay", "Total Stays", "VIP Flag"].map((heading) => <th key={heading} className="border-b px-3 py-3 font-semibold">{heading}</th>)}</tr></thead><tbody>{guests.map((guest) => { const summary = staySummary(guest.id, stays, today); return <tr key={guest.id} className="border-b hover:bg-blue-50/40"><td className="px-3 py-3 font-mono text-xs">{guest.id.slice(0, 8)}</td><td className="px-3 py-3 font-semibold">{guest.first_name} {guest.last_name}</td><td className="px-3 py-3">{guest.date_of_birth ?? "—"}</td><td className="px-3 py-3">{guest.nationality ?? "—"}</td><td className="px-3 py-3">{guest.email ?? "—"}</td><td className="px-3 py-3">{guest.phone ?? "—"}</td><td className="px-3 py-3">{summary.lastStay ?? "—"}</td><td className="px-3 py-3">{summary.upcomingStay ?? "—"}</td><td className="px-3 py-3">{summary.total}</td><td className="px-3 py-3">{isVip(guest) ? <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">VIP</span> : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Standard</span>}</td></tr>; })}</tbody></table></div>{!guests.length ? <p className="p-6 text-sm text-muted-foreground">No guests found.</p> : null}</Card><div className="grid gap-4">{guests.map((guest) => <Card key={guest.id}><CardHeader><CardTitle>Guest profile · {guest.first_name} {guest.last_name}</CardTitle><CardDescription>Personal data, reservation history, notes, and future invoice/payment/document hooks without adding those modules.</CardDescription></CardHeader><CardContent className="space-y-3 pt-6"><GuestForm id={`guest-${guest.id}`} action={updateGuestAction} hotelId={hotel.id} guest={guest} submit="Save" /><div className="flex gap-2"><Button type="submit" form={`guest-${guest.id}`}>Save</Button><form action={deleteGuestAction}><input type="hidden" name="id" value={guest.id} /><input type="hidden" name="hotel_id" value={hotel.id} /><Button type="submit" variant="secondary">Delete</Button></form></div></CardContent></Card>)}</div></div>;
}

function matchesGuestFilter(guest: Guest, stays: GuestStay[], filter: string | undefined, today: string) {
  const summary = staySummary(guest.id, stays, today);
  if (filter === "vip") return isVip(guest);
  if (filter === "returning") return summary.total > 1;
  if (filter === "current") return summary.current;
  if (filter === "checked_out") return summary.lastStay !== null;
  return true;
}

function staySummary(guestId: string, stays: GuestStay[], today: string) {
  const guestStays = stays.filter((stay) => stay.primary_guest_id === guestId && stay.status !== "cancelled" && stay.status !== "no_show");
  const last = guestStays.filter((stay) => stay.check_out <= today).at(-1);
  const upcoming = guestStays.find((stay) => stay.check_in >= today && (stay.status === "confirmed" || stay.status === "inquiry"));
  const current = guestStays.some((stay) => stay.check_in <= today && stay.check_out > today && stay.status === "checked_in");
  return { total: guestStays.length, lastStay: last?.check_out ?? null, upcomingStay: upcoming?.check_in ?? null, current };
}

function isVip(guest: Guest) {
  return guest.notes?.toLowerCase().includes("vip") ?? false;
}

function GuestForm({ action, hotelId, guest, submit, id }: { action: (formData: FormData) => Promise<void>; hotelId: string; guest?: Guest; submit: string; id?: string }) {
  return <form id={id} action={action} className="grid gap-4 md:grid-cols-4"><input type="hidden" name="hotel_id" value={hotelId} />{guest?.id ? <input type="hidden" name="id" value={guest.id} /> : null}<Field name="first_name" label="First name" defaultValue={guest?.first_name ?? ""} /><Field name="last_name" label="Last name" required defaultValue={guest?.last_name ?? ""} /><Field name="email" label="Email" type="email" defaultValue={guest?.email ?? ""} /><Field name="phone" label="Phone" defaultValue={guest?.phone ?? ""} /><Field name="address_line" label="Address" defaultValue={guest?.address_line ?? ""} /><Field name="city" label="City" defaultValue={guest?.city ?? ""} /><Field name="zip" label="Zip" defaultValue={guest?.zip ?? ""} /><Field name="country" label="Country" defaultValue={guest?.country ?? ""} /><Field name="date_of_birth" label="Date of birth" type="date" defaultValue={guest?.date_of_birth ?? ""} /><Field name="nationality" label="Nationality" defaultValue={guest?.nationality ?? ""} /><div className="md:col-span-4"><Label>Notes</Label><Input name="notes" defaultValue={guest?.notes ?? ""} placeholder="VIP, passport/reference notes, preferences" /></div>{!id ? <Button type="submit" className="md:w-fit">{submit}</Button> : null}</form>;
}
function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string }) { return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props} /></div>; }
