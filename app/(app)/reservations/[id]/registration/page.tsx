/* eslint-disable @typescript-eslint/no-explicit-any */
import { CountrySelect } from "@/components/geo/country-select";
import { formatHotelDateRange } from "@/lib/dates/format";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatGuestName } from "@/components/front-office-utils";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { proposeFromProfile } from "@/lib/guest-cards/payload";
import { getAppLanguage } from "@/lib/i18n";
import { registrationStrings, type RegistrationStrings } from "@/lib/front-office/registration-i18n";
import { createClient } from "@/lib/supabase/server";
import { completeGuestCard, createGuestCardsForReservationAction, updateGuestCard, verifyGuestCard } from "@/server/actions/guest-cards";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ card?: string }> };
const policeStates = ["NOT_READY", "READY", "SENT", "ACCEPTED", "REJECTED"] as const;
const guestCardFields = [
  ["legal_first_name", "text"], ["legal_last_name", "text"], ["birth_date", "date"],
  ["nationality", "country"], ["document_type", "text"], ["document_number", "text"],
  ["document_issue_date", "date"], ["document_issued_by", "text"],
  ["address_line", "text"], ["city", "text"], ["zip", "text"], ["country", "country"],
  ["arrival_date", "date"], ["departure_date", "date"],
] as const;

export default async function RegistrationPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { card: selectedCardId } = await searchParams;
  const language = await getAppLanguage();
  const t = registrationStrings[language];
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return null;

  const supabase: any = await createClient();
  const reservationResult = await supabase.from("reservations")
    .select("id, check_in, check_out, status, rooms(number), guests(first_name, last_name, email)")
    .eq("hotel_id", hotel.id).eq("id", id).maybeSingle();
  if (!reservationResult.data) notFound();
  const cardsResult = await supabase.from("guest_cards")
    .select("*, stay_guests(id, role, age_at_checkin, occupant_status, folio_window, guests(*))")
    .eq("hotel_id", hotel.id).eq("reservation_id", id).order("created_at");
  const cards = cardsResult.data ?? [];
  const selected = cards.find((card: any) => card.id === selectedCardId) ?? cards[0];
  const completed = cards.filter((card: any) => ["COMPLETED", "VERIFIED"].includes(card.completion_status)).length;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">{t.eyebrow}</p>
          <h1 className="text-2xl font-bold">{t.title}</h1>
          <p className="text-muted-foreground">
            {t.reservation} {id.slice(0, 8)} · {t.room} {reservationResult.data.rooms?.number ?? "—"} ·
            {" "}{formatHotelDateRange(reservationResult.data.check_in, reservationResult.data.check_out, language)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={createGuestCardsForReservationAction}>
            <input type="hidden" name="reservation_id" value={id} />
            <input type="hidden" name="return_to" value={`/reservations/${id}/registration`} />
            <Button type="submit">{t.createAll}</Button>
          </form>
          <Button asChild variant="secondary">
            <Link href={`/reservations?selected=${id}&tab=guest`}>{t.back}</Link>
          </Button>
        </div>
      </header>

      <Card>
        <CardContent className="grid gap-3 p-4 md:grid-cols-3">
          <Metric label={t.completedCards} value={`${completed}/${cards.length}`} />
          <Metric label={t.primaryCard} value={
            cards.some((card: any) => card.stay_guests?.role === "PRIMARY" &&
              ["COMPLETED", "VERIFIED"].includes(card.completion_status))
              ? t.completed : t.missing
          } />
          <Metric label={t.openCards} value={String(cards.length - completed)} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader><CardTitle>{t.stayGuests}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {cards.map((card: any) => (
              <Link key={card.id} href={`/reservations/${id}/registration?card=${card.id}`}
                className={`block rounded-xl border p-3 text-sm ${selected?.id === card.id ? "border-blue-500 bg-blue-50" : "bg-white"}`}>
                <div className="font-medium">{formatGuestName(card.stay_guests?.guests)}</div>
                <div className="text-xs text-muted-foreground">
                  {t.roles[card.stay_guests?.role] ?? card.stay_guests?.role} ·
                  {" "}{t.cardStatuses[card.completion_status] ?? card.completion_status}
                </div>
                {Array.isArray(card.missing_required_fields) && card.missing_required_fields.length
                  ? <div className="mt-1 text-xs text-amber-700">{t.missingCount} {card.missing_required_fields.length}</div>
                  : null}
              </Link>
            ))}
            {!cards.length ? <p className="text-sm text-muted-foreground">{t.noCards}</p> : null}
          </CardContent>
        </Card>
        {selected ? <GuestCardEditor card={selected} t={t} /> : null}
      </div>
    </div>
  );
}

