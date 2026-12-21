import { AsyncLocalStorage } from "node:async_hooks";

import type { Request } from "express";

/**
 * The request being served. Set only while the performance dashboard is on, so PrismaService can
 * count each request's queries.
 */
export const currentRequest = new AsyncLocalStorage<Request>();
