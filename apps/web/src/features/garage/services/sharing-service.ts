import type {
  CreateInvitationValues,
  MemberRole,
  VehicleActivity,
  VehicleContributor,
  VehicleInvitation,
  VehicleMember,
} from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";

const of = (vehicleId: string) => `/vehicles/${vehicleId}`;
const INVITATIONS = "/vehicle-invitations";

/** Sharing a vehicle: its people, invitations and history. Needs the connection: never queued. */
export const sharingService = {
  /** At most 20 members and open invitations a vehicle (all pages). */
  members: (vehicleId: string) =>
    requestAllPages<VehicleMember>({ url: `${of(vehicleId)}/members` }),
  invitations: (vehicleId: string) =>
    requestAllPages<VehicleInvitation>({ url: `${of(vehicleId)}/invitations` }),
  contributors: (vehicleId: string) =>
    requestAllPages<VehicleContributor>({ url: `${of(vehicleId)}/contributors` }),
  activity: (vehicleId: string, page: number) =>
    requestPage<VehicleActivity>({
      url: `${of(vehicleId)}/activity`,
      params: { page, pageSize: 20 },
    }),
  invite: (vehicleId: string, values: CreateInvitationValues) =>
    request<VehicleInvitation>({
      method: "POST",
      url: `${of(vehicleId)}/invitations`,
      data: values,
    }),
  setRole: (vehicleId: string, userId: string, role: MemberRole) =>
    request<void>({
      method: "PATCH",
      url: `${of(vehicleId)}/members/${userId}`,
      data: { role },
    }),
  /** With your own id: leave. */
  remove: (vehicleId: string, userId: string) =>
    request<void>({ method: "DELETE", url: `${of(vehicleId)}/members/${userId}` }),
  mine: () => requestAllPages<VehicleInvitation>({ url: INVITATIONS }),
  /** The link's secret goes in the body, never in a URL. */
  lookup: (token: string) =>
    request<VehicleInvitation>({ method: "POST", url: `${INVITATIONS}/lookup`, data: { token } }),
  act: (id: string, action: "accept" | "reject" | "revoke" | "resend") =>
    request<VehicleInvitation>({ method: "POST", url: `${INVITATIONS}/${id}/${action}` }),
};
