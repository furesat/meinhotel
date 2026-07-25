"use server";

// Reception guest search + inline creation. Both actions derive the hotel from
// the AUTHENTICATED session (never from a browser-provided hotel id), return
// plain typed results (no redirects — they are called from the reservation
// dialog, which must stay open) and never leak raw database errors.

import { getCurrentHotel, getCurrentMembership, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { findGuestDuplicateError, readGuestDuplicateChecks } from "@/lib/guests/duplicates";
import { hasPermission, type HotelPermission } from "@/lib/auth/permissions";
import { buildReceptionGuestPatch } from "@/lib/front-office/guest-edit";

// Reservation-workflow guest writes require reservation write permission, so
// staff / housekeeping / accounting cannot create or edit guest profiles from
// the reception dialog (the server is authoritative; hiding UI is not enough).
async function requireGuestWrite(permission: HotelPermission): Promise<{ hotelId: string } | { error: string }> {
  const membership = await getCurrentMembership();
  if (!membership) return { error: "Önce bir otel oluşturun." };
  if (!hasPermission(membership.role, permission)) return { error: "Bu işlem için yetkiniz yok." };
  return { hotelId: membership.hotel.id };
}

export type ReceptionGuestRow = {
  id: string;
  hotel_id: string;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  nationality: string | null;
  /** Profile date of birth — prefills a child slot's DOB and lets the age at
   *  check-in be derived without a second profile fetch. */
  date_of_birth: string | null;
  vip: boolean | null;
  blacklist: boolean | null;
};

const GUEST_COLUMNS =
  "id, hotel_id, first_name, last_name, company_name, email, phone, city, nationality, date_of_birth, vip, blacklist";

export type GuestSearchResult =
  | { ok: true; guests: ReceptionGuestRow[] }
  | { ok: false; error: string };

// Escape ilike wildcards and strip PostgREST or() delimiters from user input.
function likePattern(token: string): string {
  return `%${token.replace(/[%_\\]/g, (c) => `\\${c}`).replace(/[(),."]/g, " ").trim()}%`;
}

/**
 * Server-filtered guest search for the current hotel. Splits the query into
 * tokens; each token must match first/last/company name, e-mail or phone
 * (AND across tokens, OR across columns) so "ada love" finds "Ada Lovelace".
 */
export async function searchReceptionGuests(query: string): Promise<GuestSearchResult> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, error: "Önce bir otel oluşturun." };
    const tokens = (query ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 4);
    if (!tokens.length) return { ok: true, guests: [] };
    const supabase = await createClient();
    let request = supabase
      .from("guests")
      .select(GUEST_COLUMNS)
      .eq("hotel_id", hotel.id);
    for (const token of tokens) {
      const like = likePattern(token);
      request = request.or(
        `first_name.ilike.${like},last_name.ilike.${like},company_name.ilike.${like},email.ilike.${like},phone.ilike.${like}`,
      );
    }
    const { data, error } = await request.order("last_name", { ascending: true }).limit(20);
    if (error) {
      console.error("pms:guest-search-failed", { hotelId: hotel.id, code: error.code });
      return { ok: false, error: "Misafir araması başarısız oldu. Tekrar deneyin." };
    }
    return { ok: true, guests: (data ?? []) as ReceptionGuestRow[] };
  } catch (error) {
    console.error("pms:guest-search-crashed", error);
    return { ok: false, error: "Misafir araması başarısız oldu. Tekrar deneyin." };
  }
}

export type CreateReceptionGuestInput = {
  firstName: string;
  lastName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  nationality?: string;
  language?: string;
  country?: string;
  city?: string;
  addressLine?: string;
  zip?: string;
  dateOfBirth?: string;
  gender?: string;
  documentType?: string;
  documentNumber?: string;
  notes?: string;
  /** true = the user saw the similar-guest warning and still wants a new guest. */
  confirmDespiteSimilar?: boolean;
};

export type CreateReceptionGuestResult =
  | { ok: true; guest: ReceptionGuestRow }
  | { ok: false; code: "similar"; error: string; candidates: ReceptionGuestRow[] }
  | { ok: false; code: "validation" | "duplicate" | "error"; error: string };

function clean(value: string | undefined | null): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length ? trimmed : null;
}

const GENDERS = new Set(["female", "male", "diverse", "not_specified"]);

/**
 * Transactional inline guest creation for the reservation dialog: exactly one
 * insert, complete row returned, hotel derived server-side. Same-name guests
 * are legal — an apparent duplicate produces a NON-blocking warning with the
 * matching candidates unless the caller explicitly confirmed.
 */
