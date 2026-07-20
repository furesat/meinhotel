/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Persistence for Reservations view profiles. Every configuration passes
// through validateViewProfileConfig (column/filter/favorite whitelists) BEFORE
// it is written, the hotel is derived from the session (never the browser) and
// RLS on user_view_profiles enforces ownership + tenant isolation underneath.

import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { checkHotelPermission } from "@/lib/auth/require-permission";
import { appErrorMessage } from "@/lib/app-errors";
import {
  CURRENT_LAYOUT_NAME,
  isReservedProfileName,
  RESERVATION_VIEW_MODULE_KEY,
  validateViewProfileConfig,
  VIEW_PROFILE_CONFIG_VERSION,
  type ReservationViewProfileConfig,
} from "@/lib/front-office/view-profiles";

export type StoredViewProfile = {
  id: string;
  name: string;
  scope: "personal" | "hotel";
  isDefault: boolean;
  config: ReservationViewProfileConfig;
};

type Session = { hotelId: string; userId: string; supabase: any };

async function session(): Promise<Session | { error: string }> {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  if (!hotel) return { error: "Önce bir otel oluşturun." };
  return { hotelId: hotel.id, userId: user.id, supabase: await createClient() };
}

function table(supabase: any) {
  // New table — generated types are stale by convention (CLAUDE.md).
  return supabase.from("user_view_profiles" as never) as any;
}

const FAIL = { ok: false as const, error: "Görünüm profilleri kaydedilemedi. Tekrar deneyin." };

/** All profiles visible to the current member for the Reservations module:
 *  own personal profiles + hotel-shared ones (RLS enforces both). */
export async function listViewProfiles(): Promise<
  { ok: true; profiles: StoredViewProfile[] } | { ok: false; error: string }
> {
  try {
    const s = await session();
    if ("error" in s) return { ok: false, error: s.error };
    const { data, error } = await table(s.supabase)
      .select("id, name, scope, user_id, configuration, is_default")
      .eq("hotel_id", s.hotelId)
      .eq("module_key", RESERVATION_VIEW_MODULE_KEY)
      .order("name");
    if (error) {
      // Migration not applied yet → degrade to "no stored profiles".
      if (/user_view_profiles/.test(error.message ?? "") || error.code === "42P01")
        return { ok: true, profiles: [] };
      console.error("pms:view-profiles-list-failed", { code: error.code });
      return FAIL;
    }
    const profiles: StoredViewProfile[] = [];
    for (const row of data ?? []) {
      const validated = validateViewProfileConfig(row.configuration);
      if (!validated.ok) continue; // malformed stored config: skip, never crash the grid
      profiles.push({
        id: row.id,
        name: row.name,
        scope: row.scope,
        isDefault: Boolean(row.is_default),
        config: validated.config,
      });
    }
    return { ok: true, profiles };
  } catch (error) {
    console.error("pms:view-profiles-list-crashed", error);
    return FAIL;
  }
}

export type SaveViewProfileInput = {
  /** Existing profile id to overwrite; omit to create. */
  id?: string;
  name: string;
  scope: "personal" | "hotel";
  isDefault?: boolean;
  config: unknown;
};

export async function saveViewProfile(
  input: SaveViewProfileInput,
): Promise<{ ok: true; profile: StoredViewProfile } | { ok: false; error: string }> {
  try {
    const s = await session();
    if ("error" in s) return { ok: false, error: s.error };
    const name = (input.name ?? "").trim();
    if (!name || name.length > 60) return { ok: false, error: "Profil adı 1–60 karakter olmalı." };
    if (isReservedProfileName(name)) return { ok: false, error: "Bu profil adı ayrılmış." };
    const validated = validateViewProfileConfig(input.config);
    if (!validated.ok) return { ok: false, error: validated.error };
    const scope = input.scope === "hotel" ? "hotel" : "personal";

    // Hotel-shared profiles are administration: only owner/manager may write
    // them. RLS enforces the same rule underneath; this fails fast with a clear
    // message before any write.
    if (scope === "hotel" && !(await checkHotelPermission(s.hotelId, "view_profile.hotel_manage"))) {
      return { ok: false, error: appErrorMessage("role_not_allowed") };
    }

    // A new personal default replaces the previous one (partial unique index).
    // Remember it so a failing write can RESTORE it — the user is never left
    // with no default because the second step failed.
    let previousDefaultId: string | null = null;
    if (input.isDefault && scope === "personal") {
      const { data: prevRow } = await table(s.supabase)
        .select("id")
        .eq("hotel_id", s.hotelId)
        .eq("user_id", s.userId)
        .eq("module_key", RESERVATION_VIEW_MODULE_KEY)
        .eq("is_default", true)
        .maybeSingle();
      previousDefaultId = prevRow?.id ?? null;
      if (previousDefaultId && previousDefaultId !== input.id) {
        await table(s.supabase).update({ is_default: false }).eq("id", previousDefaultId);
      }
    }

    const payload = {
      hotel_id: s.hotelId,
      user_id: scope === "personal" ? s.userId : null,
      module_key: RESERVATION_VIEW_MODULE_KEY,
      name,
      scope,
      configuration: validated.config,
      config_version: VIEW_PROFILE_CONFIG_VERSION,
      is_default: Boolean(input.isDefault) && scope === "personal",
    };
    const query = input.id
      ? table(s.supabase).update(payload).eq("id", input.id).eq("hotel_id", s.hotelId)
      : table(s.supabase).insert(payload);
    const { data, error } = await query.select("id, name, scope, configuration, is_default").single();
    if (error) {
      // Compensating rollback: the cleared previous default is reinstated.
      if (previousDefaultId && previousDefaultId !== input.id) {
        await table(s.supabase).update({ is_default: true }).eq("id", previousDefaultId);
      }
      if (error.code === "23505") return { ok: false, error: "Bu adla bir profil zaten var." };
      console.error("pms:view-profile-save-failed", { code: error.code });
      return FAIL;
    }
    return {
      ok: true,
      profile: {
        id: data.id,
        name: data.name,
        scope: data.scope,
        isDefault: Boolean(data.is_default),
        config: validated.config,
      },
    };
  } catch (error) {
    console.error("pms:view-profile-save-crashed", error);
    return FAIL;
  }
}

