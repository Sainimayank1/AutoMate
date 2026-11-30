import { SetMetadata } from "@nestjs/common";
import type { ThrottlerOptions } from "@nestjs/throttler";

import { ROUTING_RATE_LIMIT } from "../constants/http.constants";

export const USES_ROUTING = "usesRouting";

/** Whether a request will reach the routing provider, from its (unvalidated) body. */
export type CallsRouter = (body: Record<string, unknown>) => boolean;

/**
 * The handler can call the routing provider, so its requests that do (`when`; all by default)
 * count against the shared "routing" rate limit. Saving a trip without a route never does.
 */
export const UsesRouting = (when: CallsRouter = () => true) => SetMetadata(USES_ROUTING, when);

/** A new trip or plan asks for a route only with method ROUTE. */
export const createsRoute: CallsRouter = (body) => body.method === "ROUTE";

/** What re-routes a route trip or plan on edit: its pinned points, or another of the routes. */
const ROUTE_FIELDS = [
  "originLat",
  "originLng",
  "destinationLat",
  "destinationLng",
  "stops",
  "routeIndex",
];
/** An edit can: to method ROUTE, or (method unchanged) new points or another route. */
export const editsRoute: CallsRouter = (body) =>
  body.method === "ROUTE" ||
  (body.method === undefined && ROUTE_FIELDS.some((field) => body[field] !== undefined));

/** One bucket per client across all @UsesRouting() handlers (the default key is per handler). */
export const ROUTING_THROTTLER: ThrottlerOptions = {
  ...ROUTING_RATE_LIMIT,
  generateKey: (_context, tracker) => `routing:${tracker}`,
  skipIf: (context) => {
    const when = Reflect.getMetadata(USES_ROUTING, context.getHandler()) as CallsRouter | undefined;
    if (!when) return true;
    const { body } = context.switchToHttp().getRequest<{ body?: unknown }>();
    return !when(
      typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {},
    );
  },
};
