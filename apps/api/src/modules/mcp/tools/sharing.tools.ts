import {
  createInvitationSchema,
  createTransferSchema,
  MEMBER_ROLES,
  sharingListQuerySchema,
  transferListQuerySchema,
  VEHICLE_ROLE_LABELS,
  type VehicleInvitation,
  type VehicleTransfer,
} from "@automate/shared";
import { NotFoundException } from "@nestjs/common";
import { z } from "zod";

import { Paginated } from "@/common/pagination/paginated";
import { VehicleInvitationsController } from "@/modules/sharing/vehicle-invitations.controller";
import { VehicleMembersController } from "@/modules/sharing/vehicle-members.controller";
import { TransfersController } from "@/modules/transfers/transfers.controller";

import { type CallRoute, defineTool, recordId, vehicleId } from "../server/mcp-tool";
import { getVehicle, vehicleName } from "./vehicle.tools";

const members = "automate.members.manage";
const ownership = "automate.ownership.transfer";
const userId = z.uuid().describe("The member's userId, from get_vehicle_members");

/** Whom it was sent to is what tells invitations apart. The link stays out: AutoMate emails it. */
const invitation = ({
  id,
  vehicleId,
  email,
  role,
  status,
  createdAt,
  expiresAt,
}: VehicleInvitation) => ({
  id,
  vehicleId,
  sentTo: email,
  role,
  status,
  createdAt,
  expiresAt,
});
const transfer = ({ otherParty, ...rest }: VehicleTransfer) => ({
  ...rest,
  offeredTo: otherParty.email,
});

const findMember = async (vehicle: string, member: string, call: CallRoute) => {
  // A vehicle has far fewer members than a page holds (MAX_VEHICLE_MEMBERS).
  const query = { page: 1, pageSize: 100 };
  const { items } = await call(
    VehicleMembersController,
    "list",
    { params: { vehicleId: vehicle }, query },
    (controller, _owner, user) => controller.list(user, vehicle, query),
  );
  const found = items.find((item) => item.userId === member);
  if (!found) throw new NotFoundException("They aren't a member of this vehicle");
  return found;
};

