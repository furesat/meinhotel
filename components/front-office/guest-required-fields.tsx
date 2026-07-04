import { anyGuestRequirement, type GuestRequirements } from "@/lib/front-office/guest-requirements";

// Renders the guest inputs that the hotel requires when a NEW guest is typed
// into a reservation (Settings → Reservation → Guest). Plain component (no
// hooks) so it works in both the client reception form and the server
// ReservationForm. Field names match what the reservation actions read.
export function GuestRequiredFields({ req, show = true }: { req: GuestRequirements; show?: boolean }) {
  if (!show || !anyGuestRequirement(req)) return null;
  const showEmail = req.email || req.phoneOrEmailOrId;
  const showPhone = req.phone || req.phoneOrEmailOrId;
  const showId = req.idDocument || req.phoneOrEmailOrId;
  return (
    <div className="grid gap-2 rounded-xl border border-[var(--pms-border,#e2e8f0)] p-2 sm:grid-cols-2">
      {req.phoneOrEmailOrId ? (
        <p className="text-xs text-[var(--pms-text-dim,#64748b)] sm:col-span-2">Telefon, e-posta veya kimlikten en az biri gerekli</p>
      ) : null}
      {showEmail ? <Field name="guest_email" type="email" label="E-posta" required={req.email} /> : null}
      {showPhone ? <Field name="guest_phone" label="Telefon" required={req.phone} /> : null}
      {showId ? <Field name="guest_document_number" label="TCKN / Pasaport No" required={req.idDocument} /> : null}
      {req.birthDate ? <Field name="guest_dob" type="date" label="Doğum tarihi" required /> : null}
      {req.nationality ? <Field name="guest_nationality" label="Uyruk" required /> : null}
      {req.gender ? (
        <label className="text-sm">
          <span className="mb-1 block font-medium">Cinsiyet</span>
          <select name="guest_gender" required defaultValue="" className={FIELD_CLASS}>
            <option value="" disabled>—</option>
            <option value="female">Kadın</option>
            <option value="male">Erkek</option>
            <option value="diverse">Diğer</option>
            <option value="not_specified">Belirtilmemiş</option>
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
