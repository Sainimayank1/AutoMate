import { ACTIVITY_ACTIONS, ACTIVITY_AREAS, MEMBER_ROLES, VehicleRole } from "@automate/shared";
import type { ApiResponseSchemaHost } from "@nestjs/swagger";

type Schema = ApiResponseSchemaHost["schema"];
const uuid = { type: "string", format: "uuid" } as const;
const at = { type: "string", format: "date-time" } as const;
const text = { type: "string" } as const;
const ROLES = Object.values(VehicleRole);

/** OpenAPI shapes of the sharing contracts (@automate/shared sharing.schema.ts). */
export const MEMBER_SCHEMA: Schema = {
  type: "object",
  properties: {
    userId: uuid,
    name: { ...text, example: "Priya Nair" },
    email: { type: "string", format: "email" },
    avatarUrl: { ...text, nullable: true },
    role: { type: "string", enum: ROLES },
    joinedAt: at,
    you: { type: "boolean" },
  },
};

export const INVITATION_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: uuid,
    vehicleId: uuid,
    vehicleName: { ...text, example: "Maruti Suzuki Victoris LXI" },
    registrationNumber: { ...text, example: "HR26EV4821" },
    email: { type: "string", format: "email" },
    role: { type: "string", enum: [...MEMBER_ROLES] },
    invitedBy: text,
    status: { type: "string", enum: ["PENDING", "ACCEPTED", "REJECTED", "REVOKED", "EXPIRED"] },
    createdAt: at,
    expiresAt: at,
    link: {
      ...text,
      nullable: true,
      description: "The invitation link, only in the answer that creates or resends it",
    },
  },
};

export const CONTRIBUTOR_SCHEMA: Schema = {
  type: "object",
  properties: { userId: uuid, name: text },
};

export const ACTIVITY_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: uuid,
    action: { type: "string", enum: [...ACTIVITY_ACTIONS] },
    area: { type: "string", enum: [...ACTIVITY_AREAS] },
    actor: { type: "object", nullable: true, properties: { userId: uuid, name: text } },
    subject: { ...text, nullable: true },
    amount: { ...text, nullable: true, example: "3129.60" },
    role: { type: "string", enum: ROLES, nullable: true },
    createdAt: at,
  },
};
