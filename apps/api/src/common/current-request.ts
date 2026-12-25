import { AsyncLocalStorage } from "node:async_hooks";

import type { Request } from "express";

/**
 * The request being served, for PrismaService: who is signed in (authorship), the shared vehicle
 * being acted on (vehicle-scope.ts), and the performance dashboard's query count.
 */
export const currentRequest = new AsyncLocalStorage<Request>();
