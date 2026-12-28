import {
  createTripSchema,
  tripAnalyticsQuerySchema,
  tripCategoryListQuerySchema,
  tripListQuerySchema,
  tripOverviewQuerySchema,
  updateTripSchema,
} from "@automate/shared";
import { z } from "zod";

import { TripCostsController } from "@/modules/trips/trip-costs.controller";
import { TripsController } from "@/modules/trips/trips.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
} from "../server/mcp-tool";

const id = recordId("trip");

const getTrip = (args: { id: string }, call: CallRoute) =>
  call(TripsController, "get", { params: { id: args.id } }, (trips, owner) =>
    trips.get(owner, args.id),
  );

export const tripTools = [
  defineTool({
    name: "list_trips",
    title: "List trips",
    description:
      "Logged trips with filters (vehicle, dates, type, distance, places) and sorting. A vehicle shared with this person needs its vehicleId.",
    scope: "automate.trips.read",
    kind: "read",
    input: tripListQuerySchema,
    run: (query, call) =>
      call(TripsController, "list", { query }, (trips, owner) => trips.list(owner, query)),
  }),
  defineTool({
    name: "get_trip_details",
    title: "One trip",
    description: "One trip in full, with its stops.",
    scope: "automate.trips.read",
    kind: "read",
    input: z.object({ id }),
    run: getTrip,
  }),
  defineTool({
    name: "get_trip_expenses",
    title: "Trip spending",
    description: "What one trip cost: tolls, food, stays and the fill-ups linked to it.",
    scope: "automate.trips.read",
    kind: "read",
    input: z.object({ id }),
    run: ({ id: tripId }, call) =>
      call(TripCostsController, "spending", { params: { tripId } }, (costs, owner) =>
        costs.spending(owner, tripId),
      ),
  }),
  defineTool({
    name: "get_trip_statistics",
    title: "Trip overview",
    description: "Distance and trips over a period, by type and by day, week or month.",
    scope: "automate.trips.read",
    kind: "read",
    input: tripOverviewQuerySchema,
    run: (query, call) =>
      call(TripsController, "overview", { query }, (trips, owner) => trips.overview(owner, query)),
  }),
  defineTool({
    name: "get_trip_analytics",
    title: "Trip patterns",
    description:
      "How a vehicle is used over a period compared with the one before: lengths, times of day, places and costs.",
    scope: "automate.trips.read",
    kind: "read",
    input: tripAnalyticsQuerySchema,
    run: (query, call) =>
      call(TripsController, "analytics", { query }, (trips, owner) =>
        trips.analytics(owner, query),
      ),
  }),
  defineTool({
    name: "list_trip_categories",
    title: "Trip types",
    description: "The types a trip can have. Their ids are needed to add a trip.",
    scope: "automate.trips.read",
    kind: "read",
    input: tripCategoryListQuerySchema,
    run: (query, call) =>
      call(TripsController, "categories", { query }, (trips, owner) =>
        trips.categories(owner, query),
      ),
  }),
  defineTool({
    name: "create_trip",
    title: "Add a trip",
    description:
      "Log a trip that was made. Use method ODOMETER with startKm and endKm, or DISTANCE with distanceKm; ROUTE works only in AutoMate itself. Set trip.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: "automate.trips.write",
    kind: "create",
    input: z.object({ trip: createTripSchema.strict() }),
    run: ({ trip }, call) =>
      call(TripsController, "create", { body: trip }, (trips, owner) => trips.create(owner, trip)),
  }),
  defineTool({
    name: "update_trip",
    title: "Change a trip",
    description:
      "Change a trip. Send only the fields that change; null clears one; stops replaces the whole list.",
    scope: "automate.trips.write",
    kind: "update",
    input: z.object({ id, changes: updateTripSchema.strict(), expectedUpdatedAt }),
    run: ({ id: trip, changes, expectedUpdatedAt: seen }, call) =>
      call(TripsController, "update", { params: { id: trip }, body: changes }, (trips, owner) =>
        trips.update(owner, trip, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_trip",
    title: "Delete a trip",
    description: "Delete a trip for good, after the person confirms.",
    scope: "automate.trips.write",
    kind: "delete",
    input: z.object({ id, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const trip = await getTrip(args, call);
      return `Delete the trip${trip.title ? ` "${trip.title}"` : ""} of ${trip.date} (${trip.distanceKm} km)?`;
    },
    run: ({ id: trip, expectedUpdatedAt: seen }, call) =>
      call(TripsController, "remove", { params: { id: trip } }, (trips, owner) =>
        trips.remove(owner, trip, asDate(seen)),
      ),
  }),
];
