import {
  completeTripPlanSchema,
  createTripPlanSchema,
  tripPlanListQuerySchema,
  updateTripPlanSchema,
} from "@automate/shared";
import { z } from "zod";

import { TripPlansController } from "@/modules/trips/trip-plans.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
} from "../server/mcp-tool";

const planId = recordId("trip plan");

const getPlan = (args: { id: string }, call: CallRoute) =>
  call(TripPlansController, "get", { params: { id: args.id } }, (service, owner) =>
    service.get(owner, args.id),
  );

export const tripPlanTools = [
  defineTool({
    name: "list_trip_plans",
    title: "Trip plans",
    description:
      'Planned trips, soonest first, with their estimated cost; view "cancelled" lists the cancelled ones. Estimates aren\'t spending. A vehicle shared with this person needs its vehicleId.',
    scope: "automate.trips.read",
    kind: "read",
    input: tripPlanListQuerySchema,
    run: (query, call) =>
      call(TripPlansController, "list", { query }, (service, owner) => service.list(owner, query)),
  }),
  defineTool({
    name: "get_trip_plan",
    title: "One trip plan",
    description: "One trip plan in full, with its stops and estimated cost.",
    scope: "automate.trips.read",
    kind: "read",
    input: z.object({ id: planId }),
    run: getPlan,
  }),
  defineTool({
    name: "create_trip_plan",
    title: "Add a trip plan",
    description:
      "Plan a trip: date, places, plannedDistanceKm and cost estimates. categoryId comes from list_trip_categories. Use method DISTANCE: ROUTE works only in AutoMate itself. Set plan.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: "automate.trips.write",
    kind: "create",
    input: z.object({ plan: createTripPlanSchema.strict() }),
    run: ({ plan }, call) =>
      call(TripPlansController, "create", { body: plan }, (service, owner) =>
        service.create(owner, plan),
      ),
  }),
  defineTool({
    name: "update_trip_plan",
    title: "Change a trip plan",
    description:
      "Change a trip plan. Send only the fields that change; null clears one. stops replaces the whole list.",
    scope: "automate.trips.write",
    kind: "update",
    input: z.object({ id: planId, changes: updateTripPlanSchema.strict(), expectedUpdatedAt }),
    run: ({ id, changes, expectedUpdatedAt: seen }, call) =>
      call(TripPlansController, "update", { params: { id }, body: changes }, (service, owner) =>
        service.update(owner, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_trip_plan",
    title: "Delete a trip plan",
    description:
      "Delete a trip plan for good, after the person confirms. To keep it, use set_trip_plan_cancelled.",
    scope: "automate.trips.write",
    kind: "delete",
    input: z.object({ id: planId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getPlan(args, call);
      return `Delete the trip plan${item.title ? ` "${item.title}"` : ""} of ${item.date}?`;
    },
    run: ({ id, expectedUpdatedAt: seen }, call) =>
      call(TripPlansController, "remove", { params: { id } }, (service, owner) =>
        service.remove(owner, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "set_trip_plan_cancelled",
    title: "Cancel or restore a trip plan",
    description: "Cancel a trip plan and keep it, or restore a cancelled one.",
    scope: "automate.trips.write",
    kind: "update",
    input: z.object({ id: planId, cancelled: z.boolean() }),
    run: ({ id, cancelled }, call) => {
      const route = cancelled ? "cancel" : "restore";
      return call(TripPlansController, route, { params: { id } }, (service, owner) =>
        service[route](owner, id),
      );
    },
  }),
  defineTool({
    name: "complete_trip_plan",
    title: "Turn a trip plan into a trip",
    description:
      "Record that a planned trip was made: it becomes a logged trip. Give what really happened: method ODOMETER with startKm and endKm, or DISTANCE with distanceKm. Never use the plan's estimate as the distance driven.",
    scope: "automate.trips.write",
    kind: "update",
    input: z.object({ id: planId, trip: completeTripPlanSchema.strict() }),
    run: ({ id, trip }, call) =>
      call(TripPlansController, "complete", { params: { id }, body: trip }, (service, owner) =>
        service.complete(owner, id, trip),
      ),
  }),
];