export async function createReceptionGuest(
  input: CreateReceptionGuestInput,
): Promise<CreateReceptionGuestResult> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, code: "validation", error: "Önce bir otel oluşturun." };
    // Inline guest creation is part of the reservation workflow — gate on it.
    const gate = await requireGuestWrite("reservation.create");
    if ("error" in gate) return { ok: false, code: "validation", error: gate.error };

    const firstName = clean(input.firstName);
    const lastName = clean(input.lastName);
    const companyName = clean(input.companyName);
    if (!firstName && !lastName && !companyName) {
      return { ok: false, code: "validation", error: "Ad, soyad veya firma adı gerekli." };
    }
    const gender = clean(input.gender);
    if (gender && !GENDERS.has(gender)) {
      return { ok: false, code: "validation", error: "Cinsiyet değeri geçersiz." };
    }
    const dateOfBirth = clean(input.dateOfBirth);
    if (dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      return { ok: false, code: "validation", error: "Doğum tarihi geçersiz." };
    }

    const supabase = await createClient();
    const email = clean(input.email);
    const phone = clean(input.phone);
    const documentNumber = clean(input.documentNumber);

    // Hotel-configured HARD duplicate blocks (phone/e-mail/ID) stay blocking.
    const dupError = await findGuestDuplicateError(
      supabase,
      hotel.id,
      readGuestDuplicateChecks((hotel as { settings?: unknown }).settings),
      { email, phone, documentNumber },
    );
    if (dupError) return { ok: false, code: "duplicate", error: dupError };

    // Same-name guests are allowed; warn once with the candidates instead of
    // silently creating a lookalike or auto-merging records.
    if (!input.confirmDespiteSimilar && (firstName || lastName)) {
      let similarQuery = supabase
        .from("guests")
        .select(GUEST_COLUMNS)
        .eq("hotel_id", hotel.id)
        .limit(5);
      if (firstName) similarQuery = similarQuery.ilike("first_name", firstName);
      if (lastName) similarQuery = similarQuery.ilike("last_name", lastName);
      const { data: similar } = await similarQuery;
      if (similar?.length) {
        return {
          ok: false,
          code: "similar",
          error: "Aynı isimde misafir(ler) zaten var. Birini seçin veya yine de yeni oluşturun.",
          candidates: similar as ReceptionGuestRow[],
        };
      }
    }

    const { data, error } = await supabase
      .from("guests")
      .insert({
        hotel_id: hotel.id,
        first_name: firstName ?? "",
        // Schema requires last_name NOT NULL; company-only guests store "".
        last_name: lastName ?? "",
        company_name: companyName,
        email,
        phone,
        nationality: clean(input.nationality),
        language: clean(input.language),
        country: clean(input.country),
        city: clean(input.city),
        address_line: clean(input.addressLine),
        zip: clean(input.zip),
        date_of_birth: dateOfBirth,
        gender,
        document_type: clean(input.documentType),
        document_number: documentNumber,
        notes: clean(input.notes),
      })
      .select(GUEST_COLUMNS)
      .single();
    if (error || !data) {
      console.error("pms:guest-create-failed", { hotelId: hotel.id, code: error?.code });
      return { ok: false, code: "error", error: "Misafir kaydedilemedi. Tekrar deneyin." };
    }
    return { ok: true, guest: data as ReceptionGuestRow };
  } catch (error) {
    console.error("pms:guest-create-crashed", error);
    return { ok: false, code: "error", error: "Misafir kaydedilemedi. Tekrar deneyin." };
  }
}

export type GuestRecordResult =
  | { ok: true; guest: ReceptionGuestRow }
  | { ok: false; code: "not_found" | "cross_hotel" | "error"; error: string };

/** Load the freshest guest row (edit prefill). Membership-scoped; the write path
 *  is where reservation permission is enforced. */
export async function getReceptionGuest(id: string): Promise<GuestRecordResult> {
  try {
    const user = await requireUser();
    const hotel = await getCurrentHotel(user.id);
    if (!hotel) return { ok: false, code: "error", error: "Önce bir otel oluşturun." };
    const clean_id = clean(id);
    if (!clean_id) return { ok: false, code: "not_found", error: "Misafir kaydı bulunamadı." };
    const supabase = await createClient();
    const { data } = await supabase.from("guests").select(GUEST_COLUMNS).eq("id", clean_id).maybeSingle();
    if (!data) return { ok: false, code: "not_found", error: "Misafir kaydı bulunamadı." };
    if ((data as ReceptionGuestRow).hotel_id !== hotel.id) return { ok: false, code: "cross_hotel", error: "Bu misafir başka bir otele ait." };
    return { ok: true, guest: data as ReceptionGuestRow };
  } catch (error) {
    console.error("pms:guest-get-crashed", error);
    return { ok: false, code: "error", error: "Misafir yüklenemedi. Tekrar deneyin." };
  }
}

