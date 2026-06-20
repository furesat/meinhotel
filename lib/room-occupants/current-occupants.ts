import { formatGuestName } from "@/components/front-office-utils";
import type { GuestCardStatus, StayGuestRole, StayGuestStatus } from "@/types/domain";

export type OccupantGuest = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  date_of_birth?: string | null;
  nationality?: string | null;
  document_type?: string | null;
  document_number?: string | null;
  address_line?: string | null;
  city?: string | null;
  zip?: string | null;
  country?: string | null;
};

export type OccupantGuestCard = {
  id: string;
  completion_status: GuestCardStatus;
  police_status: string;
  missing_required_fields: unknown;
} | null;

export type RoomOccupant = {
  id: string;
  guest_id: string;
  role: StayGuestRole;
  occupant_status: StayGuestStatus;
  age_at_checkin: number | null;
  arrival_date: string;
  departure_date: string;
  folio_window: string;
  is_payer: boolean;
  guests: OccupantGuest | null;
  guest_cards?: OccupantGuestCard[] | null;
};

export type CurrentRoomStay = {
  id: string;
  reservation_id: string;
  room_id: string;
  check_in: string;
  check_out: string;
  status: string;
  reservations: { id: string; status: string; primary_guest_id: string } | null;
  stay_guests: RoomOccupant[];
};

export function occupantDisplayName(occupant: Pick<RoomOccupant, "guests">) {
  return formatGuestName(occupant.guests);
}

export function activeOccupants(occupants: RoomOccupant[]) {
  return occupants.filter((occupant) => occupant.occupant_status !== "REMOVED");
}

export function guestCardFor(occupant: RoomOccupant) {
  return occupant.guest_cards?.[0] ?? null;
}

export function guestCardSummary(occupants: RoomOccupant[]) {
  const active = activeOccupants(occupants);
  const completed = active.filter((occupant) => ["COMPLETED", "VERIFIED"].includes(guestCardFor(occupant)?.completion_status ?? "")).length;
  const primary = active.find((occupant) => occupant.role === "PRIMARY");
  return { total: active.length, completed, primaryCompleted: primary ? ["COMPLETED", "VERIFIED"].includes(guestCardFor(primary)?.completion_status ?? "") : false };
}
