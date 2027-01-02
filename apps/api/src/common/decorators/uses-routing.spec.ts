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

function call(classRef: object, handler: object, ip: string, body: object = {}): ExecutionContext {
  const req = { ip, ips: [], headers: {}, body };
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
    // Each with a body that does reach the provider.
    const routing: [object, object, object][] = [
      [TripsController, handlerOf(TripsController, "calculateRoute"), {}],
      [TripsController, handlerOf(TripsController, "create"), { method: "ROUTE" }],
      [TripsController, handlerOf(TripsController, "update"), { stops: [] }],
      [TripPlansController, handlerOf(TripPlansController, "create"), { method: "ROUTE" }],
      [TripPlansController, handlerOf(TripPlansController, "update"), { routeIndex: 1 }],
      [TripPlansController, handlerOf(TripPlansController, "complete"), { method: "ROUTE" }],
    ];
    let allowed = 0;
    for (let round = 0; round < 10; round++) {
      for (const [classRef, handler, body] of routing) {
        try {
          if (await guard.canActivate(call(classRef, handler, "198.51.100.9", body))) allowed++;
        } catch (error) {
          expect((error as { getStatus(): number }).getStatus()).toBe(429);
        }
      }
    }
    expect(allowed).toBe(ROUTING_THROTTLER.limit);

    // Requests that never call the provider aren't counted against it: a trip logged by
    // odometer, an edit of its notes, a plan with an entered distance, or a list.
    const save = (classRef: object, name: string, body: object) =>
      guard.canActivate(call(classRef, handlerOf(classRef as never, name), "198.51.100.9", body));
    for (let i = 0; i < 30; i++) {
      await expect(save(TripsController, "create", { method: "ODOMETER" })).resolves.toBe(true);
      await expect(
        save(TripsController, "update", { notes: "Toll at Kherki Daula" }),
      ).resolves.toBe(true);
      await expect(save(TripPlansController, "create", { method: "DISTANCE" })).resolves.toBe(true);
      await expect(
        save(TripPlansController, "update", { method: "DISTANCE", stops: [] }),
      ).resolves.toBe(true);
      await expect(save(TripPlansController, "complete", { method: "ODOMETER" })).resolves.toBe(
        true,
      );
    }
    for (let i = 0; i < 30; i++) {
      const list = handlerOf(TripsController, "list");
      await expect(guard.canActivate(call(TripsController, list, "198.51.100.9"))).resolves.toBe(
        true,
      );
    }
  });
});
