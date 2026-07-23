import { z } from "zod";
import { reservationStatuses } from "@/types/domain";

const uuid = z.string().uuid("Invalid record id.");
const nullableTrimmed = z.string().trim().optional().transform((value) => value || null);

function ensureCheckoutAfterCheckin<T extends { check_in: string; check_out: string }>(data: T, ctx: z.RefinementCtx) {
  if (data.check_in && data.check_out && data.check_out <= data.check_in) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["check_out"], message: "Check-out must be after check-in." });
  }
}

const reservationFields = z.object({
  room_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  // Nullable: a reservation may be opened for a NEW guest typed by name. The
  // guest is resolved (find-or-create) atomically inside the reservation
  // transaction RPC, so the id is not required at parse time.
  primary_guest_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  status: z.enum(reservationStatuses).default("confirmed"),
  check_in: z.string().trim().min(1, "Check-in is required."),
  check_out: z.string().trim().min(1, "Check-out is required."),
  adults: z.coerce.number().int().min(1, "At least one adult is required.").default(1),
  children: z.coerce.number().int().min(0, "Children cannot be negative.").default(0),
  notes: nullableTrimmed,
  board_type_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  rate_type_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  rate_plan_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  agency_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  market_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  segment_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  source_id: z.string().uuid().optional().or(z.literal("")).transform((v) => v || null),
  reservation_type: z.enum(["overnight", "day_use"]).default("overnight"),
});

export const createReservationSchema = reservationFields.superRefine(ensureCheckoutAfterCheckin);

export const updateReservationSchema = reservationFields.omit({ status: true }).extend({ id: uuid }).superRefine(ensureCheckoutAfterCheckin);

export const reservationStatusChangeSchema = z.object({
  id: uuid,
  status: z.enum(reservationStatuses),
});

export const reservationGuestSchema = z.object({
  reservation_id: uuid,
  guest_id: uuid,
});
