import { SetMetadata } from "@nestjs/common";
import type { ThrottlerOptions } from "@nestjs/throttler";

import { ROUTING_RATE_LIMIT } from "../constants/http.constants";

export const USES_ROUTING = "usesRouting";

/** The handler can call the routing provider, so it counts against the shared "routing" rate limit. */
export const UsesRouting = () => SetMetadata(USES_ROUTING, true);

/** One bucket per client across all @UsesRouting() handlers (the default key is per handler). */
export const ROUTING_THROTTLER: ThrottlerOptions = {
  ...ROUTING_RATE_LIMIT,
  generateKey: (_context, tracker) => `routing:${tracker}`,
  skipIf: (context) => !Reflect.getMetadata(USES_ROUTING, context.getHandler()),
};
