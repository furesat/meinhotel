import type { AppLanguage } from "@/lib/i18n";
import { anyGuestRequirement, type GuestRequirements } from "@/lib/front-office/guest-requirements";

const labels = {
  de: { oneOf: "Bitte Telefon, E-Mail oder Ausweisnummer angeben", email: "E-Mail", phone: "Telefon", document: "Ausweis-/Passnummer", birthDate: "Geburtsdatum", nationality: "Staatsangehörigkeit", gender: "Geschlecht", female: "Weiblich", male: "Männlich", diverse: "Divers", unspecified: "Keine Angabe" },
  en: { oneOf: "Please enter phone, e-mail or ID number", email: "E-mail", phone: "Phone", document: "ID / passport no.", birthDate: "Date of birth", nationality: "Nationality", gender: "Gender", female: "Female", male: "Male", diverse: "Diverse", unspecified: "Not specified" },
  tr: { oneOf: "Telefon, e-posta veya kimlikten en az biri gerekli", email: "E-posta", phone: "Telefon", document: "Kimlik / Pasaport No", birthDate: "Doğum tarihi", nationality: "Uyruk", gender: "Cinsiyet", female: "Kadın", male: "Erkek", diverse: "Diğer", unspecified: "Belirtilmemiş" },
} satisfies Record<AppLanguage, Record<string, string>>;

// Renders the guest inputs that the hotel requires when a NEW guest is typed
// into a reservation (Settings → Reservation → Guest). Plain component (no
// hooks) so it works in both the client reception form and the server
// ReservationForm. Field names match what the reservation actions read.
export function GuestRequiredFields({ req, language, show = true }: { req: GuestRequirements; language: AppLanguage; show?: boolean }) {
  if (!show || !anyGuestRequirement(req)) return null;
  const l = labels[language];
  const showEmail = req.email || req.phoneOrEmailOrId;
  const showPhone = req.phone || req.phoneOrEmailOrId;
  const showId = req.idDocument || req.phoneOrEmailOrId;
  return (
    <div className="grid gap-2 rounded-xl border border-[var(--pms-border,#e2e8f0)] p-2 sm:grid-cols-2">
      {req.phoneOrEmailOrId ? (
        <p className="text-xs text-[var(--pms-text-dim,#64748b)] sm:col-span-2">{l.oneOf}</p>
      ) : null}
      {showEmail ? <Field name="guest_email" type="email" label={l.email} required={req.email} /> : null}
      {showPhone ? <Field name="guest_phone" label={l.phone} required={req.phone} /> : null}
      {showId ? <Field name="guest_document_number" label={l.document} required={req.idDocument} /> : null}
      {req.birthDate ? <Field name="guest_dob" type="date" label={l.birthDate} required /> : null}
      {req.nationality ? <Field name="guest_nationality" label={l.nationality} required /> : null}
      {req.gender ? (
        <label className="text-sm">
          <span className="mb-1 block font-medium">{l.gender}</span>
          <select name="guest_gender" required defaultValue="" className={FIELD_CLASS}>
            <option value="" disabled>—</option>
            <option value="female">{l.female}</option>
            <option value="male">{l.male}</option>
            <option value="diverse">{l.diverse}</option>
            <option value="not_specified">{l.unspecified}</option>
          </select>
        </label>
      ) : null}
    </div>
  );
}

const FIELD_CLASS = "h-10 w-full rounded-xl border border-[var(--pms-border,#cbd5e1)] bg-[var(--pms-card2,#ffffff)] px-3 text-sm outline-none";

function Field({ name, label, type = "text", required }: { name: string; label: string; type?: string; required?: boolean }) {
  return (
    <label className="text-sm">
      <span className="mb-1 block font-medium">{label}{required ? " *" : ""}</span>
      <input name={name} type={type} required={required} className={FIELD_CLASS} />
    </label>
  );
}
