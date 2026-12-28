import {
  createFuelEntrySchema,
  fuelEntryListQuerySchema,
  updateFuelEntrySchema,
} from "@automate/shared";
import { z } from "zod";

import { FuelController } from "@/modules/fuel/fuel.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
  vehicleId,
} from "../server/mcp-tool";

const id = recordId("fill-up");

const getEntry = (args: { vehicleId: string; id: string }, call: CallRoute) =>
  call(
    FuelController,
    "get",
    { params: { vehicleId: args.vehicleId, id: args.id } },
    (fuel, owner) => fuel.get(owner, args.vehicleId, args.id),
  );

export const fuelTools = [
  defineTool({
    name: "list_fuel_records",
    title: "List fill-ups",
    description:
      "A vehicle's fill-ups, newest first: odometer in km, quantity (litres, kg for CNG, kWh for electric), price, amount and mileage.",
    scope: "automate.fuel.read",
    kind: "read",
    input: fuelEntryListQuerySchema.extend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(FuelController, "list", { params: { vehicleId: vehicle }, query }, (fuel, owner) =>
        fuel.list(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_fuel_record",
    title: "One fill-up",
    description: "One fill-up in full.",
    scope: "automate.fuel.read",
    kind: "read",
    input: z.object({ vehicleId, id }),
    run: getEntry,
  }),
  defineTool({
    name: "get_fuel_analytics",
    title: "Fuel and mileage summary",
    description:
      "A vehicle's mileage (average, latest and by month), fuel spending and cost per km. Mileage counts full tank to full tank.",
    scope: "automate.fuel.read",
    kind: "read",
    input: z.object({ vehicleId }),
    run: ({ vehicleId: vehicle }, call) =>
      call(FuelController, "summary", { params: { vehicleId: vehicle } }, (fuel, owner) =>
        fuel.summary(owner, vehicle),
      ),
  }),
  defineTool({
    name: "create_fuel_record",
    title: "Add a fill-up",
    description:
      "Log a fill-up. Money and quantities are decimal strings; the amount must match quantity × price. Set record.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: "automate.fuel.write",
    kind: "create",
    input: z.object({ vehicleId, record: createFuelEntrySchema.strict() }),
    run: ({ vehicleId: vehicle, record }, call) =>
      call(
        FuelController,
        "create",
        { params: { vehicleId: vehicle }, body: record },
        (fuel, owner) => fuel.create(owner, vehicle, record),
      ),
  }),
  defineTool({
    name: "update_fuel_record",
    title: "Change a fill-up",
    description: "Change a fill-up. Send only the fields that change; null clears one.",
    scope: "automate.fuel.write",
    kind: "update",
    input: z.object({ vehicleId, id, changes: updateFuelEntrySchema.strict(), expectedUpdatedAt }),
    run: ({ vehicleId: vehicle, id: entry, changes, expectedUpdatedAt: seen }, call) =>
      call(
        FuelController,
        "update",
        { params: { vehicleId: vehicle, id: entry }, body: changes },
        (fuel, owner) => fuel.update(owner, vehicle, entry, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_fuel_record",
    title: "Delete a fill-up",
    description: "Delete a fill-up for good, after the person confirms.",
    scope: "automate.fuel.write",
    kind: "delete",
    input: z.object({ vehicleId, id, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const entry = await getEntry(args, call);
      return `Delete the fill-up of ${entry.filledAt.slice(0, 10)} at ${entry.odometerKm} km, amount ${entry.totalAmount}?`;
    },
    run: ({ vehicleId: vehicle, id: entry, expectedUpdatedAt: seen }, call) =>
      call(FuelController, "remove", { params: { vehicleId: vehicle, id: entry } }, (fuel, owner) =>
        fuel.remove(owner, vehicle, entry, asDate(seen)),
      ),
  }),
];