function GuestCardEditor({ card: stored, t }: { card: any; t: RegistrationStrings }) {
  const { card, proposed } = proposeFromProfile<any>(stored, stored.stay_guests?.guests);
  const missing: string[] = Array.isArray(card.missing_required_fields) ? card.missing_required_fields : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{formatGuestName(card.stay_guests?.guests)} · {t.cardStatuses[card.completion_status] ?? card.completion_status}</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={updateGuestCard} className="grid gap-3 md:grid-cols-2">
          <input type="hidden" name="id" value={card.id} />
          {proposed.length ? <p className="rounded-xl border bg-muted p-3 text-sm md:col-span-2">{t.fromProfile}</p> : null}
          {guestCardFields.map(([name, type]) => (
            type === "country" ? (
              <label key={name} className="text-sm">
                <span className="mb-1 block font-medium">{t.fields[name]}</span>
                <CountrySelect name={name} defaultValue={card[name]} placeholder={t.fields[name]} className="h-10 w-full rounded-xl border bg-white px-3" />
              </label>
            ) : <Field key={name} name={name} label={t.fields[name]} value={card[name]} type={type} />
          ))}
          <label className="text-sm">
            <span className="mb-1 block font-medium">{t.policeStatus}</span>
            <select name="police_status" defaultValue={card.police_status} className="h-10 w-full rounded-xl border bg-white px-3">
              {policeStates.map(state => <option key={state} value={state}>{t.policeStatuses[state]}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="privacy_consent" value="true" defaultChecked={card.privacy_consent} />
            {t.privacyConsent}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="marketing_consent" value="true" defaultChecked={card.marketing_consent} />
            {t.marketingConsent}
          </label>
          <label className="text-sm md:col-span-2">
            <span className="mb-1 block font-medium">{t.signature}</span>
            <textarea name="signature" defaultValue={card.signature ?? ""} className="min-h-20 w-full rounded-xl border px-3 py-2" />
          </label>
          {missing.length ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 md:col-span-2">
              {t.missingFields}: {missing.map(field => t.fields[field] ?? field).join(", ")}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <Button type="submit">{t.saveCard}</Button>
          </div>
        </form>
        <div className="mt-3 flex flex-wrap gap-2">
          <form action={completeGuestCard}>
            <input type="hidden" name="id" value={card.id} />
            <Button type="submit" variant="secondary"
              disabled={missing.length > 0 || card.completion_status !== "DRAFT"}>{t.completeCard}</Button>
          </form>
          <form action={verifyGuestCard}>
            <input type="hidden" name="id" value={card.id} />
            <Button type="submit" variant="secondary"
              disabled={card.completion_status === "VERIFIED"}>{t.verifyCard}</Button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}

function Field({ name, label, value, type = "text" }: {
  name: string; label: string; value?: string | null; type?: string;
}) {
  return (
    <label className="text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      <input name={name} type={type} defaultValue={value ?? ""} className="h-10 w-full rounded-xl border px-3" />
    </label>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-slate-50 p-3">
      <p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p>
      <p className="text-lg font-bold">{value}</p>
    </div>
  );
}
