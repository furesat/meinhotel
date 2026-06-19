import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { createGuestAction, deleteGuestAction, updateGuestAction } from "@/server/actions/guests";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hotelToday } from "@/lib/front-office/metrics";
import type { Database } from "@/types/database";
import type { Dictionary } from "@/lib/i18n";

type Guest = Database["public"]["Tables"]["guests"]["Row"];
type GuestStay = { primary_guest_id: string; status: string; check_in: string; check_out: string };
type Params = { error?: string; q?: string; filter?: string; sort?: string; selected?: string };
const guestFilterValues = ["", "vip", "returning", "current", "past"] as const;

export default async function GuestsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  const t = await getTranslations();
  if (!hotel) return <Card><CardHeader><CardTitle>{t.noHotel.needHotelTitle}</CardTitle><CardDescription>{t.noHotel.needHotelBody}</CardDescription></CardHeader></Card>;
  const q = (params.q ?? "").trim();
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  let guestQuery = supabase.from("guests").select("*").eq("hotel_id", hotel.id).order(params.sort === "created" ? "created_at" : "last_name");
  if (q) guestQuery = guestQuery.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%,notes.ilike.%${q}%`);
  const [guestsResult, staysResult] = await Promise.all([guestQuery, supabase.from("reservations").select("primary_guest_id, status, check_in, check_out").eq("hotel_id", hotel.id).order("check_in")]);
  const queryError = guestsResult.error ?? staysResult.error;
  const stays = (staysResult.data ?? []) as GuestStay[];
  const guests = (guestsResult.data ?? []).filter((guest) => matchesGuestFilter(guest, stays, params.filter, today));
  const selected = guests.find((guest) => guest.id === params.selected);

  return <div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.guests.eyebrow}</p><h1 className="text-2xl font-bold sm:text-3xl">{t.guests.title}</h1><p className="text-muted-foreground">{t.guests.subtitle}</p></div>{params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{params.error}</p> : null}{queryError ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.guests.loadError(queryError.message)}</p> : null}<Card><CardHeader><CardTitle>{t.guests.searchTitle}</CardTitle></CardHeader><CardContent className="space-y-3"><form className="grid gap-3 md:grid-cols-[1fr_auto_auto]"><Input name="q" defaultValue={q} placeholder={t.guests.searchPlaceholder} aria-label={t.common.search} />{params.filter ? <input type="hidden" name="filter" value={params.filter} /> : null}<select name="sort" defaultValue={params.sort ?? "name"} aria-label={t.guests.sortAria} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="name">{t.guests.sortName}</option><option value="created">{t.guests.sortCreated}</option></select><Button type="submit">{t.common.search}</Button></form><div className="flex flex-wrap gap-2">{guestFilterValues.map((value) => <Button key={value || "all"} asChild href={filterHref(value, q, params.sort)} variant={(params.filter ?? "") === value ? "default" : "secondary"} size="sm">{t.guests.filters[value]}</Button>)}</div></CardContent></Card>

    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <Card className="overflow-hidden"><div className="overflow-auto"><table className="w-full min-w-[60rem] text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>{[t.guests.headers.name, t.guests.headers.birthday, t.guests.headers.nationality, t.guests.headers.email, t.guests.headers.phone, t.guests.headers.lastStay, t.guests.headers.upcomingStay, t.guests.headers.total, t.guests.headers.vip, ""].map((heading, index) => <th key={index} className="border-b px-3 py-3 font-semibold">{heading}</th>)}</tr></thead><tbody>{guests.map((guest) => { const summary = staySummary(guest.id, stays, today); return <tr key={guest.id} className={`border-b hover:bg-blue-50/40 ${selected?.id === guest.id ? "bg-blue-50/60" : ""}`}><td className="px-3 py-3 font-semibold"><Link href={guestHref(guest.id, q, params.filter, params.sort)} className="text-blue-700 hover:underline">{guest.first_name} {guest.last_name}</Link></td><td className="px-3 py-3">{guest.date_of_birth ?? "—"}</td><td className="px-3 py-3">{guest.nationality ?? "—"}</td><td className="px-3 py-3">{guest.email ?? "—"}</td><td className="px-3 py-3">{guest.phone ?? "—"}</td><td className="px-3 py-3">{summary.lastStay ?? "—"}</td><td className="px-3 py-3">{summary.upcomingStay ?? "—"}</td><td className="px-3 py-3">{summary.total}</td><td className="px-3 py-3">{isVip(guest) ? <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">{t.guests.vip}</span> : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{t.guests.standard}</span>}</td><td className="px-3 py-3"><Button asChild size="sm" variant="secondary" href={guestHref(guest.id, q, params.filter, params.sort)}>{t.guests.open}</Button></td></tr>; })}</tbody></table></div>{!guests.length ? <p className="p-6 text-sm text-muted-foreground">{t.guests.noGuests}</p> : null}</Card>

      {selected ? <GuestProfilePanel guest={selected} hotelId={hotel.id} summary={staySummary(selected.id, stays, today)} t={t} /> : <Card id="new-guest"><CardHeader><CardTitle>{t.guests.newGuest}</CardTitle><CardDescription>{t.guests.newGuestDesc}</CardDescription></CardHeader><CardContent><GuestForm action={createGuestAction} hotelId={hotel.id} submit={t.guests.create} t={t} /></CardContent></Card>}
    </div></div>;
}

function GuestProfilePanel({ guest, hotelId, summary, t }: { guest: Guest; hotelId: string; summary: ReturnType<typeof staySummary>; t: Dictionary }) {
  return <Card className="xl:sticky xl:top-20 xl:h-fit"><CardHeader><CardTitle>{guest.first_name} {guest.last_name}</CardTitle><CardDescription>{t.guests.summary(summary.lastStay ?? "—", summary.upcomingStay ?? "—", summary.total, summary.current ? t.guests.currentlyInHouse : "")}</CardDescription></CardHeader><CardContent className="space-y-3"><GuestForm id={`guest-${guest.id}`} action={updateGuestAction} hotelId={hotelId} guest={guest} submit={t.common.save} t={t} /><div className="flex flex-wrap gap-2"><Button type="submit" form={`guest-${guest.id}`}>{t.common.saveChanges}</Button><Button asChild variant="ghost" href="/guests">{t.common.close}</Button><form action={deleteGuestAction}><input type="hidden" name="id" value={guest.id} /><input type="hidden" name="hotel_id" value={hotelId} /><ConfirmSubmit variant="secondary" message={t.guests.deleteConfirm}>{t.common.delete}</ConfirmSubmit></form></div></CardContent></Card>;
}

function matchesGuestFilter(guest: Guest, stays: GuestStay[], filter: string | undefined, today: string) {
  const summary = staySummary(guest.id, stays, today);
  if (filter === "vip") return isVip(guest);
  if (filter === "returning") return summary.total > 1;
  if (filter === "current") return summary.current;
  if (filter === "past") return summary.lastStay !== null;
  return true;
}

function staySummary(guestId: string, stays: GuestStay[], today: string) {
  const guestStays = stays.filter((stay) => stay.primary_guest_id === guestId && stay.status !== "cancelled" && stay.status !== "no_show");
  const past = guestStays.filter((stay) => stay.check_out <= today);
  const last = past.reduce<GuestStay | null>((latest, stay) => (!latest || stay.check_out > latest.check_out ? stay : latest), null);
  const upcoming = guestStays.find((stay) => stay.check_in >= today && (stay.status === "confirmed" || stay.status === "inquiry"));
  const current = guestStays.some((stay) => stay.check_in <= today && stay.check_out > today && stay.status === "checked_in");
  return { total: guestStays.length, lastStay: last?.check_out ?? null, upcomingStay: upcoming?.check_in ?? null, current };
}

function isVip(guest: Guest) {
  return guest.notes?.toLowerCase().includes("vip") ?? false;
}

function filterHref(filter: string, q: string, sort: string | undefined) {
  const params = new URLSearchParams();
  if (filter) params.set("filter", filter);
  if (q) params.set("q", q);
  if (sort) params.set("sort", sort);
  const query = params.toString();
  return query ? `/guests?${query}` : "/guests";
}

function guestHref(id: string, q: string, filter: string | undefined, sort: string | undefined) {
  const params = new URLSearchParams({ selected: id });
  if (q) params.set("q", q);
  if (filter) params.set("filter", filter);
  if (sort) params.set("sort", sort);
  return `/guests?${params.toString()}`;
}

function GuestForm({ action, hotelId, guest, submit, id, t }: { action: (formData: FormData) => Promise<void>; hotelId: string; guest?: Guest; submit: string; id?: string; t: Dictionary }) {
  return <form id={id} action={action} className="grid gap-4 md:grid-cols-2"><input type="hidden" name="hotel_id" value={hotelId} />{guest?.id ? <input type="hidden" name="id" value={guest.id} /> : null}<Field name="first_name" label={t.guests.firstName} defaultValue={guest?.first_name ?? ""} /><Field name="last_name" label={t.guests.lastName} required defaultValue={guest?.last_name ?? ""} /><Field name="email" label={t.guests.email} type="email" defaultValue={guest?.email ?? ""} /><Field name="phone" label={t.guests.phone} defaultValue={guest?.phone ?? ""} /><Field name="address_line" label={t.guests.address} defaultValue={guest?.address_line ?? ""} /><Field name="city" label={t.guests.city} defaultValue={guest?.city ?? ""} /><Field name="zip" label={t.guests.zip} defaultValue={guest?.zip ?? ""} /><Field name="country" label={t.guests.country} defaultValue={guest?.country ?? ""} /><Field name="date_of_birth" label={t.guests.dateOfBirth} type="date" defaultValue={guest?.date_of_birth ?? ""} /><Field name="nationality" label={t.guests.nationality} defaultValue={guest?.nationality ?? ""} /><div className="md:col-span-2"><Label htmlFor={id ? `${id}-notes` : "guest-notes"}>{t.guests.notes}</Label><Input id={id ? `${id}-notes` : "guest-notes"} name="notes" defaultValue={guest?.notes ?? ""} placeholder={t.guests.notesPlaceholder} /></div>{!id ? <Button type="submit" className="md:w-fit">{submit}</Button> : null}</form>;
}

function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string }) {
  return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props} /></div>;
}
