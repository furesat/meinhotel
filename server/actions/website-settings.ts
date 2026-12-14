/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Hotel-website management from inside the PMS.
//
// Every action here is STAFF-facing and runs through the normal authenticated,
// RLS-aware client — never the service-role client. The hotel is taken from the
// signed-in user's membership, never from the form, so a crafted request cannot
// edit another tenant's website. (The public site is the opposite case: it reads
// with the service-role client and writes nothing.)
//
// Photos live in the public `website-media` storage bucket under
// `<hotel_id>/<collection>/…`; the storage policies enforce the same membership
// rule, so an upload can only ever land in the uploader's own hotel folder.

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { appErrorMessage } from "@/lib/app-errors";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { buildWebsiteConfig } from "@/lib/website/config";
import {
  formValues,
  parseWebsiteExtra,
  parseWebsiteGroup,
  parseWebsiteRoomContent,
  websiteGroup,
  type WebsiteSettingsError,
} from "@/lib/validations/website-settings";
import { normalizeHostname } from "@/lib/website/hostname";
import { EXTRA_PRICING_MODES } from "@/lib/website/extras";

const PATH = "/settings";
const SECTION = `${PATH}?section=website`;

const MESSAGES: Record<WebsiteSettingsError, string> = {
  unknown_group: "Bilinmeyen ayar grubu.",
  invalid_slug: "Adres (slug) yalnızca küçük harf, rakam ve tire içerebilir.",
  invalid_color: "Renk #1f3b33 biçiminde olmalı.",
  invalid_time: "Saat SS:DD biçiminde olmalı.",
  invalid_email: "Geçerli bir e-posta girin.",
  invalid_number: "Sayısal alanı kontrol edin.",
  invalid_locale: "Varsayılan dil, yayınlanan diller arasında olmalı.",
  empty_locales: "En az bir dil seçilmeli.",
  invalid_currency: "Para birimi 3 harfli olmalı (örn. EUR).",
  invalid_payment_mode: "Geçersiz ödeme yöntemi.",
  invalid_room_type: "Oda tipi bulunamadı.",
};

function done(open: string, message = "Kaydedildi."): never {
  revalidatePath(PATH);
  redirect(`${SECTION}&open=${encodeURIComponent(open)}&message=${encodeURIComponent(message)}`);
}

function fail(open: string, message: string): never {
  redirect(`${SECTION}&open=${encodeURIComponent(open)}&error=${encodeURIComponent(message)}`);
}

async function requireHotel(open: string) {
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) fail(open, "Önce otel oluşturun.");
  if (!hasPermission(membership.role, "view_profile.hotel_manage")) fail(open, appErrorMessage("role_not_allowed", await getAppLanguage()));
  return membership.hotel as any;
}

function jsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * The website row, created on first save from the PMS-derived defaults so a
 * hotel never has to "set up" a website before it can edit one field of it.
 */
async function ensureSiteRow(db: any, hotel: any, open: string): Promise<Record<string, unknown>> {
  const { data: existing } = await db.from("website_sites").select("*").eq("hotel_id", hotel.id).maybeSingle();
  if (existing) return existing;

  const config = buildWebsiteConfig({ hotel });
  const { data, error } = await db
    .from("website_sites")
    .insert({
      hotel_id: hotel.id,
      slug: config.slug,
      default_locale: config.defaultLocale,
      locales: config.locales,
      currency: config.currency,
    })
    .select("*")
    .maybeSingle();
  if (error || !data) fail(open, error?.message ?? "Web sitesi kaydı oluşturulamadı.");
  return data;
}

/** Settings groups (site / brand / content / contact / policies / seo). */
export async function saveWebsiteSettingsGroupAction(formData: FormData) {
  const group = String(formData.get("__group") ?? "");
  const definition = websiteGroup(group);
  if (!definition) fail("site", MESSAGES.unknown_group);

  const hotel = await requireHotel(group);
  const values = formValues(Object.fromEntries(formDataEntries(formData)));
  const parsed = parseWebsiteGroup(group, values);
  if (!parsed.ok) fail(group, `${MESSAGES[parsed.error]} (${parsed.field})`);

  const db = (await createClient()) as any;
  const row = await ensureSiteRow(db, hotel, group);

  // JSONB groups merge over what is already stored, so values this form does not
  // render (e.g. brand.heroImages) survive a save.
  const patch =
    definition.target === "columns"
      ? parsed.value
      : { [group]: { ...jsonObject(row[group]), ...parsed.value } };

  const { error } = await db.from("website_sites").update(patch).eq("hotel_id", hotel.id);
  if (error) fail(group, error.message);
  done(group);
}