export async function renameViewProfile(
  id: string,
  name: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const s = await session();
    if ("error" in s) return { ok: false, error: s.error };
    const trimmed = (name ?? "").trim();
    if (!trimmed || trimmed.length > 60) return { ok: false, error: "Profil adı 1–60 karakter olmalı." };
    if (isReservedProfileName(trimmed)) return { ok: false, error: "Bu profil adı ayrılmış." };
    const { error } = await table(s.supabase)
      .update({ name: trimmed })
      .eq("id", id)
      .eq("hotel_id", s.hotelId);
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Bu adla bir profil zaten var." };
      return FAIL;
    }
    return { ok: true };
  } catch {
    return FAIL;
  }
}

export async function deleteViewProfile(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const s = await session();
    if ("error" in s) return { ok: false, error: s.error };
    const { error } = await table(s.supabase).delete().eq("id", id).eq("hotel_id", s.hotelId);
    if (error) return FAIL;
    return { ok: true };
  } catch {
    return FAIL;
  }
}

export async function setDefaultViewProfile(
  id: string,
  isDefault: boolean,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const s = await session();
    if ("error" in s) return { ok: false, error: s.error };
    let previousDefaultId: string | null = null;
    if (isDefault) {
      const { data: prevRow } = await table(s.supabase)
        .select("id")
        .eq("hotel_id", s.hotelId)
        .eq("user_id", s.userId)
        .eq("module_key", RESERVATION_VIEW_MODULE_KEY)
        .eq("is_default", true)
        .neq("id", id)
        .maybeSingle();
      previousDefaultId = prevRow?.id ?? null;
      if (previousDefaultId) {
        await table(s.supabase).update({ is_default: false }).eq("id", previousDefaultId);
      }
    }
    const { error } = await table(s.supabase)
      .update({ is_default: isDefault })
      .eq("id", id)
      .eq("hotel_id", s.hotelId)
      .eq("scope", "personal");
    if (error) {
      // Compensating rollback so the user never ends up with NO default.
      if (previousDefaultId) {
        await table(s.supabase).update({ is_default: true }).eq("id", previousDefaultId);
      }
      return FAIL;
    }
    return { ok: true };
  } catch {
    return FAIL;
  }
}

/** Debounced autosave of the user's CURRENT (unnamed) layout so ordinary
 *  changes survive a refresh without an explicit save. */
export async function saveCurrentLayout(config: unknown): Promise<{ ok: boolean }> {
  try {
    const s = await session();
    if ("error" in s) return { ok: false };
    const validated = validateViewProfileConfig(config);
    if (!validated.ok) return { ok: false };
    const base = table(s.supabase);
    const { data } = await base
      .select("id")
      .eq("hotel_id", s.hotelId)
      .eq("user_id", s.userId)
      .eq("module_key", RESERVATION_VIEW_MODULE_KEY)
      .eq("name", CURRENT_LAYOUT_NAME)
      .maybeSingle();
    const payload = {
      hotel_id: s.hotelId,
      user_id: s.userId,
      module_key: RESERVATION_VIEW_MODULE_KEY,
      name: CURRENT_LAYOUT_NAME,
      scope: "personal",
      configuration: validated.config,
      config_version: VIEW_PROFILE_CONFIG_VERSION,
      is_default: false,
    };
    const { error } = data?.id
      ? await table(s.supabase).update(payload).eq("id", data.id)
      : await table(s.supabase).insert(payload);
    return { ok: !error };
  } catch {
    return { ok: false };
  }
}

/** The layout to open with: last autosaved current layout, else the personal
 *  default profile, else null (caller falls back to the system default). */
export async function loadInitialLayout(): Promise<{
  ok: boolean;
  current: ReservationViewProfileConfig | null;
  defaultProfileId: string | null;
}> {
  try {
    const s = await session();
    if ("error" in s) return { ok: false, current: null, defaultProfileId: null };
    const { data, error } = await table(s.supabase)
      .select("id, name, configuration, is_default")
      .eq("hotel_id", s.hotelId)
      .eq("user_id", s.userId)
      .eq("module_key", RESERVATION_VIEW_MODULE_KEY);
    if (error) return { ok: true, current: null, defaultProfileId: null };
    let current: ReservationViewProfileConfig | null = null;
    let defaultProfileId: string | null = null;
    for (const row of data ?? []) {
      if (row.name === CURRENT_LAYOUT_NAME) {
        const validated = validateViewProfileConfig(row.configuration);
        if (validated.ok) current = validated.config;
      } else if (row.is_default) {
        defaultProfileId = row.id;
      }
    }
    return { ok: true, current, defaultProfileId };
  } catch {
    return { ok: false, current: null, defaultProfileId: null };
  }
}
