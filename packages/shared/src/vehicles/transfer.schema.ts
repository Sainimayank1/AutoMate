import { z } from "zod";

import { paginationQuerySchema } from "../api/pagination.js";
import { emailSchema } from "../auth/auth.schema.js";
import { MEMBER_ROLES, type MemberRole } from "./sharing.schema.js";

/** A transfer waits this long for the recipient. */
export const TRANSFER_EXPIRY_DAYS = 7;

/** `POST /vehicle-transfers`: offer a vehicle, with all its records, to another account. */
export const createTransferSchema = z.object({
  vehicleId: z.uuid("Choose a vehicle"),
  email: emailSchema,
  /** The role you keep once it's theirs; left out or null: you lose access. */
  keepAccessAs: z.enum(MEMBER_ROLES).nullish(),
  /** Whether the people it's shared with keep their access. */
  keepMembers: z.boolean().default(false),
});
export type CreateTransferInput = z.input<typeof createTransferSchema>;
export type CreateTransferValues = z.output<typeof createTransferSchema>;

/**
 * The one-time code the sender gives the buyer (by phone or chat): emails aren't verified, so
 * holding the offered email alone must not be enough to take a vehicle. No 0/O, 1/I/L to misread.
 */
export const TRANSFER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const TRANSFER_CODE_LENGTH = 8;

/** A typed code: any case, spaces and dashes ignored. */
export const transferCodeSchema = z
  .string()
  .max(40)
  .transform((value) => value.replace(/[\s-]/g, "").toUpperCase())
  .pipe(
    z
      .string()
      .regex(
        new RegExp(`^[${TRANSFER_CODE_ALPHABET}]{${TRANSFER_CODE_LENGTH}}$`),
        "Enter the 8-character code from the sender",
      ),
  );

/** `POST /vehicle-transfers/:id/accept|decline`. */
export const transferDecisionSchema = z.object({ code: transferCodeSchema });
export type TransferDecisionValues = z.output<typeof transferDecisionSchema>;

/** "K7MXQ4PA" shown as "K7MX-Q4PA". */
export const formatTransferCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export const TRANSFER_DIRECTIONS = ["incoming", "outgoing"] as const;
export type TransferDirection = (typeof TRANSFER_DIRECTIONS)[number];

export const transferListQuerySchema = paginationQuerySchema.extend({
  direction: z.enum(TRANSFER_DIRECTIONS).default("incoming"),
  /** One vehicle's transfers. */
  vehicleId: z.uuid().optional(),
});
export type TransferListQuery = z.output<typeof transferListQuerySchema>;

export type TransferStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "EXPIRED";

export interface VehicleTransfer {
  id: string;
  direction: TransferDirection;
  vehicleName: string;
  registrationNumber: string;
  /** The sender (incoming) or the recipient (outgoing). */
  otherParty: { name: string | null; email: string };
  /** PENDING past its expiry reads EXPIRED. */
  status: TransferStatus;
  expiresAt: string;
  decidedAt: string | null;
  createdAt: string;
  /** The role the sender keeps; null: none. */
  keepAccessAs: MemberRole | null;
  /** How many other people keep their access (0 when the sender removes them). */
  membersKept: number;
  /** The recipient's vehicle, once accepted (incoming only). */
  vehicleId: string | null;
  /** The acceptance code: only in the response that creates the offer, never shown again. */
  code: string | null;
}
