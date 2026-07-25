"use client";

// The default GuestPicker adapters — thin wrappers over the real reception guest
// server actions. Kept OUT of guest-picker.tsx so the picker itself imports no
// server action at runtime and stays mountable in a DOM harness with mocks.

import {
  createReceptionGuest,
  getReceptionGuest,
  searchReceptionGuests,
  updateReceptionGuest,
} from "@/server/actions/guest-lookup";
import type { GuestPickerAdapters } from "@/components/front-office/guest-picker";

export const defaultGuestPickerAdapters: GuestPickerAdapters = {
  search: searchReceptionGuests,
  create: createReceptionGuest,
  update: updateReceptionGuest,
  load: getReceptionGuest,
};