export const sharingTools = [
  defineTool({
    name: "list_vehicle_invitations",
    title: "Open invitations",
    description: "Invitations to a vehicle that are waiting for an answer, expired ones included.",
    scope: members,
    kind: "read",
    input: sharingListQuerySchema.extend({ vehicleId }),
    run: async ({ vehicleId: vehicle, ...query }, call) => {
      const { items, meta } = await call(
        VehicleMembersController,
        "listInvitations",
        { params: { vehicleId: vehicle }, query },
        (controller, _owner, user) => controller.listInvitations(user, vehicle, query),
      );
      return new Paginated(items.map(invitation), meta);
    },
  }),
  defineTool({
    name: "invite_vehicle_member",
    title: "Invite someone to a vehicle",
    description:
      "Email someone an invitation to a vehicle with a role below your own, after the person confirms. Nothing is shared until they accept it in AutoMate.",
    scope: members,
    kind: "create",
    input: z.object({ vehicleId, invitation: createInvitationSchema.strict() }),
    confirm: async ({ vehicleId: vehicle, invitation: { email, role } }, call) =>
      `Invite ${email} to ${vehicleName(await getVehicle(vehicle, call))} as ${VEHICLE_ROLE_LABELS[role]}? They get an email, and access once they accept.`,
    run: async ({ vehicleId: vehicle, invitation: body }, call) =>
      invitation(
        await call(
          VehicleMembersController,
          "invite",
          { params: { vehicleId: vehicle }, body },
          (controller, _owner, user) => controller.invite(user, vehicle, body),
        ),
      ),
  }),
  defineTool({
    name: "cancel_vehicle_invitation",
    title: "Withdraw an invitation",
    description: "Withdraw an invitation nobody has answered yet. Its link stops working.",
    scope: members,
    kind: "update",
    input: z.object({ id: recordId("invitation") }),
    run: async ({ id }, call) =>
      invitation(
        await call(
          VehicleInvitationsController,
          "revoke",
          { params: { id } },
          (controller, _owner, user) => controller.revoke(user, id),
        ),
      ),
  }),
  defineTool({
    name: "update_vehicle_member_role",
    title: "Change a member's role",
    description:
      "Change what a member may do on a vehicle, after the person confirms. Only people and roles below your own.",
    scope: members,
    kind: "update",
    input: z.object({ vehicleId, userId, role: z.enum(MEMBER_ROLES) }),
    confirm: async ({ vehicleId: vehicle, userId: member, role }, call) => {
      const [car, who] = await Promise.all([
        getVehicle(vehicle, call),
        findMember(vehicle, member, call),
      ]);
      return `Make ${who.name} (${who.email}) ${VEHICLE_ROLE_LABELS[role]} of ${vehicleName(car)}, instead of ${VEHICLE_ROLE_LABELS[who.role]}?`;
    },
    run: ({ vehicleId: vehicle, userId: member, role }, call) =>
      call(
        VehicleMembersController,
        "setRole",
        { params: { vehicleId: vehicle, userId: member }, body: { role } },
        (controller, _owner, user) => controller.setRole(user, vehicle, member, { role }),
      ),
  }),
  defineTool({
    name: "remove_vehicle_member",
    title: "Remove a member",
    description:
      "End a member's access to a vehicle, after the person confirms. With their own userId, the person leaves the vehicle. The records they added stay.",
    scope: members,
    kind: "delete",
    input: z.object({ vehicleId, userId }),
    confirm: async ({ vehicleId: vehicle, userId: member }, call) => {
      const [car, who] = await Promise.all([
        getVehicle(vehicle, call),
        findMember(vehicle, member, call),
      ]);
      return who.you
        ? `Leave ${vehicleName(car)}? You lose access until someone invites you again.`
        : `Remove ${who.name} (${who.email}) from ${vehicleName(car)}? They lose access at once.`;
    },
    run: ({ vehicleId: vehicle, userId: member }, call) =>
      call(
        VehicleMembersController,
        "remove",
        { params: { vehicleId: vehicle, userId: member } },
        (controller, _owner, user) => controller.remove(user, vehicle, member),
      ),
  }),
  defineTool({
    name: "list_ownership_transfers",
    title: "Ownership transfers",
    description:
      "Offers this person made to give a vehicle to another account, newest first, with their status.",
    scope: ownership,
    kind: "read",
    input: transferListQuerySchema.omit({ direction: true }),
    run: async (args, call) => {
      const query = { ...args, direction: "outgoing" as const };
      const { items, meta } = await call(
        TransfersController,
        "list",
        { query },
        (controller, _owner, user) => controller.list(user, query),
      );
      return new Paginated(items.map(transfer), meta);
    },
  }),
  defineTool({
    name: "offer_ownership_transfer",
    title: "Offer a vehicle to a new owner",
    description:
      "Offer a vehicle, with all its records, to another AutoMate account, after the person confirms. Only its owner can. The answer has a one-time code that is never shown again: give it to the person, who passes it to the new owner. Nothing moves until the new owner accepts in AutoMate with that code. This isn't the registration (RC) transfer.",
    scope: ownership,
    kind: "create",
    input: z.object({ transfer: createTransferSchema.strict() }),
    confirm: async ({ transfer: { vehicleId: vehicle, email, keepAccessAs, keepMembers } }, call) =>
      `Offer ${vehicleName(await getVehicle(vehicle, call, "owner"))}, with all its records and files, to ${email}? Once they accept, it's theirs and you ${
        keepAccessAs ? `stay on as ${VEHICLE_ROLE_LABELS[keepAccessAs]}` : "lose access"
      }. Other members ${keepMembers ? "keep" : "lose"} access.`,
    run: async ({ transfer: body }, call) =>
      transfer(
        await call(TransfersController, "create", { body }, (controller, _owner, user) =>
          controller.create(user, body),
        ),
      ),
  }),
  defineTool({
    name: "cancel_ownership_transfer",
    title: "Withdraw a transfer",
    description: "Withdraw an offer that hasn't been accepted. The vehicle stays with its owner.",
    scope: ownership,
    kind: "update",
    input: z.object({ id: recordId("transfer") }),
    run: async ({ id }, call) =>
      transfer(
        await call(TransfersController, "cancel", { params: { id } }, (controller, _owner, user) =>
          controller.cancel(user, id),
        ),
      ),
  }),
];
