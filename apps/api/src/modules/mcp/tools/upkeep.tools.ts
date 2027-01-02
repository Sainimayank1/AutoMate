import {
  createComponentSchema,
  createInspectionSchema,
  createProviderSchema,
  createScheduleSchema,
  inspectComponentSchema,
  inspectionListQuerySchema,
  providerListQuerySchema,
  removeComponentSchema,
  replaceComponentSchema,
  updateComponentSchema,
  updateInspectionSchema,
  updateProviderSchema,
  updateScheduleSchema,
} from "@automate/shared";
import { z } from "zod";

import { ComponentsController } from "@/modules/maintenance/components.controller";
import { InspectionsController } from "@/modules/maintenance/inspections.controller";
import { MaintenanceController } from "@/modules/maintenance/maintenance.controller";
import { ProvidersController } from "@/modules/maintenance/providers.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
  vehicleId,
} from "../server/mcp-tool";

const READ = "automate.maintenance.read";
const WRITE = "automate.maintenance.manage";

const scheduleId = recordId("schedule");
const inspectionId = recordId("inspection");
const partId = recordId("part");
const workshopId = recordId("workshop");

const getSchedule = (args: { vehicleId: string; id: string }, call: CallRoute) =>
  call(
    MaintenanceController,
    "get",
    { params: { vehicleId: args.vehicleId, id: args.id } },
    (service, owner) => service.get(owner, args.vehicleId, args.id),
  );
const getInspection = (args: { vehicleId: string; id: string }, call: CallRoute) =>
  call(
    InspectionsController,
    "get",
    { params: { vehicleId: args.vehicleId, id: args.id } },
    (service, owner) => service.get(owner, args.vehicleId, args.id),
  );
const getPart = (args: { vehicleId: string; id: string }, call: CallRoute) =>
  call(
    ComponentsController,
    "get",
    { params: { vehicleId: args.vehicleId, id: args.id } },
    (service, owner) => service.get(owner, args.vehicleId, args.id),
  );
const getWorkshop = (args: { id: string }, call: CallRoute) =>
  call(ProvidersController, "get", { params: { id: args.id } }, (service, _owner, user) =>
    service.get(user, args.id),
  );