/** Marketing content for one EXISTING room type. */
export async function saveWebsiteRoomContentAction(formData: FormData) {
  const hotel = await requireHotel("rooms");
  const values = formValues(Object.fromEntries(formDataEntries(formData)));
  const parsed = parseWebsiteRoomContent(values);
  if (!parsed.ok) fail("rooms", `${MESSAGES[parsed.error]} (${parsed.field})`);

  const db = (await createClient()) as any;
  // The room type must belong to THIS hotel — RLS would refuse anyway, this
  // turns it into a clear message instead of a database error.
  const { data: roomType } = await db
    .from("room_types")
    .select("id")
    .eq("hotel_id", hotel.id)
    .eq("id", parsed.value.room_type_id as string)
    .maybeSingle();
  if (!roomType) fail("rooms", MESSAGES.invalid_room_type);

  const { error } = await db
    .from("website_room_content")
    .upsert({ hotel_id: hotel.id, ...parsed.value }, { onConflict: "hotel_id,room_type_id" });
  if (error) fail("rooms", error.message);
  done("rooms");
}

/** Create or update one bookable extra. */
export async function saveWebsiteExtraAction(formData: FormData) {
  const hotel = await requireHotel("extras");
  const values = formValues(Object.fromEntries(formDataEntries(formData)));
  const parsed = parseWebsiteExtra(values);
  if (!parsed.ok) fail("extras", `${MESSAGES[parsed.error]} (${parsed.field})`);
  if (!(EXTRA_PRICING_MODES as readonly string[]).includes(String(parsed.value.pricing_mode))) {
    fail("extras", "Geçersiz fiyatlandırma modu.");
  }

  const db = (await createClient()) as any;
  const id = String(formData.get("id") ?? "");
  const payload = { hotel_id: hotel.id, currency: hotel.currency ?? null, ...parsed.value };
  const { error } = id
    ? await db.from("website_extras").update(payload).eq("hotel_id", hotel.id).eq("id", id)
    : await db.from("website_extras").insert(payload);
  if (error) fail("extras", error.message);
  done("extras");
}

export async function deleteWebsiteExtraAction(formData: FormData) {
  const hotel = await requireHotel("extras");
  const id = String(formData.get("id") ?? "");
  if (!id) fail("extras", "Kayıt bulunamadı.");
  const db = (await createClient()) as any;
  const { error } = await db.from("website_extras").delete().eq("hotel_id", hotel.id).eq("id", id);
  if (error) fail("extras", error.message);
  done("extras", "Silindi.");
}

/**
 * Add a hostname for this hotel. It is stored UNVERIFIED: a domain only routes
 * (and only becomes the canonical URL) once the owner confirms DNS is live.
 */
export async function addWebsiteDomainAction(formData: FormData) {
  const hotel = await requireHotel("domains");
  const hostname = normalizeHostname(String(formData.get("hostname") ?? ""));
  if (!hostname) fail("domains", "Geçerli bir alan adı girin (örn. www.otel.com).");

  const db = (await createClient()) as any;
  const { error } = await db.from("website_domains").insert({ hotel_id: hotel.id, hostname, verified: false });
  if (error) {
    // A hostname is globally unique: it can only ever point at ONE hotel.
    fail("domains", /duplicate|unique/i.test(error.message) ? "Bu alan adı zaten kayıtlı." : error.message);
  }
  done("domains", "Alan adı eklendi. DNS yayına alındığında 'doğrulandı' olarak işaretleyin.");
}

