import {
  componentListQuerySchema,
  createServiceRecordSchema,
  maintenanceAnalyticsQuerySchema,
  maintenanceOverviewQuerySchema,
  scheduleListQuerySchema,
  serviceRecordListQuerySchema,
  updateServiceRecordSchema,
} from "@automate/shared";
import { z } from "zod";

import { ComponentsController } from "@/modules/maintenance/components.controller";
import { MaintenanceController } from "@/modules/maintenance/maintenance.controller";
import { ServiceRecordsController } from "@/modules/maintenance/service-records.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
  vehicleId,
} from "../server/mcp-tool";

const id = recordId("service record");

const getRecord = (args: { vehicleId: string; id: string }, call: CallRoute) =>
  call(
    ServiceRecordsController,
    "get",
    { params: { vehicleId: args.vehicleId, id: args.id } },
    (records, owner) => records.get(owner, args.vehicleId, args.id),
  );

export const maintenanceTools = [
  defineTool({
    name: "list_maintenance_records",
    title: "Service history",
    description:
      "A vehicle's service and repair records, newest first, with filters for dates, type, amount and odometer.",
    scope: "automate.maintenance.read",
    kind: "read",
    input: serviceRecordListQuerySchema.safeExtend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        ServiceRecordsController,
        "list",
        { params: { vehicleId: vehicle }, query },
        (records, owner) => records.list(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_maintenance_record",
    title: "One service record",
    description: "One service record in full, with its items and costs.",
    scope: "automate.maintenance.read",
    kind: "read",
    input: z.object({ vehicleId, id }),
    run: getRecord,
  }),
  defineTool({
    name: "get_maintenance_summary",
    title: "Maintenance overview",
    description:
      "What's overdue and due, the latest services and maintenance spending of a period.",
    scope: "automate.maintenance.read",
    kind: "read",
    input: maintenanceOverviewQuerySchema.safeExtend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        MaintenanceController,
        "overview",
        { params: { vehicleId: vehicle }, query },
        (maintenance, owner) => maintenance.overview(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_upcoming_maintenance",
    title: "Service schedules",
    description:
      "A vehicle's service schedules, the most urgent first: what's overdue, due soon or later, by date and odometer.",
    scope: "automate.maintenance.read",
    kind: "read",
    input: scheduleListQuerySchema.omit({ once: true }).extend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        MaintenanceController,
        "list",
        { params: { vehicleId: vehicle }, query },
        (maintenance, owner) => maintenance.list(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_maintenance_plan",
    title: "Maintenance plan",
    description: "What a vehicle is expected to need in the coming months, from its schedules.",
    scope: "automate.maintenance.read",
    kind: "read",
    input: z.object({ vehicleId }),
    run: ({ vehicleId: vehicle }, call) =>
      call(
        MaintenanceController,
        "plan",
        { params: { vehicleId: vehicle } },
        (maintenance, owner) => maintenance.plan(owner, vehicle),
      ),
  }),
  defineTool({
    name: "get_maintenance_cost_summary",
    title: "Maintenance costs",
    description: "Maintenance and repair costs by month and category, and cost per km.",
    scope: "automate.maintenance.read",
    kind: "read",
    input: maintenanceAnalyticsQuerySchema.extend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        MaintenanceController,
        "analytics",
        { params: { vehicleId: vehicle }, query },
        (maintenance, owner) => maintenance.analytics(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_component_history",
    title: "Parts",
    description:
      'The parts fitted to a vehicle (tyres, battery, brakes…), or with state "history" the replaced and removed ones.',
    scope: "automate.maintenance.read",
    kind: "read",
    input: componentListQuerySchema.extend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        ComponentsController,
        "list",
        { params: { vehicleId: vehicle }, query },
        (components, owner) => components.list(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "create_maintenance_record",
    title: "Add a service record",
    description:
      "Log a service or repair that was done. Its cost becomes an expense by itself. Money is a decimal string; with a cost breakdown, leave totalAmount out. Set record.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: "automate.maintenance.write",
    kind: "create",
    input: z.object({ vehicleId, record: createServiceRecordSchema.strict() }),
    run: ({ vehicleId: vehicle, record }, call) =>
      call(
        ServiceRecordsController,
        "create",
        { params: { vehicleId: vehicle }, body: record },
        (records, owner) => records.create(owner, vehicle, record),
      ),
  }),
  defineTool({
    name: "update_maintenance_record",
    title: "Change a service record",
    description:
      "Change a service record. Send only the fields that change; null clears one; items replaces the whole list.",
    scope: "automate.maintenance.write",
    kind: "update",
    input: z.object({
      vehicleId,
      id,
      changes: updateServiceRecordSchema.strict(),
      expectedUpdatedAt,
    }),
    run: ({ vehicleId: vehicle, id: record, changes, expectedUpdatedAt: seen }, call) =>
      call(
        ServiceRecordsController,
        "update",
        { params: { vehicleId: vehicle, id: record }, body: changes },
        (records, owner) => records.update(owner, vehicle, record, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_maintenance_record",
    title: "Delete a service record",
    description: "Delete a service record and its expense for good, after the person confirms.",
    scope: "automate.maintenance.write",
    kind: "delete",
    input: z.object({ vehicleId, id, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const record = await getRecord(args, call);
      return `Delete the service record "${record.title}" of ${record.serviceDate}, with its expense?`;
    },
    run: ({ vehicleId: vehicle, id: record, expectedUpdatedAt: seen }, call) =>
      call(
        ServiceRecordsController,
        "remove",
        { params: { vehicleId: vehicle, id: record } },
        (records, owner) => records.remove(owner, vehicle, record, asDate(seen)),
      ),
  }),
];