// The fields the CONTEXT-AWARE reservation editor may expose. Each optional key
// is written ONLY when the client presented it (the primary editor sends contact,
// a child editor sends nationality + date_of_birth); anything the editor did not
// present — and country, gender, document_*, address, zip, notes, consent, which
// it never renders — is preserved.
export type UpdateReceptionGuestInput = {
  id: string;
  firstName: string;
  lastName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  city?: string;
  nationality?: string;
  dateOfBirth?: string;
};

export type UpdateReceptionGuestResult =
  | { ok: true; guest: ReceptionGuestRow }
  | { ok: false; code: "validation" | "permission" | "not_found" | "cross_hotel" | "duplicate" | "error"; error: string };

/**
 * PATCH the currently-selected reservation guest WITHOUT changing which guest is
 * selected. Writes ONLY the compact editor's columns (name/company/email/phone/
 * city) so profile fields it does not render — nationality, birth date, document
 * data, address, notes — are preserved. Enforces reservation.edit permission and
 * hotel-scoped ownership, keeps the hard duplicate blocks (excluding the guest
 * itself), returns the refreshed row so the label updates immediately. No
 * redirect — the reservation dialog stays open with its unsaved values intact.
 */
export async function updateReceptionGuest(
  input: UpdateReceptionGuestInput,
): Promise<UpdateReceptionGuestResult> {
  try {
    await requireUser();
    const gate = await requireGuestWrite("reservation.edit");
    if ("error" in gate) return { ok: false, code: "permission", error: gate.error };
    const hotelId = gate.hotelId;
    const id = clean(input.id);
    if (!id) return { ok: false, code: "validation", error: "Kayıt bulunamadı." };

    const firstName = clean(input.firstName);
    const lastName = clean(input.lastName);
    const companyName = clean(input.companyName);
    if (!firstName && !lastName && !companyName) {
      return { ok: false, code: "validation", error: "Ad, soyad veya firma adı gerekli." };
    }

    const supabase = await createClient();
    // Ownership revalidation before any write (RLS is the hard backstop).
    const { data: existing } = await supabase
      .from("guests")
      .select("id, hotel_id")
      .eq("id", id)
      .maybeSingle();
    if (!existing) return { ok: false, code: "not_found", error: "Misafir kaydı bulunamadı." };
    if ((existing as { hotel_id: string }).hotel_id !== hotelId) {
      return { ok: false, code: "cross_hotel", error: "Bu misafir başka bir otele ait." };
    }

    const email = clean(input.email);
    const phone = clean(input.phone);
    const dateOfBirth = clean(input.dateOfBirth);
    if (dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      return { ok: false, code: "validation", error: "Doğum tarihi geçersiz." };
    }
    const hotel = await getCurrentHotel();
    // Keep the configured hard duplicate blocks, excluding the guest itself. Only
    // fields the editor actually presented take part (a child edit sends no
    // contact, so it can never trip an e-mail/phone duplicate).
    const dupError = await findGuestDuplicateError(
      supabase,
      hotelId,
      readGuestDuplicateChecks((hotel as { settings?: unknown } | null)?.settings),
      { email, phone, documentNumber: null },
      id,
    );
    if (dupError) return { ok: false, code: "duplicate", error: dupError };

    // PATCH: ONLY the fields the editor PRESENTED (built by the pure guest-edit
    // module). A key that is absent from `input` is never in the payload, so that
    // profile column is preserved. nationality/date_of_birth are written only by
    // the accompanying/child editors (an explicit profile edit).
    const editInput: Parameters<typeof buildReceptionGuestPatch>[0] = {
      firstName: firstName ?? "",
      lastName: lastName ?? "",
    };
    if ("companyName" in input) editInput.companyName = companyName;
    if ("email" in input) editInput.email = email;
    if ("phone" in input) editInput.phone = phone;
    if ("city" in input) editInput.city = clean(input.city);
    if ("nationality" in input) editInput.nationality = clean(input.nationality);
    if ("dateOfBirth" in input) editInput.dateOfBirth = dateOfBirth;
    const guestPatch = buildReceptionGuestPatch(editInput);
    const { data, error } = await supabase
      .from("guests")
      .update(guestPatch as never)
      .eq("id", id)
      .eq("hotel_id", hotelId)
      .select(GUEST_COLUMNS)
      .single();
    if (error || !data) {
      console.error("pms:guest-update-failed", { hotelId, code: error?.code });
      return { ok: false, code: "error", error: "Misafir güncellenemedi. Tekrar deneyin." };
    }
    return { ok: true, guest: data as ReceptionGuestRow };
  } catch (error) {
    console.error("pms:guest-update-crashed", error);
    return { ok: false, code: "error", error: "Misafir güncellenemedi. Tekrar deneyin." };
  }
}