export async function updateWebsiteDomainAction(formData: FormData) {
  const hotel = await requireHotel("domains");
  const id = String(formData.get("id") ?? "");
  if (!id) fail("domains", "Kayıt bulunamadı.");
  const verified = formData.get("verified") === "on";
  const isPrimary = formData.get("is_primary") === "on";

  const db = (await createClient()) as any;
  // Only one primary domain per hotel (the canonical URL).
  if (isPrimary) {
    await db.from("website_domains").update({ is_primary: false }).eq("hotel_id", hotel.id).neq("id", id);
  }
  const { error } = await db
    .from("website_domains")
    .update({ verified, is_primary: isPrimary && verified })
    .eq("hotel_id", hotel.id)
    .eq("id", id);
  if (error) fail("domains", error.message);
  done("domains");
}

export async function deleteWebsiteDomainAction(formData: FormData) {
  const hotel = await requireHotel("domains");
  const id = String(formData.get("id") ?? "");
  const db = (await createClient()) as any;
  const { error } = await db.from("website_domains").delete().eq("hotel_id", hotel.id).eq("id", id);
  if (error) fail("domains", error.message);
  done("domains", "Silindi.");
}

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/svg+xml"];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const COLLECTIONS = ["hero", "gallery", "room"] as const;

/** Upload one photo into this hotel's folder and register it for the website. */
export async function uploadWebsiteMediaAction(formData: FormData) {
  const hotel = await requireHotel("media");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) fail("media", "Dosya seçilmedi.");
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) fail("media", "Yalnızca JPG, PNG, WebP, AVIF veya SVG yüklenebilir.");
  if (file.size > MAX_IMAGE_BYTES) fail("media", "Dosya 10 MB sınırını aşıyor.");

  const collection = String(formData.get("collection") ?? "gallery");
  if (!(COLLECTIONS as readonly string[]).includes(collection)) fail("media", "Geçersiz koleksiyon.");
  const roomTypeId = String(formData.get("room_type_id") ?? "") || null;

  const extension = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const storagePath = `${hotel.id}/${collection}/${randomUUID()}.${extension}`;

  const db = (await createClient()) as any;
  const { error: uploadError } = await db.storage
    .from("website-media")
    .upload(storagePath, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
  if (uploadError) {
    fail(
      "media",
      /bucket/i.test(uploadError.message)
        ? "Depolama alanı bulunamadı — 20260919140000_website_media_storage.sql migration'ını uygulayın."
        : uploadError.message,
    );
  }

  const { data: publicUrl } = db.storage.from("website-media").getPublicUrl(storagePath);
  const alt = String(formData.get("alt") ?? "").trim();
  const { error } = await db.from("website_media").insert({
    hotel_id: hotel.id,
    collection,
    room_type_id: collection === "room" ? roomTypeId : null,
    url: publicUrl?.publicUrl ?? "",
    storage_path: storagePath,
    alt: alt ? { de: alt, en: alt, tr: alt } : {},
    sort_order: Number(formData.get("sort_order") ?? 0) || 0,
  });
  if (error) {
    // Never leave an orphan file behind when the row could not be written.
    await db.storage.from("website-media").remove([storagePath]);
    fail("media", error.message);
  }
  done("media", "Görsel yüklendi.");
}

export async function deleteWebsiteMediaAction(formData: FormData) {
  const hotel = await requireHotel("media");
  const id = String(formData.get("id") ?? "");
  if (!id) fail("media", "Kayıt bulunamadı.");

  const db = (await createClient()) as any;
  const { data: row } = await db
    .from("website_media")
    .select("id, storage_path")
    .eq("hotel_id", hotel.id)
    .eq("id", id)
    .maybeSingle();
  if (!row) fail("media", "Kayıt bulunamadı.");

  const { error } = await db.from("website_media").delete().eq("hotel_id", hotel.id).eq("id", id);
  if (error) fail("media", error.message);
  if (row.storage_path) await db.storage.from("website-media").remove([row.storage_path]);
  done("media", "Görsel silindi.");
}

/** FormData entries without files, as plain strings (repeated keys kept). */
function formDataEntries(formData: FormData): [string, string | string[]][] {
  const collected = new Map<string, string | string[]>();
  for (const [key, value] of formData.entries()) {
    if (typeof value !== "string") continue;
    const existing = collected.get(key);
    if (existing === undefined) collected.set(key, value);
    else if (Array.isArray(existing)) existing.push(value);
    else collected.set(key, [existing, value]);
  }
  return [...collected.entries()];
}
