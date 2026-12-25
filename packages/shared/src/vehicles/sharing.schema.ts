import { z } from "zod";

import { paginationQuerySchema } from "../api/pagination.js";
import { emailSchema } from "../auth/auth.schema.js";

/**
 * Vehicle sharing (docs/architecture/vehicle-sharing.md): who may do what on a vehicle. The API
 * enforces this table; the web only uses it to hide what would be refused.
 */
export const VehicleRole = {
  OWNER: "OWNER",
  CO_OWNER: "CO_OWNER",
  ADMIN: "ADMIN",
  DRIVER: "DRIVER",
  VIEWER: "VIEWER",
} as const;
export type VehicleRole = (typeof VehicleRole)[keyof typeof VehicleRole];

/** Roles a member can be given. The owner is the vehicle's own account, changed only by a transfer. */
export const MEMBER_ROLES = ["CO_OWNER", "ADMIN", "DRIVER", "VIEWER"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const VEHICLE_ROLE_LABELS: Record<VehicleRole, string> = {
  OWNER: "Owner",
  CO_OWNER: "Co-owner",
  ADMIN: "Admin",
  DRIVER: "Driver",
  VIEWER: "Viewer",
};

export const VEHICLE_ROLE_HINTS: Record<MemberRole, string> = {
  CO_OWNER: "Everything except deleting the vehicle or transferring its ownership",
  ADMIN: "Manages every record, plus drivers and viewers",
  DRIVER: "Adds records and edits their own. Sees documents, not loans or budgets",
  VIEWER: "Sees the history. Can't add or change anything, or open documents",
};

/** Records that come with create, update and delete permissions. */
const RECORDS = ["fuel", "expense", "maintenance", "trips", "diagnostics"] as const;
type RecordArea = (typeof RECORDS)[number];

export type VehiclePermission =
  | "vehicle.read"
  | "vehicle.update"
  | "vehicle.delete"
  | "vehicle.transfer"
  | "vehicle.members.read"
  | "vehicle.members.invite"
  | "vehicle.members.remove"
  | "vehicle.members.manage_roles"
  | `${RecordArea}.${"read" | "create" | "update" | "delete"}`
  | "documents.read"
  | "documents.manage"
  /** Loans, budgets, recurring payments, the ownership cost and the purchase price. */
  | "finance.read"
  | "finance.manage"
  | "assistant.use";

/** `own`: only on records the member created. */
export type VehicleGrant = "any" | "own";
type Grants = Partial<Record<VehiclePermission, VehicleGrant>>;

const grant = (permissions: VehiclePermission[], how: VehicleGrant = "any"): Grants =>
  Object.fromEntries(permissions.map((permission) => [permission, how]));
const records = (action: "read" | "create" | "update" | "delete") =>
  RECORDS.map((area) => `${area}.${action}` as const);

const viewer: Grants = grant(["vehicle.read", "vehicle.members.read", ...records("read")]);
const driver: Grants = {
  ...viewer,
  ...grant(["documents.read", "assistant.use", ...records("create")]),
  ...grant([...records("update"), ...records("delete")], "own"),
};
const admin: Grants = {
  ...driver,
  ...grant([
    ...records("update"),
    ...records("delete"),
    "documents.manage",
    "finance.read",
    "finance.manage",
    "vehicle.members.invite",
    "vehicle.members.remove",
    "vehicle.members.manage_roles",
  ]),
};
const coOwner: Grants = { ...admin, ...grant(["vehicle.update"]) };

export const VEHICLE_ROLE_GRANTS: Record<VehicleRole, Grants> = {
  VIEWER: viewer,
  DRIVER: driver,
  ADMIN: admin,
  CO_OWNER: coOwner,
  OWNER: { ...coOwner, ...grant(["vehicle.delete", "vehicle.transfer"]) },
};

/** Whether the role may do it; an `own` grant needs `isAuthor` (the record is the user's own). */
export function canOnVehicle(
  role: VehicleRole,
  permission: VehiclePermission,
  isAuthor = false,
): boolean {
  const how = VEHICLE_ROLE_GRANTS[role][permission];
  return how === "any" || (how === "own" && isAuthor);
}

/** The roles someone may give out, change or remove: always below their own, so nobody can promote. */
export function manageableRoles(role: VehicleRole): readonly MemberRole[] {
  if (!canOnVehicle(role, "vehicle.members.manage_roles")) return [];
  if (role === VehicleRole.OWNER) return MEMBER_ROLES;
  return MEMBER_ROLES.slice(MEMBER_ROLES.indexOf(role as MemberRole) + 1);
}

/** What the signed-in user is to a vehicle. Missing on copies kept offline before sharing: owner. */
export interface VehicleAccess {
  role: VehicleRole;
  /** The owner's name on a vehicle shared with you; null on your own. */
  ownerName: string | null;
  /** People it's shared with, the owner left out; 0 when it isn't shared. */
  memberCount: number;
}

/** Who made a record and who last changed it (user ids; names from `/vehicles/:id/contributors`). */
export interface Authored {
  /** Missing on copies kept offline before sharing. */
  createdById?: string | null;
  updatedById?: string | null;
}

export const INVITATION_EXPIRY_DAYS = 7;
/** Members and open invitations together, per vehicle. */
export const MAX_VEHICLE_MEMBERS = 20;

/** `POST /vehicles/:vehicleId/invitations` */
export const createInvitationSchema = z.object({
  email: emailSchema,
  role: z.enum(MEMBER_ROLES, "Choose a role"),
});
export type CreateInvitationInput = z.input<typeof createInvitationSchema>;
export type CreateInvitationValues = z.output<typeof createInvitationSchema>;

/** `PATCH /vehicles/:vehicleId/members/:userId` */
export const updateMemberSchema = z.object({ role: z.enum(MEMBER_ROLES, "Choose a role") });
export type UpdateMemberValues = z.output<typeof updateMemberSchema>;

/** `POST /vehicle-invitations/lookup`: the secret from an invitation link (a body, never a URL). */
export const invitationTokenSchema = z.object({
  token: z.string().regex(/^[\w-]{43}$/, "This invitation link isn't valid"),
});
export type InvitationTokenValues = z.output<typeof invitationTokenSchema>;

export const sharingListQuerySchema = paginationQuerySchema;
export type SharingListQuery = z.output<typeof sharingListQuerySchema>;

export interface VehicleMember {
  userId: string;
  name: string;
  email: string;
  /** A short-lived link; null without a photo. */
  avatarUrl: string | null;
  role: VehicleRole;
  /** The owner: when the vehicle was added. */
  joinedAt: string;
  /** This is the signed-in user. */
  you: boolean;
}

export type InvitationStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "REVOKED" | "EXPIRED";

export interface VehicleInvitation {
  id: string;
  vehicleId: string;
  vehicleName: string;
  registrationNumber: string;
  email: string;
  role: MemberRole;
  invitedBy: string;
  /** PENDING past its expiry reads EXPIRED. */
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
  /** The link to pass on: only in the answer that creates or resends it, never shown again. */
  link: string | null;
}

/** A name for a record's `createdById`; someone whose account is gone isn't listed. */
export interface VehicleContributor {
  userId: string;
  name: string;
}

export const ACTIVITY_ACTIONS = [
  "created",
  "updated",
  "deleted",
  "member.invited",
  "member.joined",
  "member.declined",
  "member.revoked",
  "member.role_changed",
  "member.removed",
  "member.left",
  "transfer.offered",
  "transfer.declined",
  "transfer.cancelled",
  "transfer.completed",
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/** The part of the app a change was in; the reader needs that area's read permission. */
export const ACTIVITY_AREAS = [
  "vehicle",
  "sharing",
  "fuel",
  "expense",
  "finance",
  "maintenance",
  "trips",
  "documents",
  "diagnostics",
] as const;
export type ActivityArea = (typeof ACTIVITY_AREAS)[number];

/** `GET /vehicles/:vehicleId/activity`, newest first. */
export interface VehicleActivity {
  id: string;
  action: ActivityAction;
  area: ActivityArea;
  /** Null when their account is gone. */
  actor: { userId: string; name: string } | null;
  /** The record ("Indian Oil", "Front brake pads") or the person it was about. */
  subject: string | null;
  /** Decimal string in the account's currency; null when it isn't about money. */
  amount: string | null;
  /** The role given, on membership changes. */
  role: VehicleRole | null;
  createdAt: string;
}
