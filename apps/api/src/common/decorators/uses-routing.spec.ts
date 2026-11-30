import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerStorageService } from "@nestjs/throttler";
import { describe, expect, it } from "vitest";

import { TripPlansController } from "@/modules/trips/trip-plans.controller";
import { TripsController } from "@/modules/trips/trips.controller";

import { DEFAULT_RATE_LIMIT } from "../constants/http.constants";
import { ROUTING_THROTTLER } from "./uses-routing.decorator";

/** A controller method by name, as the guard sees it (context.getHandler()). */
const handlerOf = (classRef: { prototype: object }, name: string) =>
  (classRef.prototype as Record<string, object>)[name]!;

function call(classRef: object, handler: object, ip: string): ExecutionContext {
  const req = { ip, ips: [], headers: {} };
  const res = { header: () => undefined };
  return {
    getClass: () => classRef,
    getHandler: () => handler,
    getType: () => "http",
    getArgs: () => [req, res],
    getArgByIndex: (index: number) => [req, res][index],
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}

describe("routing rate limit", () => {
  it("is one budget per client across every route that can call the provider", async () => {
    const guard = new ThrottlerGuard(
      [DEFAULT_RATE_LIMIT, ROUTING_THROTTLER],
      new ThrottlerStorageService(),
      new Reflector(),
    );
    await guard.onModuleInit();
    const routing: [object, object][] = [
      [TripsController, handlerOf(TripsController, "calculateRoute")],
      [TripsController, handlerOf(TripsController, "create")],
      [TripsController, handlerOf(TripsController, "update")],
      [TripPlansController, handlerOf(TripPlansController, "create")],
      [TripPlansController, handlerOf(TripPlansController, "update")],
      [TripPlansController, handlerOf(TripPlansController, "complete")],
    ];
    let allowed = 0;
    for (let round = 0; round < 10; round++) {
      for (const [classRef, handler] of routing) {
        try {
          if (await guard.canActivate(call(classRef, handler, "198.51.100.9"))) allowed++;
        } catch (error) {
          expect((error as { getStatus(): number }).getStatus()).toBe(429);
        }
      }
    }
    expect(allowed).toBe(ROUTING_THROTTLER.limit);

    // Routes that never call the provider aren't counted against it.
    for (let i = 0; i < 30; i++) {
      const list = handlerOf(TripsController, "list");
      await expect(guard.canActivate(call(TripsController, list, "198.51.100.9"))).resolves.toBe(
        true,
      );
    }
  });
});