export const upkeepTools = [
  // ---- schedules (get_upcoming_maintenance lists them)
  defineTool({
    name: "get_maintenance_schedule",
    title: "One service schedule",
    description: "One service schedule in full: its interval or due, and how close it is.",
    scope: READ,
    kind: "read",
    input: z.object({ vehicleId, id: scheduleId }),
    run: getSchedule,
  }),
  defineTool({
    name: "create_maintenance_schedule",
    title: "Add a service schedule",
    description:
      "Add a service schedule. It either repeats (intervalKm, intervalMonths or both, whichever comes first) or happens once (dueDate, dueKm or both). Give lastDoneDate and lastDoneKm for a repeating one when known. Set schedule.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ vehicleId, schedule: createScheduleSchema.strict() }),
    run: ({ vehicleId: vehicle, schedule }, call) =>
      call(
        MaintenanceController,
        "create",
        { params: { vehicleId: vehicle }, body: schedule },
        (service, owner) => service.create(owner, vehicle, schedule),
      ),
  }),
  defineTool({
    name: "update_maintenance_schedule",
    title: "Change a service schedule",
    description: "Change a service schedule. Send only the fields that change; null clears one.",
    scope: WRITE,
    kind: "update",
    input: z.object({
      vehicleId,
      id: scheduleId,
      changes: updateScheduleSchema.strict(),
      expectedUpdatedAt,
    }),
    run: ({ vehicleId: vehicle, id, changes, expectedUpdatedAt: seen }, call) =>
      call(
        MaintenanceController,
        "update",
        { params: { vehicleId: vehicle, id }, body: changes },
        (service, owner) => service.update(owner, vehicle, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_maintenance_schedule",
    title: "Delete a service schedule",
    description:
      "Delete a service schedule for good, after the person confirms. Past service records stay. To stop it for a while, use set_maintenance_schedule_paused.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ vehicleId, id: scheduleId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getSchedule(args, call);
      return `Delete the service schedule "${item.name}"?`;
    },
    run: ({ vehicleId: vehicle, id, expectedUpdatedAt: seen }, call) =>
      call(
        MaintenanceController,
        "remove",
        { params: { vehicleId: vehicle, id } },
        (service, owner) => service.remove(owner, vehicle, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "set_maintenance_schedule_paused",
    title: "Pause or resume a service schedule",
    description: "Pause a service schedule so it isn't due or reminded, or resume it.",
    scope: WRITE,
    kind: "update",
    input: z.object({ vehicleId, id: scheduleId, paused: z.boolean() }),
    run: ({ vehicleId: vehicle, id, paused }, call) => {
      const route = paused ? "pause" : "resume";
      return call(
        MaintenanceController,
        route,
        { params: { vehicleId: vehicle, id } },
        (service, owner) => service[route](owner, vehicle, id),
      );
    },
  }),

  // ---- inspections
  defineTool({
    name: "list_inspections",
    title: "Inspections",
    description:
      "A vehicle's inspections, newest first: self checks and professional ones, with what each found.",
    scope: READ,
    kind: "read",
    input: inspectionListQuerySchema.safeExtend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        InspectionsController,
        "list",
        { params: { vehicleId: vehicle }, query },
        (service, owner) => service.list(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_inspection",
    title: "One inspection",
    description: "One inspection with every item checked.",
    scope: READ,
    kind: "read",
    input: z.object({ vehicleId, id: inspectionId }),
    run: getInspection,
  }),
  defineTool({
    name: "create_inspection",
    title: "Add an inspection",
    description:
      "Record an inspection that was done, with the condition of each item checked. Record only what the person or the report says. Set inspection.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ vehicleId, inspection: createInspectionSchema.strict() }),
    run: ({ vehicleId: vehicle, inspection }, call) =>
      call(
        InspectionsController,
        "create",
        { params: { vehicleId: vehicle }, body: inspection },
        (service, owner) => service.create(owner, vehicle, inspection),
      ),
  }),
  defineTool({
    name: "update_inspection",
    title: "Change an inspection",
    description:
      "Change an inspection. Send only the fields that change; null clears one. items replaces the whole list: send every item, with its id.",
    scope: WRITE,
    kind: "update",
    input: z.object({
      vehicleId,
      id: inspectionId,
      changes: updateInspectionSchema.strict(),
      expectedUpdatedAt,
    }),
    run: ({ vehicleId: vehicle, id, changes, expectedUpdatedAt: seen }, call) =>
      call(
        InspectionsController,
        "update",
        { params: { vehicleId: vehicle, id }, body: changes },
        (service, owner) => service.update(owner, vehicle, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_inspection",
    title: "Delete an inspection",
    description: "Delete an inspection and its attached files for good, after the person confirms.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ vehicleId, id: inspectionId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getInspection(args, call);
      return `Delete the inspection "${item.title}" of ${item.date}, with its files?`;
    },
    run: ({ vehicleId: vehicle, id, expectedUpdatedAt: seen }, call) =>
      call(
        InspectionsController,
        "remove",
        { params: { vehicleId: vehicle, id } },
        (service, owner) => service.remove(owner, vehicle, id, asDate(seen)),
      ),
  }),

  // ---- parts (get_component_history lists them)
  defineTool({
    name: "get_vehicle_part",
    title: "One part",
    description: "One part in full: when it was fitted, its expected life, warranty and history.",
    scope: READ,
    kind: "read",
    input: z.object({ vehicleId, id: partId }),
    run: getPart,
  }),
  defineTool({
    name: "create_vehicle_part",
    title: "Add a part",
    description:
      "Track a part fitted to a vehicle, such as a battery or a tyre, with its expected life and warranty. Set part.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ vehicleId, part: createComponentSchema.strict() }),
    run: ({ vehicleId: vehicle, part }, call) =>
      call(
        ComponentsController,
        "create",
        { params: { vehicleId: vehicle }, body: part },
        (service, owner) => service.create(owner, vehicle, part),
      ),
  }),
  defineTool({
    name: "update_vehicle_part",
    title: "Change a part",
    description:
      "Change a part's details. Send only the fields that change; null clears one. Its condition changes with inspect_vehicle_part.",
    scope: WRITE,
    kind: "update",
    input: z.object({
      vehicleId,
      id: partId,
      changes: updateComponentSchema.strict(),
      expectedUpdatedAt,
    }),
    run: ({ vehicleId: vehicle, id, changes, expectedUpdatedAt: seen }, call) =>
      call(
        ComponentsController,
        "update",
        { params: { vehicleId: vehicle, id }, body: changes },
        (service, owner) => service.update(owner, vehicle, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_vehicle_part",
    title: "Delete a part",
    description:
      "Delete a part added by mistake, with its history and attached files, for good, after the person confirms. For a part that was taken off or changed, use retire_vehicle_part or replace_vehicle_part: they keep the history.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ vehicleId, id: partId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getPart(args, call);
      return `Delete the part "${item.name}"${item.position ? ` (${item.position})` : ""}, with its history and files?`;
    },
    run: ({ vehicleId: vehicle, id, expectedUpdatedAt: seen }, call) =>
      call(
        ComponentsController,
        "remove",
        { params: { vehicleId: vehicle, id } },
        (service, owner) => service.remove(owner, vehicle, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "inspect_vehicle_part",
    title: "Check a part",
    description:
      "Record a check of one part and its condition now. Set check.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ vehicleId, id: partId, check: inspectComponentSchema.strict() }),
    run: ({ vehicleId: vehicle, id, check }, call) =>
      call(
        ComponentsController,
        "inspect",
        { params: { vehicleId: vehicle, id }, body: check },
        (service, owner) => service.inspect(owner, vehicle, id, check),
      ),
  }),
  defineTool({
    name: "replace_vehicle_part",
    title: "Replace a part",
    description:
      "Record that a part was replaced: the old one is kept as history, the new one is fitted, and a service record with the cost (totalAmount) is made by itself. Don't add that cost again. Set replacement.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ vehicleId, id: partId, replacement: replaceComponentSchema.strict() }),
    run: ({ vehicleId: vehicle, id, replacement }, call) =>
      call(
        ComponentsController,
        "replace",
        { params: { vehicleId: vehicle, id }, body: replacement },
        (service, owner) => service.replace(owner, vehicle, id, replacement),
      ),
  }),
  defineTool({
    name: "retire_vehicle_part",
    title: "Mark a part as taken off",
    description: "Record that a part was taken off without a new one. Its history stays.",
    scope: WRITE,
    kind: "update",
    input: z.object({ vehicleId, id: partId, removal: removeComponentSchema.strict() }),
    run: ({ vehicleId: vehicle, id, removal }, call) =>
      call(
        ComponentsController,
        "retire",
        { params: { vehicleId: vehicle, id }, body: removal },
        (service, owner) => service.retire(owner, vehicle, id, removal),
      ),
  }),

  // ---- workshops: the person's own, for all their vehicles
  defineTool({
    name: "list_workshops",
    title: "Workshops",
    description:
      "The person's workshops, preferred ones first, with visits and spending. archived true lists the hidden ones. With the vehicleId of a shared vehicle: its owner's.",
    scope: READ,
    kind: "read",
    input: providerListQuerySchema,
    run: (query, call) =>
      call(ProvidersController, "list", { query }, (service, owner) => service.list(owner, query)),
  }),
  defineTool({
    name: "get_workshop",
    title: "One workshop",
    description:
      "One of the person's workshops, with visits and spending. Its email address is left out.",
    scope: READ,
    kind: "read",
    input: z.object({ id: workshopId }),
    run: getWorkshop,
  }),
  defineTool({
    name: "create_workshop",
    title: "Add a workshop",
    description:
      "Add a workshop to the person's own list. Set workshop.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ workshop: createProviderSchema.strict() }),
    run: ({ workshop }, call) =>
      call(ProvidersController, "create", { body: workshop }, (service, _owner, user) =>
        service.create(user, workshop),
      ),
  }),
  defineTool({
    name: "update_workshop",
    title: "Change a workshop",
    description: "Change a workshop. Send only the fields that change; null clears one.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: workshopId, changes: updateProviderSchema.strict(), expectedUpdatedAt }),
    run: ({ id, changes, expectedUpdatedAt: seen }, call) =>
      call(
        ProvidersController,
        "update",
        { params: { id }, body: changes },
        (service, _owner, user) => service.update(user, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_workshop",
    title: "Delete a workshop",
    description:
      "Delete a workshop that was never used, for good, after the person confirms. One with history can't be deleted: hide it with set_workshop_archived.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ id: workshopId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getWorkshop(args, call);
      return `Delete the workshop "${item.name}"?`;
    },
    run: ({ id, expectedUpdatedAt: seen }, call) =>
      call(ProvidersController, "remove", { params: { id } }, (service, _owner, user) =>
        service.remove(user, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "set_workshop_archived",
    title: "Hide or show a workshop",
    description:
      "Hide a workshop from lists and suggestions, keeping its history, or bring it back.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: workshopId, archived: z.boolean() }),
    run: ({ id, archived }, call) => {
      const route = archived ? "archive" : "restore";
      return call(ProvidersController, route, { params: { id } }, (service, _owner, user) =>
        service[route](user, id),
      );
    },
  }),
];
