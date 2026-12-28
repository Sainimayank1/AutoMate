import {
  createVehicleSchema,
  sharingListQuerySchema,
  updateVehicleSchema,
  type Vehicle,
  vehicleListQuerySchema,
} from "@automate/shared";
import { ForbiddenException } from "@nestjs/common";
import { z } from "zod";

import { VehicleMembersController } from "@/modules/sharing/vehicle-members.controller";
import { VehiclesController } from "@/modules/vehicles/vehicles.controller";

import {
  asDate,
  type CallRoute,
  createId,
  defineTool,
  expectedUpdatedAt,
  vehicleId,
} from "../server/mcp-tool";

const scope = "automate.vehicles.read";
const manage = "automate.vehicles.manage";

/** With "owner", refuses a member before a person is asked about something only the owner can do. */
export const getVehicle = async (id: string, call: CallRoute, only?: "owner") => {
  const vehicle = await call(VehiclesController, "get", { params: { id } }, (vehicles, owner) =>
    vehicles.get(owner, id),
  );
  if (only && vehicle.access?.role !== "OWNER") {
    throw new ForbiddenException("Only the vehicle's owner can do this.");
  }
  return vehicle;
};
export const vehicleName = ({ make, model, registrationNumber }: Vehicle) =>
  `${make} ${model} (${registrationNumber})`;

export const vehicleTools = [
  defineTool({
    name: "list_vehicles",
    title: "List vehicles",
    description:
      "The vehicles this person owns or shares, with their role on each. Start here: the other tools need a vehicle's id.",
    scope,
    kind: "read",
    input: vehicleListQuerySchema.extend({
      archived: z.boolean().default(false).describe("The archived vehicles instead"),
    }),
    run: (query, call) =>
      call(VehiclesController, "list", { query }, (vehicles, _owner, user) =>
        vehicles.list(user, query),
      ),
  }),
  defineTool({
    name: "get_vehicle_details",
    title: "Vehicle details",
    description:
      "One vehicle's specifications: make, model, registration, fuel, engine, odometer and purchase details.",
    scope,
    kind: "read",
    input: z.object({ vehicleId }),
    run: ({ vehicleId: id }, call) => getVehicle(id, call),
  }),
  defineTool({
    name: "update_vehicle",
    title: "Change vehicle details",
    description: "Change a vehicle's details. Send only the fields that change; null clears one.",
    scope: "automate.vehicles.update",
    kind: "update",
    input: z.object({ vehicleId, changes: updateVehicleSchema.strict(), expectedUpdatedAt }),
    run: ({ vehicleId: id, changes, expectedUpdatedAt: seen }, call) =>
      call(VehiclesController, "update", { params: { id }, body: changes }, (vehicles, owner) =>
        vehicles.update(owner, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "create_vehicle",
    title: "Add a vehicle",
    description:
      "Add a vehicle to this person's garage; they own it. Set vehicle.id to a new UUID and send the same one when retrying.",
    scope: manage,
    kind: "create",
    input: z.object({ vehicle: createVehicleSchema.extend({ id: createId }).strict() }),
    run: ({ vehicle: body }, call) =>
      call(VehiclesController, "create", { body }, (vehicles, _owner, user) =>
        vehicles.create(user, body),
      ),
  }),
  defineTool({
    name: "archive_vehicle",
    title: "Archive a vehicle",
    description:
      "Hide a vehicle from the lists and keep every record, such as one that was sold. restore_vehicle brings it back.",
    scope: manage,
    kind: "update",
    input: z.object({ vehicleId }),
    run: ({ vehicleId: id }, call) =>
      call(VehiclesController, "archive", { params: { id } }, (vehicles, owner) =>
        vehicles.archive(owner, id),
      ),
  }),
  defineTool({
    name: "restore_vehicle",
    title: "Restore an archived vehicle",
    description: "Bring an archived vehicle back to the lists.",
    scope: manage,
    kind: "update",
    input: z.object({ vehicleId }),
    run: ({ vehicleId: id }, call) =>
      call(VehiclesController, "restore", { params: { id } }, (vehicles, owner) =>
        vehicles.restore(owner, id),
      ),
  }),
  defineTool({
    name: "delete_vehicle",
    title: "Delete a vehicle",
    description:
      "Delete a vehicle for good, with every record made for it, after the person confirms. Only its owner can. Suggest archive_vehicle first: it keeps the records.",
    scope: manage,
    kind: "delete",
    input: z.object({ vehicleId, expectedUpdatedAt }),
    confirm: async ({ vehicleId: id }, call) => {
      const vehicle = await getVehicle(id, call, "owner");
      const memberCount = vehicle.access?.memberCount;
      return `Delete ${vehicleName(vehicle)} for good, with all its fill-ups, expenses, services, trips, documents and scans${
        memberCount ? `, also for the ${memberCount} other(s) it's shared with` : ""
      }? This can't be undone.`;
    },
    run: ({ vehicleId: id, expectedUpdatedAt: seen }, call) =>
      call(VehiclesController, "remove", { params: { id } }, (vehicles, _owner, user) =>
        vehicles.remove(user, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "get_vehicle_members",
    title: "Who shares a vehicle",
    description: "The people a vehicle is shared with and their roles.",
    scope,
    kind: "read",
    input: sharingListQuerySchema.extend({ vehicleId }),
    run: ({ vehicleId: id, ...query }, call) =>
      call(
        VehicleMembersController,
        "list",
        { params: { vehicleId: id }, query },
        (members, _owner, user) => members.list(user, id, query),
      ),
  }),
  defineTool({
    name: "get_vehicle_activity_history",
    title: "Vehicle history",
    description:
      "Who added, changed or deleted what on a vehicle, newest first, including changes of members and of ownership.",
    // Every area's changes with their amounts, so not with the vehicle's own details.
    scope: "automate.analytics.read",
    kind: "read",
    input: sharingListQuerySchema.extend({ vehicleId }),
    run: ({ vehicleId: id, ...query }, call) =>
      call(
        VehicleMembersController,
        "history",
        { params: { vehicleId: id }, query },
        (members, _owner, user) => members.history(user, id, query),
      ),
  }),
];
